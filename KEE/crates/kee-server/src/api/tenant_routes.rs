//! Control plane. Application secrets are never valid as document credentials.
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap};
use axum::Json;
use kee_core::AppError;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use subtle::ConstantTimeEq;
use uuid::Uuid;

use crate::error::ApiResult;
use crate::state::AppState;

fn application(headers: &HeaderMap) -> ApiResult<String> {
    let app = headers
        .get("x-kee-application")
        .and_then(|h| h.to_str().ok())
        .filter(|s| !s.is_empty() && s.len() <= 64)
        .ok_or(AppError::Unauthorized)?;
    let key = headers
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .ok_or(AppError::Unauthorized)?;
    let keys: HashMap<String, String> =
        serde_json::from_str(&std::env::var("KEE_TENANT_KEYS").unwrap_or_default())
            .map_err(|_| AppError::Unauthorized)?;
    let stored = keys.get(app).ok_or(AppError::Unauthorized)?;
    if stored.len() < 32
        || !bool::from(stored.as_bytes().ct_eq(key.as_bytes()))
        || keys.values().filter(|v| *v == stored).count() != 1
    {
        return Err(AppError::Unauthorized.into());
    }
    Ok(app.to_owned())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Create {
    entitlement:Option<super::resources::Entitlement>,
    name: String,
}

#[derive(Deserialize)]
pub struct Page {
    #[serde(default)]
    offset: i64,
}

pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<Page>,
) -> ApiResult<Json<Value>> {
    let app = application(&headers)?;
    let items: Vec<Value> = sqlx::query_scalar(
        "SELECT jsonb_build_object('external_id',t.external_id,'tenant_id',t.org_id,
            'name',o.name,'workspace_id',t.workspace_id,'kb_id',t.kb_id,
            'suspended',(t.suspended OR o.disabled),'created_at',t.created_at)
         FROM managed_tenants t JOIN organizations o ON o.id=t.org_id
         WHERE application=$1 ORDER BY t.created_at,t.external_id LIMIT 100 OFFSET $2",
    )
    .bind(app)
    .bind(page.offset.max(0))
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(json!({"items":items})))
}

#[derive(sqlx::FromRow)]
struct Tenant {
    org_id: Uuid,
    workspace_id: Uuid,
    kb_id: Uuid,
    service_id: Uuid,
    suspended: bool,
}

impl Tenant {
    fn view(&self) -> Value {
        json!({"tenant_id":self.org_id,"workspace_id":self.workspace_id,
               "kb_id":self.kb_id,"suspended":self.suspended})
    }

    async fn issue(&self, conn: &mut sqlx::PgConnection, scope: &str) -> ApiResult<Value> {
        let (token, pat) = kee_store::tokens::issue_on(
            conn,
            self.service_id,
            "tenant-service",
            scope,
            Some(&[self.kb_id]),
            None,
        )
        .await?;
        kee_store::audit::record_on(
            conn,
            Some(self.kb_id),
            Some(self.service_id),
            "tenant.token_issued",
            "personal_token",
            Some(token.id),
            json!({"scope":scope}),
        )
        .await?;
        let mut body = self.view();
        body["pat"] = json!(pat);
        body["token_id"] = json!(token.id);
        Ok(body)
    }
}

async fn locked(conn: &mut sqlx::PgConnection, app: &str, id: Uuid) -> ApiResult<Option<Tenant>> {
    // Serialize first creation too, when no row exists for FOR UPDATE yet.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1,132))")
        .bind(format!("{app}:{id}"))
        .execute(&mut *conn)
        .await?;
    let blocked: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM managed_tenants t JOIN organizations o ON o.id=t.org_id
         WHERE t.application=$1 AND t.external_id=$2 AND o.disabled)",
    )
    .bind(app)
    .bind(id)
    .fetch_one(&mut *conn)
    .await?;
    if blocked {
        return Err(AppError::Forbidden.into());
    }
    Ok(sqlx::query_as::<_, Tenant>(
        "SELECT t.* FROM managed_tenants t JOIN organizations o ON o.id=t.org_id
         WHERE t.application=$1 AND t.external_id=$2 FOR UPDATE",
    )
    .bind(app)
    .bind(id)
    .fetch_optional(conn)
    .await?)
}

pub async fn create(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    Json(body): Json<Create>,
) -> ApiResult<Json<Value>> {
    let app = application(&headers)?;
    let name = body.name.trim();
    if name.is_empty() || name.chars().count() > 100 {
        return Err(AppError::Validation("Invalid tenant name".into()).into());
    }
    let mut tx = state.pool.begin().await?;
    if let Some(existing) = locked(&mut tx, &app, id).await? {
        // Replays never reveal a secret or invalidate a live credential.
        return Ok(Json(existing.view()));
    }
    let t = Tenant {
        org_id: Uuid::now_v7(),
        workspace_id: Uuid::now_v7(),
        kb_id: Uuid::now_v7(),
        service_id: Uuid::now_v7(),
        suspended: false,
    };
    sqlx::query("INSERT INTO organizations(id,name) VALUES($1,$2)")
        .bind(t.org_id)
        .bind(name)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO workspaces(id,org_id,name) VALUES($1,$2,$3)")
        .bind(t.workspace_id)
        .bind(t.org_id)
        .bind(name)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO users(id,org_id,email,password_hash,display_name)
                 VALUES($1,$2,$3,'!','Tenant service')",
    )
    .bind(t.service_id)
    .bind(t.org_id)
    .bind(format!("{}@service.invalid", t.service_id))
    .execute(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO memberships(user_id,workspace_id,role) VALUES($1,$2,'viewer')")
        .bind(t.service_id)
        .bind(t.workspace_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO knowledge_bases(id,workspace_id,name,visibility,ontology_lang)
                 VALUES($1,$2,$3,'restricted','zh')",
    )
    .bind(t.kb_id)
    .bind(t.workspace_id)
    .bind(name)
    .execute(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO kb_members(kb_id,user_id,role) VALUES($1,$2,'editor')")
        .bind(t.kb_id)
        .bind(t.service_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO managed_tenants(application,external_id,org_id,workspace_id,kb_id,service_id)
                 VALUES($1,$2,$3,$4,$5,$6)",
    )
    .bind(&app)
    .bind(id)
    .bind(t.org_id)
    .bind(t.workspace_id)
    .bind(t.kb_id)
    .bind(t.service_id)
    .execute(&mut *tx)
    .await?;
    if let Some(grant)=body.entitlement { super::resources::sync(&mut tx,t.org_id,grant).await?; }
    let result = t.issue(&mut tx, "write").await?;
    tx.commit().await?;
    Ok(Json(result))
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum Action {
    Subscribe { entitlement:super::resources::Entitlement },
    Suspend,
    Resume,
    Rename { name: String },
    Rotate { scope: String },
}

pub async fn update(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    Json(action): Json<Action>,
) -> ApiResult<Json<Value>> {
    let app = application(&headers)?;
    let mut tx = state.pool.begin().await?;
    let mut t = locked(&mut tx, &app, id).await?.ok_or(AppError::NotFound)?;
    let event = match action {
        Action::Subscribe {entitlement} => {
            super::resources::sync(&mut tx,t.org_id,entitlement).await?;
            "tenant.subscribed"
        }
        Action::Rotate { scope } => {
            if t.suspended {
                return Err(AppError::Forbidden.into());
            }
            sqlx::query(
                "UPDATE personal_tokens SET revoked_at=now()
                         WHERE user_id=$1 AND revoked_at IS NULL",
            )
            .bind(t.service_id)
            .execute(&mut *tx)
            .await?;
            let result = t.issue(&mut tx, &scope).await?;
            tx.commit().await?;
            return Ok(Json(result));
        }
        Action::Rename { name } => {
            let name = name.trim();
            if name.is_empty() || name.chars().count() > 100 {
                return Err(AppError::Validation("Invalid tenant name".into()).into());
            }
            sqlx::query("UPDATE organizations SET name=$1 WHERE id=$2")
                .bind(name)
                .bind(t.org_id)
                .execute(&mut *tx)
                .await?;
            "tenant.renamed"
        }
        op => {
            t.suspended = matches!(op, Action::Suspend);
            sqlx::query("UPDATE managed_tenants SET suspended=$1 WHERE org_id=$2")
                .bind(t.suspended)
                .bind(t.org_id)
                .execute(&mut *tx)
                .await?;
            if t.suspended {
                "tenant.suspended"
            } else {
                "tenant.resumed"
            }
        }
    };
    kee_store::audit::record_on(
        &mut tx,
        Some(t.kb_id),
        Some(t.service_id),
        event,
        "organization",
        Some(t.org_id),
        json!({"application":app}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(t.view()))
}
