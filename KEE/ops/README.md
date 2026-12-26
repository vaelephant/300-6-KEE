# KEE SaaS 运营管理中心

独立 Next.js 应用。只读查询 `kee_ops` 视图，登录复用 KEE 部署管理员。原 Rust 服务、`web/` 后台和业务表保持不变。

操作步骤见 [使用说明](../docs/ops-usage.md)。

## 前提

- Node.js 20.9+、pnpm
- PostgreSQL 16+ 且已启用 pgvector
- 已执行 KEE 迁移至 0135
- 本机无 Docker 时，使用已安装的 PostgreSQL/pgvector。有 Docker 时可先 `cd KEE && docker compose up -d db`

macOS 无 Docker 时，可用本机 Postgres 监听独立端口，不要占用正在跑的业务库。先建空库，再启动一次 `kee-server` 让它执行 0001–0135，最后应用 `ops/sql`。

## 初始化

```bash
cd KEE/ops
cp .env.example .env
pnpm install --frozen-lockfile
```

由 DBA 或独立发布账号执行（不要用 Web 进程跑 DDL）：

```bash
export KEE_OPS_ADMIN_DATABASE_URL=postgresql://OWNER:PASSWORD@127.0.0.1:1517/utopia
export KEE_OPS_READER_PASSWORD=CHANGE_ME
export KEE_OPS_REFRESH_PASSWORD=CHANGE_ME
pnpm db:apply
pnpm stats:refresh
# db:apply 会重建空间快照，必须紧接着刷新，否则页面会报快照未填充
```

`sql/` 顺序：`00_preflight` → `01_roles` → `02_views` → `03_snapshots` → `04_grants`。回滚用 `sql/rollback.sql`，不回滚 0132–0135。角色默认保留，避免误删共享登录。

把 `.env` 中的 `KEE_OPS_DATABASE_URL` 改成 `kee_ops_reader`。刷新进程单独注入 `KEE_OPS_REFRESH_DATABASE_URL`，默认每 15 分钟执行 `pnpm stats:refresh`。刷新失败会保留上次成功快照，系统页显示过期。

## 启动

先启动 KEE API（`:1516`），再：

```bash
cd KEE/ops
pnpm db:verify
pnpm dev
```

浏览器打开 http://127.0.0.1:8317 ，使用 KEE 平台管理员账号登录。第一个注册用户是部署管理员。知识库 owner 不能进入。会话在进程内，重启后需重新登录。

生产使用 `pnpm build && pnpm start`。若只让本机 Nginx 反代，改用 `pnpm start:prod`，进程只监听 `127.0.0.1:8317`。独立域名终止 HTTPS 后，把 `KEE_OPS_ORIGIN` 设为对外源，Cookie 会带 Secure。反向代理只转发到本机 8317，不要把数据库口令或上游令牌写进前端环境变量。

同步到服务器可用 `KEE_OPS_SSH=user@host KEE_OPS_SSH_PORT=23322 ./scripts/deploy-server.sh`。该脚本只同步代码并构建，不写入口令，也不对生产库执行 DDL。单元文件在 `deploy/`。

升级时先停调度与 ops，再应用新的 `ops/sql` 并刷新快照。失败则执行 `sql/rollback.sql` 后恢复上一版 ops 进程。原 KEE 登录、文库、图谱和检索不受影响。

若部署关闭了密码登录，本版会提示需另接已有 OIDC，不会绕过登录。

## 验收

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
pnpm test:e2e
```

集成测试在数据库不可用时必须失败。验收数据只写入隔离库：`pnpm fixtures:gen`。对账：`pnpm stats:reconcile`。P0 不展示金额、收入或支付。T12 性能样本需另建，不以模拟图表代替压测。

## 权限边界

- 运行账号只能 `SELECT` 授权视图
- 禁止把数据库口令、上游令牌传给客户端组件
- 业务写操作回到 KEE 原后台
- 导出 CSV 带 UTF-8 BOM，并中和公式注入
