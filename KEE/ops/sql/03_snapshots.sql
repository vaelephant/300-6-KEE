SET ROLE kee_ops_owner;

CREATE TABLE IF NOT EXISTS kee_ops.refresh_runs (
  object_name text PRIMARY KEY,
  last_success_at timestamptz,
  last_attempt_at timestamptz,
  last_duration_ms integer,
  last_status text NOT NULL DEFAULT 'never',
  last_error text
);

CREATE TABLE IF NOT EXISTS kee_ops.schema_meta (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO kee_ops.refresh_runs(object_name)
VALUES ('mv_space'), ('mv_vectors'), ('mv_vector_kb')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION kee_ops.resource_space(tenant uuid, history_enabled boolean)
RETURNS TABLE(storage_bytes bigint, documents bigint, bases bigint, trash_bytes bigint)
LANGUAGE sql
SET search_path = public, pg_temp
AS $$
  SELECT * FROM public.resource_space(tenant, history_enabled);
$$;

DROP VIEW IF EXISTS kee_ops.v_limits;
DROP MATERIALIZED VIEW IF EXISTS kee_ops.mv_space;
CREATE MATERIALIZED VIEW kee_ops.mv_space AS
SELECT
  a.org_id,
  s.storage_bytes,
  s.documents,
  s.bases,
  s.trash_bytes,
  a.history,
  now() AS snapped_at
FROM public.active_resources a
CROSS JOIN LATERAL kee_ops.resource_space(a.org_id, a.history) s
WITH NO DATA;

CREATE MATERIALIZED VIEW IF NOT EXISTS kee_ops.mv_vectors AS
SELECT
  c.kb_id,
  kind.vector_kind,
  public.vector_dims(kind.embedding) AS dims,
  count(*)::bigint AS vectors,
  (count(*) * public.vector_dims(kind.embedding) * 4)::bigint AS payload_bytes
FROM public.chunks c
JOIN public.documents d ON d.id = c.document_id AND d.kb_id = c.kb_id
CROSS JOIN LATERAL (
  VALUES
    ('original', c.embedding),
    ('context', c.context_embedding)
) AS kind(vector_kind, embedding)
WHERE c.superseded_at IS NULL
  AND d.deleted_at IS NULL
  AND d.purged_at IS NULL
  AND d.status = 'ready'
  AND kind.embedding IS NOT NULL
GROUP BY c.kb_id, kind.vector_kind, public.vector_dims(kind.embedding)
WITH NO DATA;

CREATE MATERIALIZED VIEW IF NOT EXISTS kee_ops.mv_vector_kb AS
SELECT
  c.kb_id,
  count(*) FILTER (WHERE c.superseded_at IS NULL)::bigint AS active_chunks,
  count(*) FILTER (WHERE c.superseded_at IS NULL AND c.embedding IS NOT NULL)::bigint AS original_vectors,
  count(*) FILTER (WHERE c.superseded_at IS NULL AND c.context_embedding IS NOT NULL)::bigint AS context_vectors,
  count(*) FILTER (
    WHERE c.superseded_at IS NULL AND (c.embedding IS NOT NULL OR c.context_embedding IS NOT NULL)
  )::bigint AS covered_chunks
FROM public.chunks c
JOIN public.documents d ON d.id = c.document_id AND d.kb_id = c.kb_id
WHERE d.deleted_at IS NULL AND d.purged_at IS NULL AND d.status = 'ready'
GROUP BY c.kb_id
WITH NO DATA;

DROP VIEW IF EXISTS kee_ops.v_limits;
CREATE VIEW kee_ops.v_limits AS
SELECT
  t.org_id,
  t.effective_plan,
  a.storage_bytes AS storage_limit,
  a.documents AS document_limit,
  a.bases AS base_limit,
  a.searches AS search_limit,
  a.concurrency AS concurrency_limit,
  a.history,
  CASE WHEN s.history IS NOT DISTINCT FROM a.history THEN s.storage_bytes END AS storage_bytes,
  CASE WHEN s.history IS NOT DISTINCT FROM a.history THEN s.documents END AS documents,
  CASE WHEN s.history IS NOT DISTINCT FROM a.history THEN s.bases END AS bases,
  CASE WHEN s.history IS NOT DISTINCT FROM a.history THEN s.trash_bytes END AS trash_bytes,
  s.snapped_at AS space_snapped_at,
  (s.history IS DISTINCT FROM a.history) AS space_history_mismatch,
  COALESCE(m.searches, 0)::bigint AS month_searches,
  (
    SELECT count(*)::bigint
    FROM public.resource_leases l
    WHERE l.org_id = t.org_id AND l.until_at > now()
  ) AS active_leases,
  t.expires_at
FROM kee_ops.v_tenants t
LEFT JOIN public.active_resources a ON a.org_id = t.org_id
LEFT JOIN kee_ops.mv_space s ON s.org_id = t.org_id
LEFT JOIN (
  SELECT org_id, sum(searches) AS searches
  FROM kee_ops.v_daily
  WHERE day >= date_trunc('month', now() AT TIME ZONE 'Asia/Shanghai')::date
    AND day < (date_trunc('month', now() AT TIME ZONE 'Asia/Shanghai') + interval '1 month')::date
  GROUP BY org_id
) m ON m.org_id = t.org_id;

CREATE OR REPLACE VIEW kee_ops.v_refresh AS
SELECT
  object_name,
  last_success_at,
  last_attempt_at,
  last_duration_ms,
  last_status,
  (last_success_at IS NULL OR last_success_at < now() - interval '30 minutes') AS stale
FROM kee_ops.refresh_runs;

CREATE OR REPLACE VIEW kee_ops.v_meta AS
SELECT key, value, updated_at
FROM kee_ops.schema_meta;

RESET ROLE;
