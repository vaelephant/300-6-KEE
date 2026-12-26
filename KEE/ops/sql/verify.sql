-- 以 kee_ops_reader 执行。下列业务表读取必须失败。
SELECT current_user, has_table_privilege('public.users', 'SELECT') AS can_read_users;
SELECT count(*) FROM kee_ops.v_tenants;
