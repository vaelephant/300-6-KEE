-- 只检测，不改业务对象。由 DBA 在应用 ops SQL 前执行。
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'organizations') THEN
    RAISE EXCEPTION 'missing public.organizations; run KEE migrations first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'organizations' AND column_name = 'disabled') THEN
    RAISE EXCEPTION 'migration 0132 is required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'resource_events') THEN
    RAISE EXCEPTION 'migration 0133 is required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'documents' AND column_name = 'token_count') THEN
    RAISE EXCEPTION 'migration 0134 is required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'knowledge_bases' AND column_name = 'context_level') THEN
    RAISE EXCEPTION 'migration 0135 is required';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM information_schema.role_table_grants
    WHERE grantee = 'PUBLIC'
      AND table_schema = 'public'
      AND table_name IN ('users', 'documents', 'chunks', 'llm_settings')
      AND privilege_type = 'SELECT'
  ) THEN
    RAISE NOTICE 'PUBLIC still has SELECT on sensitive tables; report this before tightening shared grants';
  END IF;
END $$;
