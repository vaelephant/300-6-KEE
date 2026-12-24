# 多租户接入与验收

## 启用

从更新后的源码重新构建 kee-server 和 web。默认 compose 镜像不包含本次修改，使用本地构建镜像或直接从 KEE 目录启动。首次上线前备份 PostgreSQL 和数据目录。服务启动时执行 0132 迁移。已有用户、工作区、文件归属保持不变。需要回退时保留迁移文件及数据库记录，避免旧版服务绕过新权限。

先在受信环境完成首个 KEE 管理员注册。不要把未初始化的服务开放到公网。执行 `openssl rand -hex 32` 为每个接入应用生成独立密钥。把下面的占位符替换为生成结果，写入 KEE 服务进程环境或 KEE/.env，重启服务。

```dotenv
KEE_TENANT_KEYS='{"bid":"替换为随机密钥"}'
KEE_ISOLATE_REGISTRATION=1
```

每个接入应用使用不同的标识和密钥。应用密钥至少 32 字节，服务端拒绝重复值。它可管理本应用的全部租户及重发令牌，须按管理凭据保护。禁止放入浏览器、日志、仓库。非本机接入使用 HTTPS。未配置应用密钥时，应用开户 API 默认拒绝请求。

启用 KEE_TENANT_KEYS 或设置 KEE_ISOLATE_REGISTRATION=1 后，后续自助注册（包括 SSO 首次建号）按人新建组织、工作空间、General 库。只给工作空间所有者和本库管理权限。部署管理代开账号仍在管理员本组织。未启用上述配置的旧单组织部署保留注册行为。需要关闭自助注册时在部署设置关闭。启用后请持续保留隔离开关。

在「账号 → 系统管理 → 部署 → 租户管理」查看组织 ID、应用、知识库数及状态。平台管理员可以停用和恢复其他组织，不能停用自己的组织。平台停用优先于应用暂停。状态变更对后续鉴权生效，不撤销已返回的内容，不强制中断正在运行的任务。平台管理员不因拥有管理权获得其他组织知识库的内容权限。基础设施、作业调度、模型并发和数据库仍为部署共享，隔离由业务权限和数据库成员约束实现。

## 服务端接口

接口前缀为 /api/v1。请求头使用 X-KEE-Application（例如 bid）和 Authorization（Bearer 加应用密钥）。每个外部主体持久保存一个随机 UUID。应用和 UUID 联合唯一，企业名称不参与身份判断。

| 方法和路径 | 行为 |
| --- | --- |
| GET /tenants?offset=0 | 列出本应用的租户，每页 100 个，无明文令牌 |
| PUT /tenants/{uuid} | 提交 {"name":"企业名称"}，在同一事务建立组织、工作空间、服务身份、私有知识库和单库 write PAT |
| PATCH /tenants/{uuid} | 提交 {"action":"suspend"} 或 {"action":"resume"} 控制应用侧访问 |
| PATCH /tenants/{uuid} | 提交 {"action":"rename","name":"新名称"} 修改组织显示名 |
| PATCH /tenants/{uuid} | 提交 {"action":"rotate","scope":"read"} 或 write，撤销原服务令牌并重发 |

首次 PUT 返回 tenant_id、workspace_id、kb_id、suspended、token_id、pat。重复 PUT 不轮换也不返回令牌。仅在首次创建和轮换时保存明文。服务 PAT 限在本库，默认不自动到期，请定期轮换，轮换后同步更新调用端。服务身份不支持网页登录。用 PAT 调用[文档 REST API](document-token-api.md)，不能用应用管理密钥直接访问文档。

## 验证

在隔离的空测试库中启动本地服务，打开注册，配置 bid 和 other 两个独立应用。在相同环境下安装 httpx，执行 `KEE_TEST_EMPTY_TENANTS=1 python scripts/test_tenant_api.py`。默认端口 1516，可设置 KEE_TEST_PORT。脚本会创建持久测试数据，仅用于一次性环境。
