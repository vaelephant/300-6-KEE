-- 由 kee_ops_refresh 执行。幂等、防重入。
SELECT pg_advisory_lock(81317001);

SET ROLE kee_ops_owner;
SET search_path = public, kee_ops;

DO $$
DECLARE
  started timestamptz := clock_timestamp();
  populated boolean;
BEGIN
  UPDATE kee_ops.refresh_runs
     SET last_attempt_at = started, last_status = 'running'
   WHERE object_name IN ('mv_space', 'mv_vectors', 'mv_vector_kb');

  SELECT ispopulated INTO populated FROM pg_matviews WHERE schemaname = 'kee_ops' AND matviewname = 'mv_space';
  IF populated THEN
    REFRESH MATERIALIZED VIEW CONCURRENTLY kee_ops.mv_space;
  ELSE
    REFRESH MATERIALIZED VIEW kee_ops.mv_space;
    CREATE UNIQUE INDEX IF NOT EXISTS mv_space_org_uidx ON kee_ops.mv_space (org_id);
  END IF;

  SELECT ispopulated INTO populated FROM pg_matviews WHERE schemaname = 'kee_ops' AND matviewname = 'mv_vectors';
  IF populated THEN
    REFRESH MATERIALIZED VIEW CONCURRENTLY kee_ops.mv_vectors;
  ELSE
    REFRESH MATERIALIZED VIEW kee_ops.mv_vectors;
    CREATE UNIQUE INDEX IF NOT EXISTS mv_vectors_uidx ON kee_ops.mv_vectors (kb_id, vector_kind, dims);
  END IF;

  SELECT ispopulated INTO populated FROM pg_matviews WHERE schemaname = 'kee_ops' AND matviewname = 'mv_vector_kb';
  IF populated THEN
    REFRESH MATERIALIZED VIEW CONCURRENTLY kee_ops.mv_vector_kb;
  ELSE
    REFRESH MATERIALIZED VIEW kee_ops.mv_vector_kb;
    CREATE UNIQUE INDEX IF NOT EXISTS mv_vector_kb_uidx ON kee_ops.mv_vector_kb (kb_id);
  END IF;

  UPDATE kee_ops.refresh_runs
     SET last_success_at = clock_timestamp(),
         last_duration_ms = (extract(epoch FROM clock_timestamp() - started) * 1000)::int,
         last_status = 'ok',
         last_error = NULL
   WHERE object_name IN ('mv_space', 'mv_vectors', 'mv_vector_kb');
EXCEPTION WHEN OTHERS THEN
  UPDATE kee_ops.refresh_runs
     SET last_status = 'error',
         last_error = 'refresh_failed',
         last_duration_ms = (extract(epoch FROM clock_timestamp() - started) * 1000)::int
   WHERE object_name IN ('mv_space', 'mv_vectors', 'mv_vector_kb');
  RAISE;
END $$;

RESET ROLE;
SELECT pg_advisory_unlock(81317001);
