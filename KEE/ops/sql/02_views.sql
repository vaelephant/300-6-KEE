SET ROLE kee_ops_owner;

CREATE OR REPLACE VIEW kee_ops.v_tenants AS
SELECT
  o.id AS org_id,
  o.name,
  o.created_at,
  mt.application,
  o.disabled AS platform_disabled,
  COALESCE(mt.suspended, false) AS app_suspended,
  CASE
    WHEN o.disabled THEN 'disabled'
    WHEN COALESCE(mt.suspended, false) THEN 'suspended'
    ELSE 'normal'
  END AS status,
  (
    SELECT count(*)::bigint
    FROM public.users u
    WHERE u.org_id = o.id
      AND u.deactivated_at IS NULL
      AND (mt.service_id IS NULL OR u.id <> mt.service_id)
  ) AS member_count,
  (
    SELECT count(*)::bigint
    FROM public.users u
    WHERE u.org_id = o.id
      AND u.deactivated_at IS NULL
      AND mt.service_id IS NOT NULL
      AND u.id = mt.service_id
  ) AS service_account_count,
  (SELECT count(*)::bigint FROM public.workspaces w WHERE w.org_id = o.id) AS workspace_count,
  r.plan AS assigned_plan,
  r.override_plan,
  r.manual,
  r.expires_at,
  a.code AS effective_plan,
  a.name AS effective_plan_name,
  a.revision AS plan_revision
FROM public.organizations o
LEFT JOIN public.managed_tenants mt ON mt.org_id = o.id
LEFT JOIN public.tenant_resources r ON r.org_id = o.id
LEFT JOIN public.active_resources a ON a.org_id = o.id;

CREATE OR REPLACE VIEW kee_ops.v_daily AS
SELECT
  d.org_id,
  d.day,
  d.calls,
  d.failed,
  d.searches,
  d.model_calls,
  d.input_tokens,
  d.output_tokens,
  d.unknown_calls
FROM public.resource_daily d;

CREATE OR REPLACE VIEW kee_ops.v_events AS
SELECT
  e.id,
  e.org_id,
  e.occurred_at,
  e.kind,
  CASE
    WHEN e.kind = 'api' AND e.label ~ '^(GET|POST|PUT|PATCH|DELETE) /' THEN left(e.label, 180)
    WHEN e.kind = 'search' AND e.label ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN e.label
    WHEN e.kind = 'model' AND e.label !~* '(sk-|api[_-]?key|password|secret|bearer |@)' THEN left(e.label, 80)
    ELSE '[redacted]'
  END AS label,
  e.status,
  e.elapsed_ms,
  e.input_tokens,
  e.output_tokens,
  e.usage_known,
  e.plan,
  e.revision
FROM public.resource_events e;

CREATE OR REPLACE VIEW kee_ops.v_kb_assets AS
SELECT
  w.org_id,
  k.workspace_id,
  k.id AS kb_id,
  k.kind,
  k.context_level,
  count(d.id) FILTER (
    WHERE d.status = 'ready' AND d.deleted_at IS NULL AND d.purged_at IS NULL
  )::bigint AS ready_docs,
  count(d.id) FILTER (
    WHERE d.id IS NOT NULL AND d.purged_at IS NULL AND d.deleted_at IS NULL AND d.status <> 'ready'
  )::bigint AS unready_docs,
  count(d.id) FILTER (
    WHERE d.status = 'ready' AND d.deleted_at IS NULL AND d.purged_at IS NULL AND d.token_count IS NULL
  )::bigint AS unmeasured_docs,
  COALESCE(sum(d.token_count) FILTER (
    WHERE d.status = 'ready' AND d.deleted_at IS NULL AND d.purged_at IS NULL
  ), 0)::bigint AS measured_tokens,
  COALESCE(sum(d.chunk_count) FILTER (
    WHERE d.status = 'ready' AND d.deleted_at IS NULL AND d.purged_at IS NULL
  ), 0)::bigint AS library_chunks,
  count(d.id) FILTER (
    WHERE d.status = 'ready' AND d.deleted_at IS NULL AND d.purged_at IS NULL AND d.sha256 <> 'memory:log'
  )::bigint AS context_eligible,
  count(d.id) FILTER (
    WHERE d.status = 'ready' AND d.deleted_at IS NULL AND d.purged_at IS NULL AND d.sha256 <> 'memory:log'
      AND d.context_state = 'ready' AND d.context_level = k.context_level
  )::bigint AS context_ready,
  count(d.id) FILTER (
    WHERE d.status = 'ready' AND d.deleted_at IS NULL AND d.purged_at IS NULL AND d.sha256 <> 'memory:log'
      AND d.context_state = 'queued'
  )::bigint AS context_queued,
  count(d.id) FILTER (
    WHERE d.status = 'ready' AND d.deleted_at IS NULL AND d.purged_at IS NULL AND d.sha256 <> 'memory:log'
      AND d.context_state = 'running'
  )::bigint AS context_running,
  count(d.id) FILTER (
    WHERE d.status = 'ready' AND d.deleted_at IS NULL AND d.purged_at IS NULL AND d.sha256 <> 'memory:log'
      AND d.context_state = 'failed'
  )::bigint AS context_failed,
  max(d.context_model) FILTER (
    WHERE d.status = 'ready' AND d.deleted_at IS NULL AND d.purged_at IS NULL AND d.context_model IS NOT NULL
  ) AS context_model
FROM public.knowledge_bases k
JOIN public.workspaces w ON w.id = k.workspace_id
LEFT JOIN public.documents d ON d.kb_id = k.id
GROUP BY w.org_id, k.workspace_id, k.id, k.kind, k.context_level;

RESET ROLE;
