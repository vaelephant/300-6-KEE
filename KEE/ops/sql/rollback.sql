-- 仅删除本模块创建的对象。不使用 CASCADE 扫全库，不回滚 0132–0135。
DROP VIEW IF EXISTS kee_ops.v_meta;
DROP VIEW IF EXISTS kee_ops.v_refresh;
DROP VIEW IF EXISTS kee_ops.v_limits;
DROP MATERIALIZED VIEW IF EXISTS kee_ops.mv_vector_kb;
DROP MATERIALIZED VIEW IF EXISTS kee_ops.mv_vectors;
DROP MATERIALIZED VIEW IF EXISTS kee_ops.mv_space;
DROP FUNCTION IF EXISTS kee_ops.resource_space(uuid, boolean);
DROP VIEW IF EXISTS kee_ops.v_kb_assets;
DROP VIEW IF EXISTS kee_ops.v_events;
DROP VIEW IF EXISTS kee_ops.v_daily;
DROP VIEW IF EXISTS kee_ops.v_tenants;
DROP TABLE IF EXISTS kee_ops.schema_meta;
DROP TABLE IF EXISTS kee_ops.refresh_runs;
DROP SCHEMA IF EXISTS kee_ops;
-- 角色保留，避免误删共享登录。需要时由 DBA 单独 DROP ROLE。
