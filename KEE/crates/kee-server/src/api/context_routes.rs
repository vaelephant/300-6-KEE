use super::documents_routes::require_reader_kb;
use crate::{
    auth::{AuthUser, SessionOrToken},
    error::ApiResult,
    state::AppState,
};
use axum::{
    extract::{Path, State},
    Json,
};
use kee_core::{models::Role, AppError};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

pub async fn status(
    State(st): State<AppState>,
    caller: SessionOrToken,
    Path(kb): Path<Uuid>,
) -> ApiResult<Json<Value>> {
    let k = require_reader_kb(&st, &caller, kb).await?;
    let role = kee_store::access::kb_role(&st.pool, &caller.user, &k).await?;
    let (level,total,ready,pending,failed):(i32,i64,i64,i64,i64)=sqlx::query_as(
        "SELECT k.context_level,count(d.id),count(*) FILTER(WHERE d.context_state='ready' AND d.context_level=k.context_level),
          count(*) FILTER(WHERE d.context_state IN ('queued','running')),count(*) FILTER(WHERE d.context_state='failed')
          FROM knowledge_bases k LEFT JOIN documents d ON d.kb_id=k.id AND d.status='ready'
          AND d.deleted_at IS NULL AND d.sha256<>'memory:log'
          WHERE k.id=$1 GROUP BY k.id")
          .bind(kb).fetch_one(&st.pool).await?;
    Ok(Json(
        json!({"level":level,"total":total,"ready":ready,"pending":pending,"failed":failed,
        "admin":role.is_some_and(|r|r>=Role::Admin)}),
    ))
}

#[derive(Deserialize)]
pub struct Config {
    level: i32,
}

pub async fn configure(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(kb): Path<Uuid>,
    Json(req): Json<Config>,
) -> ApiResult<Json<Value>> {
    let k = kee_store::access::require_kb(&st.pool, &user, kb, Role::Admin).await?;
    if !(0..=2).contains(&req.level) {
        return Err(AppError::Validation("Expected L0, L1 or L2".into()).into());
    }
    if req.level > 0
        && !kee_store::settings::get(&st.pool, k.workspace_id)
            .await?
            .is_some_and(|s| s.chat_ready())
    {
        return Err(AppError::Validation(
            "请先配置工作区对话模型 / Configure a chat model first".into(),
        )
        .into());
    }
    let mut tx = st.pool.begin().await?;
    sqlx::query("UPDATE knowledge_bases SET context_level=$2 WHERE id=$1")
        .bind(kb)
        .bind(req.level)
        .execute(&mut *tx)
        .await?;
    // Disabling restores original retrieval immediately, without spending model tokens.
    if req.level == 0 {
        sqlx::query("UPDATE documents SET context_state='idle',context_run=NULL WHERE kb_id=$1")
            .bind(kb)
            .execute(&mut *tx)
            .await?;
    } else {
        let docs:Vec<Uuid>=sqlx::query_scalar("SELECT id FROM documents WHERE kb_id=$1 AND deleted_at IS NULL
        AND status='ready' AND sha256<>'memory:log' AND NOT (context_state='ready' AND context_level=$2)
        ORDER BY id FOR NO KEY UPDATE").bind(kb).bind(req.level).fetch_all(&mut *tx).await?;
        for id in docs {
            kee_store::documents::queue_context(&mut tx, id, req.level).await?;
        }
    }
    tx.commit().await?;
    Ok(Json(json!({"level":req.level})))
}

#[derive(Deserialize)]
pub struct Query {
    q: String,
}

pub async fn compare(
    State(st): State<AppState>,
    caller: SessionOrToken,
    Path(kb): Path<Uuid>,
    Json(req): Json<Query>,
) -> ApiResult<Json<Value>> {
    let k = require_reader_kb(&st, &caller, kb).await?;
    let q = req.q.trim();
    if q.is_empty() || q.chars().count() > 2000 {
        return Err(AppError::Validation("Expected 1–2000 characters".into()).into());
    }
    let ready:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM documents d JOIN knowledge_bases k ON k.id=d.kb_id
        WHERE k.id=$1 AND k.context_level>0 AND d.context_level=k.context_level AND d.context_state='ready'
        AND d.status='ready' AND d.deleted_at IS NULL)").bind(kb).fetch_one(&st.pool).await?;
    if !ready {
        return Err(
            AppError::Conflict("暂无可评测的增强文档 / No enhanced documents ready".into()).into(),
        );
    }
    let (baseline, enhanced, vector_used) =
        crate::retrieval::compare(&st, kb, k.workspace_id, q).await?;
    Ok(Json(
        json!({"baseline":baseline,"enhanced":enhanced,"vector_used":vector_used}),
    ))
}
