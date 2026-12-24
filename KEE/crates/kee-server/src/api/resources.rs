use super::admin_routes::require_admin;
use crate::{
    auth::{AuthUser, SessionOrToken},
    error::ApiResult,
    state::AppState,
};
use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{DateTime, Utc};
use kee_core::AppError;
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    name: String,
    storage_bytes: Option<i64>,
    documents: Option<i64>,
    bases: Option<i64>,
    file_bytes: Option<i64>,
    searches: Option<i64>,
    concurrency: Option<i64>,
    history: bool,
    revision: i64,
}

pub async fn plans(
    State(s): State<AppState>,
    AuthUser(u): AuthUser,
) -> ApiResult<Json<Vec<Value>>> {
    require_admin(&u)?;
    Ok(Json(
        sqlx::query_scalar("SELECT to_jsonb(p) FROM resource_plans p ORDER BY code")
            .fetch_all(&s.pool)
            .await?,
    ))
}

pub async fn save(
    State(s): State<AppState>,
    AuthUser(u): AuthUser,
    Path(code): Path<String>,
    Json(p): Json<Plan>,
) -> ApiResult<Json<Value>> {
    require_admin(&u)?;
    if code == "legacy"
        || code.is_empty()
        || code.len() > 32
        || !code.as_bytes()[0].is_ascii_lowercase()
        || !code
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
        || p.name.trim().is_empty()
        || p.name.chars().count() > 60
        || [
            p.storage_bytes,
            p.documents,
            p.bases,
            p.file_bytes,
            p.searches,
            p.concurrency,
        ]
        .into_iter()
        .flatten()
        .any(|n| !(0..=9007199254740991).contains(&n))
        || p.concurrency == Some(0)
    {
        return Err(AppError::Validation("Invalid resource plan".into()).into());
    }
    let mut tx = s.pool.begin().await?;
    let row:Option<Value>=sqlx::query_scalar("INSERT INTO resource_plans AS p
        (code,name,storage_bytes,documents,bases,file_bytes,searches,concurrency,history)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(code) DO UPDATE SET
        name=$2,storage_bytes=$3,documents=$4,bases=$5,file_bytes=$6,searches=$7,concurrency=$8,history=$9,
        revision=p.revision+1 WHERE p.revision=$10 RETURNING to_jsonb(p)")
        .bind(&code).bind(p.name.trim()).bind(p.storage_bytes).bind(p.documents).bind(p.bases).bind(p.file_bytes)
        .bind(p.searches).bind(p.concurrency).bind(p.history).bind(p.revision).fetch_optional(&mut *tx).await?;
    let value = row.ok_or_else(|| AppError::Conflict("Plan changed, please refresh".into()))?;
    kee_store::audit::record_on(
        &mut tx,
        None,
        Some(u.id),
        "plan.saved",
        "plan",
        None,
        value.clone(),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(value))
}

pub async fn summary(
    State(s): State<AppState>,
    Path(kb): Path<Uuid>,
    caller: SessionOrToken,
) -> ApiResult<Json<Value>> {
    super::documents_routes::require_reader_kb(&s, &caller, kb).await?;
    let value: Value = sqlx::query_scalar("SELECT resource_snapshot($1)")
        .bind(caller.user.org_id)
        .fetch_one(&s.pool)
        .await?;
    Ok(Json(value))
}

pub async fn detail(
    State(s): State<AppState>,
    AuthUser(u): AuthUser,
    Path(org): Path<Uuid>,
) -> ApiResult<Json<Value>> {
    require_admin(&u)?;
    let mut data: Value = sqlx::query_scalar(
        "SELECT resource_snapshot(org_id) FROM tenant_resources WHERE org_id=$1",
    )
    .bind(org)
    .fetch_optional(&s.pool)
    .await?
    .ok_or(AppError::NotFound)?;
    let events:Vec<Value>=sqlx::query_scalar("SELECT to_jsonb(e)-'org_id' FROM resource_events e WHERE org_id=$1 ORDER BY occurred_at DESC LIMIT 50")
        .bind(org).fetch_all(&s.pool).await?;
    data["events"] = json!(events);
    Ok(Json(data))
}

#[derive(Deserialize)]
pub struct Assign {
    plan: Option<String>,
}

pub async fn assign(
    State(s): State<AppState>,
    AuthUser(u): AuthUser,
    Path(org): Path<Uuid>,
    Json(p): Json<Assign>,
) -> ApiResult<Json<Value>> {
    require_admin(&u)?;
    let mut tx = s.pool.begin().await?;
    let res = sqlx::query(
        "UPDATE tenant_resources SET override_plan=$1,manual=($1 IS NOT NULL),updated_at=now()
        WHERE org_id=$2 AND ($1 IS NULL OR EXISTS(SELECT 1 FROM resource_plans WHERE code=$1))",
    )
    .bind(&p.plan)
    .bind(org)
    .execute(&mut *tx)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound.into());
    }
    kee_store::audit::record_on(
        &mut tx,
        None,
        Some(u.id),
        "tenant.plan",
        "organization",
        Some(org),
        json!({"plan":p.plan}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"ok":true})))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Entitlement {
    plan: String,
    expires_at: Option<DateTime<Utc>>,
    version: i64,
}

pub async fn sync(conn: &mut sqlx::PgConnection, org: Uuid, grant: Entitlement) -> ApiResult<()> {
    if grant.version < 0 || !matches!(grant.plan.as_str(), "basic" | "pro" | "full") {
        return Err(AppError::Validation("Invalid subscription".into()).into());
    }
    let res=sqlx::query("UPDATE tenant_resources SET plan=$2,expires_at=$3,source_version=$4,updated_at=now()
        WHERE org_id=$1 AND (source_version<$4 OR (source_version=$4 AND plan=$2 AND expires_at IS NOT DISTINCT FROM $3))")
        .bind(org).bind(&grant.plan).bind(grant.expires_at).bind(grant.version).execute(&mut *conn).await?;
    if res.rows_affected() == 0 {
        return Err(AppError::Conflict("Stale subscription".into()).into());
    }
    Ok(())
}
