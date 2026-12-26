-- 口令由 DBA 在执行后单独 ALTER ROLE，本脚本不写入口令。
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kee_ops_owner') THEN
    CREATE ROLE kee_ops_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kee_ops_reader') THEN
    CREATE ROLE kee_ops_reader LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kee_ops_refresh') THEN
    CREATE ROLE kee_ops_refresh LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

GRANT kee_ops_owner TO kee_ops_refresh;

CREATE SCHEMA IF NOT EXISTS kee_ops AUTHORIZATION kee_ops_owner;
REVOKE ALL ON SCHEMA kee_ops FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM kee_ops_reader;
ALTER ROLE kee_ops_owner SET search_path = public, kee_ops;
ALTER ROLE kee_ops_refresh SET search_path = public, kee_ops;
ALTER ROLE kee_ops_reader SET search_path = kee_ops;
-- CONNECT 由 apply 脚本按 current_database() 授予，避免写死库名。
