//! Meter authenticated work, never raw URLs, user text, files or credentials.
use axum::{
    extract::{MatchedPath, Request},
    middleware::Next,
    response::Response,
};
use kee_core::{AppError, AppResult};
use sqlx::PgPool;
use std::{cell::RefCell, time::Instant};
use uuid::Uuid;

struct Call {
    pool: PgPool,
    org: Uuid,
    id: Uuid,
    leased: bool,
}

tokio::task_local! { static CALL: RefCell<Option<Call>>; }

pub fn exceeded(resource: &str) -> AppError {
    AppError::CodedForbidden {
        code: "quota_exceeded",
        message: format!("quota_{resource}"),
    }
}

pub async fn enter(pool: &PgPool, org: Uuid) -> AppResult<()> {
    if !CALL.try_with(|c| c.borrow().is_none()).unwrap_or(false) {
        return Ok(());
    }
    let id = Uuid::now_v7();
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT org_id FROM tenant_resources WHERE org_id=$1 FOR UPDATE")
        .bind(org)
        .execute(&mut *tx)
        .await?;
    let limit: Option<i64> =
        sqlx::query_scalar("SELECT concurrency FROM active_resources WHERE org_id=$1")
            .bind(org)
            .fetch_one(&mut *tx)
            .await?;
    if let Some(max) = limit {
        sqlx::query("DELETE FROM resource_leases WHERE org_id=$1 AND until_at<=now()")
            .bind(org)
            .execute(&mut *tx)
            .await?;
        let n: i64 = sqlx::query_scalar("SELECT count(*) FROM resource_leases WHERE org_id=$1")
            .bind(org)
            .fetch_one(&mut *tx)
            .await?;
        if n >= max {
            return Err(exceeded("concurrency"));
        }
        sqlx::query("INSERT INTO resource_leases(id,org_id) VALUES($1,$2)")
            .bind(id)
            .bind(org)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    CALL.with(|c| {
        *c.borrow_mut() = Some(Call {
            pool: pool.clone(),
            org,
            id,
            leased: limit.is_some(),
        })
    });
    Ok(())
}

pub async fn capture(req: Request, next: Next) -> Response {
    let start = Instant::now();
    let route = format!(
        "{} {}",
        req.method(),
        req.extensions()
            .get::<MatchedPath>()
            .map(|p| p.as_str())
            .unwrap_or("api")
    );
    CALL.scope(RefCell::new(None),async move {
        let response=next.run(req).await;
        let current=CALL.with(|c| c.borrow_mut().take());
        if let Some(call)=current {
            let result=sqlx::query("INSERT INTO resource_events(id,org_id,kind,label,status,elapsed_ms,plan,revision)
             SELECT $1,org_id,'api',$3,$4,$5,code,revision FROM active_resources WHERE org_id=$2 ON CONFLICT DO NOTHING")
             .bind(call.id).bind(call.org).bind(route).bind(i32::from(response.status().as_u16()))
             .bind(start.elapsed().as_millis() as i64).execute(&call.pool).await;
            if let Err(e)=result { tracing::error!(error=%e,"API metering failed"); }
            if call.leased {
                let _=sqlx::query("DELETE FROM resource_leases WHERE id=$1").bind(call.id).execute(&call.pool).await;
            }
        }
        response
    }).await
}

// Count each admitted retrieval once, including empty results and paginated requests.
pub async fn search(pool: &PgPool, kb: Uuid) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    let org: Uuid = sqlx::query_scalar(
        "SELECT r.org_id FROM tenant_resources r
       JOIN workspaces w ON r.org_id=w.org_id JOIN knowledge_bases k ON k.workspace_id=w.id
       WHERE k.id=$1 FOR UPDATE OF r",
    )
    .bind(kb)
    .fetch_one(&mut *tx)
    .await?;
    let result = sqlx::query(
        "INSERT INTO resource_events(id,org_id,kind,label,status,plan,revision)
        SELECT $1,org_id,'search',$3,200,code,revision FROM active_resources a
        WHERE org_id=$2 AND (searches IS NULL OR searches > (
          SELECT coalesce(sum(d.searches),0) FROM resource_daily d WHERE d.org_id=a.org_id
          AND day>=date_trunc('month',now() AT TIME ZONE 'Asia/Shanghai')::date))",
    )
    .bind(Uuid::now_v7())
    .bind(org)
    .bind(kb.to_string())
    .execute(&mut *tx)
    .await?;
    if result.rows_affected() == 0 {
        return Err(exceeded("searches"));
    }
    tx.commit().await?;
    Ok(())
}

pub static POOL: std::sync::OnceLock<PgPool> = std::sync::OnceLock::new();

pub fn model_sink(workspace: Uuid) -> kee_llm::UsageSink {
    std::sync::Arc::new(move |label, usage| {
        Box::pin(async move {
            let Some(pool) = POOL.get() else { return };
            let counts = usage.unwrap_or_default();
            if let Err(e)=sqlx::query("INSERT INTO resource_events(id,org_id,kind,label,status,input_tokens,output_tokens,usage_known,plan,revision)
            SELECT $1,r.org_id,'model',$3,200,$4,$5,$6,r.code,r.revision FROM active_resources r
            JOIN workspaces w ON w.org_id=r.org_id WHERE w.id=$2")
            .bind(Uuid::now_v7()).bind(workspace).bind(label).bind(counts.prompt_tokens as i64)
            .bind(counts.completion_tokens as i64).bind(usage.is_some()).execute(pool).await {
            tracing::error!(error=%e,"Model metering failed");
        }
        })
    })
}
