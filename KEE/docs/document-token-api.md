# 文档 REST API 的个人令牌授权

在账号的个人访问令牌页面选择目标知识库，按实际用途签发 read 或 write 令牌。
服务端以 Authorization: Bearer <PAT> 调用。保留原有网页会话。现有令牌也会按以下范围生效，请复核已有 write 令牌的授权范围。

| /api/v1 下的接口 | 最低角色 | 令牌 |
| --- | --- | --- |
| GET /kbs/{kb_id}/documents/access | viewer | read 或 write |
| GET /kbs/{kb_id}/documents | viewer | read 或 write |
| GET /documents/{id} | viewer | read 或 write |
| POST /kbs/{kb_id}/documents（multipart 文件） | editor | write |
| DELETE /documents/{id}（移入回收站） | editor | write |

权限查询返回 can_read 和 can_write 两个布尔值，仅用于界面提示。每次操作都重新校验令牌有效性、知识库范围和角色。越界读取返回 404，无写权限返回 403。上传、删除审计详情含 token_id，禁止记录令牌原文。永久删除、恢复等权限未扩大。

在 KEE 目录中设置 KEE_DATABASE_URL 指向隔离测试库，然后运行
`KEE_TEST_REQUIRE_DB=1 cargo test -p kee-server token_read_tests`。
