//! One low-concurrency pass over pre-0134 files. Never invoke OCR, LLMs,
//! embedding, extraction or indexing to populate a display statistic.
use crate::state::AppState;
use uuid::Uuid;

pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        if let Err(error) = backfill(&state, None).await {
            tracing::warn!(%error, "document token backfill interrupted");
        }
    });
}

pub(crate) async fn backfill(state: &AppState, scope: Option<Uuid>) -> anyhow::Result<()> {
    let mut after = Uuid::nil();
    loop {
        let rows: Vec<(Uuid, Uuid, String, String, i32, i32)> = sqlx::query_as(
            "SELECT id, kb_id, sha256, filename, text_len, chunk_count FROM documents
             WHERE id > $1 AND token_count IS NULL AND status = 'ready'
               AND deleted_at IS NULL AND purged_at IS NULL
               AND ($2::uuid IS NULL OR kb_id = $2)
               AND NOT EXISTS (SELECT 1 FROM chunks c WHERE c.document_id = documents.id
                               AND c.superseded_at IS NULL AND c.origin <> 'stated')
             ORDER BY id LIMIT 32",
        )
        .bind(after)
        .bind(scope)
        .fetch_all(&state.pool)
        .await?;
        if rows.is_empty() {
            return Ok(());
        }
        for (id, kb, sha, name, len, chunks) in rows {
            after = id;
            let count = if sha == "memory:log" {
                let entries: Vec<String> = sqlx::query_scalar(
                    "SELECT text FROM chunks WHERE document_id = $1 AND superseded_at IS NULL",
                )
                .bind(id)
                .fetch_all(&state.pool)
                .await?;
                tokio::task::spawn_blocking(move || {
                    entries
                        .iter()
                        .map(|s| kee_ingest::count_tokens(s) as i64)
                        .sum::<i64>()
                })
                .await?
            } else {
                let Ok(bytes) = state.blob.get(&sha).await else {
                    continue;
                };
                let Some(n) = tokio::task::spawn_blocking(move || {
                    let parsed = kee_ingest::parse(&name, &bytes).ok()?;
                    let text = kee_core::without_nul(&parsed.text);
                    (text.chars().count() == len as usize)
                        .then(|| kee_ingest::count_tokens(&text) as i64)
                })
                .await?
                else {
                    continue;
                };
                n
            };
            // A newer upload or an appended memory wins the race.
            let updated = sqlx::query(
                "UPDATE documents SET token_count = $2 WHERE id = $1 AND sha256 = $3
                 AND token_count IS NULL AND status = 'ready' AND deleted_at IS NULL
                 AND chunk_count = $4 AND text_len = $5 AND purged_at IS NULL",
            )
            .bind(id)
            .bind(count)
            .bind(&sha)
            .bind(chunks)
            .bind(len)
            .execute(&state.pool)
            .await?;
            if updated.rows_affected() == 1 {
                state.emit_document(kb, id);
            }
        }
        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
    }
}
