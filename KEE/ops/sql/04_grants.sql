GRANT USAGE ON SCHEMA public TO kee_ops_owner;
GRANT SELECT ON
  public.organizations,
  public.users,
  public.workspaces,
  public.knowledge_bases,
  public.documents,
  public.chunks,
  public.managed_tenants,
  public.tenant_resources,
  public.resource_plans,
  public.resource_daily,
  public.resource_events,
  public.resource_leases,
  public.document_versions
TO kee_ops_owner;
GRANT SELECT ON public.active_resources TO kee_ops_owner;
GRANT USAGE ON SCHEMA kee_ops TO kee_ops_owner;
GRANT EXECUTE ON FUNCTION public.resource_space(uuid, boolean) TO kee_ops_owner;
GRANT EXECUTE ON FUNCTION kee_ops.resource_space(uuid, boolean) TO kee_ops_owner;
GRANT EXECUTE ON FUNCTION kee_ops.resource_space(uuid, boolean) TO kee_ops_refresh;
GRANT EXECUTE ON FUNCTION public.vector_dims(vector) TO kee_ops_owner;

GRANT USAGE ON SCHEMA kee_ops TO kee_ops_reader;
GRANT SELECT ON
  kee_ops.v_tenants,
  kee_ops.v_daily,
  kee_ops.v_events,
  kee_ops.v_kb_assets,
  kee_ops.mv_vectors,
  kee_ops.mv_vector_kb,
  kee_ops.mv_space,
  kee_ops.v_limits,
  kee_ops.v_refresh,
  kee_ops.v_meta
TO kee_ops_reader;

GRANT USAGE ON SCHEMA kee_ops TO kee_ops_refresh;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM kee_ops_reader;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM kee_ops_reader;
ALTER ROLE kee_ops_reader SET default_transaction_read_only = on;
ALTER ROLE kee_ops_reader SET statement_timeout = '5s';
