# KEE SaaS 运营管理中心开发需求文档

版本 V1.0　｜　2026-12-26　｜　交付对象：Cursor、研发与验收人员

基线为 [KEE main · 65cc15d](https://github.com/vaelephant/300-6-KEE/tree/65cc15df6e3ee5e975e1a208621530a3d80d5978/KEE)，数据库迁移至 0135。本文中的新目录、视图、页面、接口和性能目标均为待开发项。下文路径相对仓库内的 `KEE/`。

## 1. 给 Cursor 的执行任务

在 **`KEE/ops/`** 新建可独立启动、构建和部署的 Next.js 应用，产品名为 **KEE SaaS 运营管理中心**。首版供平台超级管理员使用，回答以下问题。

1. 有多少租户在用 KEE，哪些应用贡献了增量？
2. 哪些企业的存储、文档或本月检索额度快用完了？
3. 哪个租户、知识库的知识资产最多？模型消耗与原文规模相差多少？
4. 哪些接口变慢、失败增加？哪些知识库开启了 L1/L2 却未完成加工？
5. 哪些运营数字能对账，哪些还缺采集数据？

**第一版交付 P0 全部内容**，打通登录 → 总览 → 租户 → 知识库 → 指标追溯 → 筛选导出。每完成一阶段先运行相应测试。SQL、前端、API、测试、中文部署说明一并交付。禁止只交静态原型。P1/P2 仅规划，不擅自扩展计费、支付和数据采集。

- 现有 Rust 服务、`web/`（React + Vite）、`migrations/`、Cargo 工作区和原后台继续独立运行。首版不改 Rust、不重构原后台、不修改业务表和原触发器、不新建第二套租户。原后台继续负责写操作。
- 技术选型为 Next.js 16 App Router、TypeScript strict、React、Tailwind CSS、shadcn/ui、Recharts、TanStack Table、Zod、pg 和 pnpm。锁定经过测试的依赖版本并提交独立 lockfile。采用 Node.js 服务端运行时，统计 SQL 放在服务端。无需 GPU、Docker、Redis、独立向量库。
- 同机部署，开发端口建议 8317，可覆盖。KEE API 默认在 1516，现有 Vite 在 5173。首版单实例。不能把数据库口令、运营会话或上游令牌传给客户端组件。
- **首版只读**。业务统计只查专用 PostgreSQL 视图。会话使用进程内有界存储，重启需重新登录。审计写入独立结构化日志。运营侧管理会话、日志和刷新统计快照不写入 KEE 业务表。

## 2. 开发前必读的仓库契约

| 位置 | 复用方式 |
| --- | --- |
| [租户手册](tenants.md) · [0132](../migrations/0132_tenant_provisioning.sql) | `organizations.id` 是租户主键。外部身份由 application 与 external_id 联合确定。managed_tenants 只覆盖受管租户 |
| [资源套餐](resource-plans.md) · [0133](../migrations/0133_quota_meter.sql) | 复用 active_resources、resource_space、resource_snapshot 口径及事件入账触发器 |
| [0134](../migrations/0134_document_token_count.sql) · [文档存储](../crates/kee-store/src/documents.rs) | 对账文库返回的 kb_tokens、kb_chunks、kb_unmeasured |
| [0135](../migrations/0135_contextual_retrieval.sql) · [增强接口](../crates/kee-server/src/api/context_routes.rs) | 库配置、文档加工状态、原始与增强向量分开统计 |
| [计量](../crates/kee-server/src/meter.rs) · [检索](../crates/kee-server/src/retrieval.rs) | 核实 API、准入检索、模型事件各自的写入时点 |
| [登录](../crates/kee-server/src/api/auth_routes.rs) · [认证](../crates/kee-server/src/auth.rs) · [管理权限](../crates/kee-server/src/api/admin_routes.rs) | 复用部署级 is_admin。知识库 owner/admin 不能自动获得跨租户权限 |
| [资源接口](../crates/kee-server/src/api/resources.rs) · [原后台](../web/src/pages/Resources.tsx) | 租户权益、用量和事件抽样对账，保留既有配置入口 |
| [界面规范](../web/DESIGN.md) · [增强检索说明](contextual-retrieval.md) | 延续视觉风格，说明加工与检索评测的区别 |

数据归属沿 organizations → workspaces.org_id → knowledge_bases.workspace_id → documents.kb_id → chunks.document_id 逐级确定，另校验 chunks.kb_id 与文档一致。一个组织可能有多个工作区和多个知识库。禁止只查 managed_tenants.kb_id，禁止按企业名称合并。按 org_id 分别预聚合用量、资产、成员，再连接租户维表，避免多对多联表把用量乘以切片数。

### 2.1 现成 REST 接口

路径前缀 `/api/v1`。除登录和身份复核，以下接口主要用于人工或自动对账，不能逐租户循环调用来拼全平台总览。

| 方法和路径 | 口径与限制 |
| --- | --- |
| POST /auth/login · GET /auth/me · POST /auth/logout | 登录提交 email、password，返回 user、token 并设置 kee_token。me 返回当前用户。登出清理上游会话 Cookie |
| GET /admin/tenants?offset=0 | items、more，每页最多 50。返回组织及受管状态 |
| GET /admin/resource-plans | 部署内真实套餐，不硬编码默认值 |
| GET /admin/tenants/{orgId}/resources | plan、space、month、usage、daily、最近 50 条 events。只代表当前月快照及近期事件 |
| GET /kbs/{kbId}/documents?limit=1&offset=0 · GET /kbs/{kbId}/context | 仅用有权访问该库的账号做单库核验。不能假定平台管理员有权读取所有企业文档 |

## 3. 应用边界、认证与权限

### 3.1 登录流程

1. 浏览器只访问运营中心同源接口。Next.js 服务端转发登录到固定配置的 KEE 地址，禁止客户端指定上游地址或跟随跨域重定向。密码只在本次请求内使用，不落日志、数据库或缓存。
2. 登录成功后用上游凭证调用 /auth/me，要求 `is_admin === true`。可再叠加部署侧管理员 UUID 白名单。无权限返回 403，不创建会话。只支持 KEE 账号密码的首版遇到已关闭密码登录的部署，明确提示需另接已有 OIDC，不允许绕开登录。
3. 浏览器只收到独立的随机会话 ID Cookie，启用 HttpOnly、SameSite、生产 HTTPS Secure，独立命名和作用域。服务端仅在内存保存上游凭证并设置闲置 30 分钟、绝对 8 小时有效期，上游失效优先。退出时销毁本地会话并向 KEE 发送登出请求。禁止复制 KEE JWT 签名密钥、读取 password_hash 或使用平台共用 PAT。
4. 每个页面服务端入口、Route Handler、导出均调用同一个 requireOpsAdmin。每次受保护请求向 /auth/me 复核管理员身份，同一请求内去重。上游 401/403 立即清会话，超时、429、不可用时拒绝返回数据并提示重试。禁止仅靠浏览器菜单隐藏或路由中间件。
5. 登录限速，校验 Origin 与 CSRF，限制请求体。业务响应使用 private、no-store，禁止静态生成管理员数据。日志仅记时间、操作者 UUID、操作、筛选范围、行数、状态、耗时、requestId，租户详情和导出必须留痕。禁止记录令牌、密码、全文、问题或文档片段。
6. /auth/me 本身可能进入 API 计量。总览保留与原后台一致的原始口径；活跃租户另用业务事件定义。不要将分析大屏刷新解释成用户增长。运营中心不得自动请求检索或模型接口。

### 3.2 数据库权限

- 在现有 KEE 数据库新增独立 `kee_ops` schema。SQL 脚本存放于 `ops/sql/`，由 DBA 或独立发布账号一次性执行。应用启动只检测，不执行 DDL。所有业务对象按实际 schema 全限定，默认 public。
- 运行账号 `kee_ops_reader` 仅具 CONNECT、指定 schema USAGE 和逐个授权视图的 SELECT。禁止写权限、超级用户、继承业务角色、BYPASSRLS 和直接 SELECT 业务表。检查 PUBLIC 继承的权限，尤其是可泄露敏感数据的函数。遇到已有不安全授权先报告，不擅改共享库全局授权。
- 视图所有者为独立受限角色。涉及 resource_space 的快照由受控刷新账号计算，运行账号不直接执行需业务表权限的函数。验证运行账号查询 users、llm_settings、documents、chunks 和密钥相关表均失败。禁止正文、明文问题、原始向量、API Key、外部身份标识和文件名进入运营视图或导出。
- 使用 pg 参数绑定；排序、分组、粒度、导出字段用固定白名单。连接池每实例初始上限 5，连接超时 3 秒，普通查询超时 5 秒，导出 30 秒。只读事务，finally 释放连接。迁移缺失返回明确错误，不降级到高权限连接。

## 4. 页面需求和验收行为

统一左栏、顶部筛选条、内容区。默认最近 30 个上海自然日（含今天），支持今日、昨日、7/30/90 日及自定义，单次最多 366 日。当前未结束自然日标「今日未完」。趋势支持日、周一开周、月；缺失日期用日历补齐，数据源不可用单独处理。所有筛选写入 URL，返回上页恢复筛选和分页，换筛选重置页码。切换租户时先清旧数据。

| 编号 / 路径 | 必交功能 |
| --- | --- |
| OP-01 /login | 独立品牌登录、无权限、会话过期、退出与重新认证 |
| OP-02 /overview | 当前租户、区间新增、业务活跃、本月检索、原文 Tokens、计费存储六张卡；下方展示近 30 日检索和模型用量趋势、应用分布、额度风险 Top 10。点卡片打开带相同筛选的明细 |
| OP-03 /tenants | 名称或 UUID 搜索，按应用、状态、当前套餐、风险筛选。展示名称、短 ID、来源、套餐、库数、存储、本月检索、最后业务活动。长 ID 可复制，默认每页 25 条 |
| OP-04 /tenants/[orgId] | 基本信息、工作区和成员数、已分配/覆盖/生效套餐、到期时间、资源进度、区间趋势、知识库清单、最近计量事件。进入单库只显示汇总元数据。拒绝路径 orgId 与 kbId 不匹配的请求 |
| OP-05 /assets | 按租户、库、库类型展示就绪文档、未就绪、未计量、原文 Tokens、活跃 Chunks、原始/增强向量条数与维度分布。显示与文库统计差异的原因 |
| OP-06 /usage | API、检索、模型三个页签。API 显示请求量、错误率、P50/P95、路由排名；检索显示准入次数与按库排名；模型按 label 显示已记录次数、输入/输出、缺失用量和覆盖率。禁止汇成一个总调用数 |
| OP-07 /resources | 套餐分布及限额、计费空间、回收站、本月检索、当前有效租约、额度预警、未来 7/30 天到期清单。只读，编辑仍回 KEE 原后台 |
| OP-08 /context | L0/L1/L2 库分布、按库加工覆盖、排队、运行、失败与待补算。支持定位失败所在库，不展示正文、重试按钮或模型生成文本 |
| OP-09 全局导出 | 复用服务端筛选与权限，支持租户、资产、用量和风险清单 CSV。导出全部匹配行，非当前页。UTF-8 BOM、规范转义，防公式注入，超过 5 万行明确拒绝并提示缩小范围。文件名包含报表名和日期 |
| OP-10 /system | 数据库连通、迁移版本、各快照更新时间、上次刷新耗时、未统计文档和未知用量告警。隐藏连接字符串、主机细节与错误堆栈 |

**概览布局**：首屏突出经营规模与风险，第二屏看变化与原因。每个数值的提示包含定义、时间范围、来源和更新时间。当前快照和区间流量分区摆放；修改历史日期时不改变「当前资产」「本月配额」卡，给出固定口径标签。无历史快照不显示资产环比。环比只比较等长已结束区间，上期为零显示「无可比基数」。

**视觉**：沿用 KEE 的灰白、石墨灰、细线、留白、数字等宽、少量红色告警。支持深浅色和跟随系统。1440px 六卡一行，1024px 分两行，窄屏表格局部滚动。图表注明单位、图例和空值，支持键盘、深色对比和表格替代。避免渐变大屏、多色仪表盘。加载显示骨架，空结果显示清除筛选，错误显示重试与 requestId。不可用显示「—」，真实零值保留 0。

## 5. 指标字典（前后端与测试共用）

### 5.1 租户与应用

- 租户总数为全部仍存在的 organizations 行数，含停用、无工作区、无调用的组织。区间新增按 organizations.created_at。硬删除组织无法从当前表恢复历史，明确标注局限。
- 受管租户按 managed_tenants.application 分组，未匹配标「未绑定应用」。不根据名称猜测来源。应用维度表示租户归属，不能解释为每次请求实际来自该应用。
- 状态优先级：organizations.disabled → 平台停用；否则 managed_tenants.suspended → 应用暂停；否则正常。详情保留两个开关的原始状态。筛选与导出一致。
- 业务活跃定义为区间内至少一次准入检索或已记录模型调用的去重 org_id。包含后台模型作业，标注「资源活跃」。活跃率分母为截止区间结束前已创建且当前仍存在的组织数，分子使用同一组织集合；空分母为 null。DAU、WAU、MAU 按各自窗口去重，不能累加日活。最后业务活动取 search/model 事件最大 occurred_at。
- 成员为 users.org_id 对应、deactivated_at 为空的去重账号，排除 managed_tenants.service_id；服务账号单列。不要把同一个人的多个 workspace membership 相加，也不要把账号数称作真实人数。

### 5.2 资产与增强

| 指标 | 确切口径 |
| --- | --- |
| 文库统计 | 文档 deleted_at 和 purged_at 均为空，status='ready'。按库汇总 token_count 与 chunk_count，未就绪另列。文库文档数与套餐占用文档数须分开 |
| 原文 Tokens | 0134 的 cl100k_base 解析正文计数；未测值单独计数。部分缺失显示已知下限「≥」，全部未测显示未知；零文档库显示 0。不能求和切片文本或把模型用量加入 |
| 活跃切片与对账 | 文库卡用 SUM(documents.chunk_count)，实际条数用同范围且 chunks.superseded_at IS NULL 的行数。两者不等显示差异、快照时间与库 ID，不自动修复 |
| 向量 | 同一活跃切片范围，embedding、context_embedding 分别非空计数。至少一种向量的切片按 OR 去重，维度按 vector_dims 分组。可选输出 float32 载荷估算 Σ维度×4 字节，明确不含索引、行头、冗余和备份 |
| 加工覆盖 | 与 context_routes.rs 一致，排除 memory:log，库配置级别大于 0，分母为可加工就绪文档数，分子为 context_state='ready' 且文档级别与库目标相同。平台汇总先加分子分母，再做除法 |
| 加工状态 | 分开列 queued、running、failed 和未达目标的其余文档；L0 显示「未启用」。context_model 是最近成功写入的模型标签。只展示当前状态，缺少历次作业流水时不画历史成功率 |
| 评测 | 现有评测记录保留在浏览器页面，不能从数据库得到全平台 Recall@5、MRR@5。P0 不展示虚构数据 |

### 5.3 计量与时间

- 统一 Asia/Shanghai。入参 from、to 为含首尾的 YYYY-MM-DD；事件查询转为上海时区 [from 00:00, to+1 日 00:00)，时间戳以 ISO 8601 返回。日汇总直接按 resource_daily.day 过滤。一天多条事件先按 org_id 和 day 合并；禁止把流水和日报再次相加。
- API：区间 calls、failed 来自 resource_daily。失败定义为 api 且 status≥400，错误率 SUM(failed)/SUM(calls)。P50、P95 仅用 resource_events 中 kind='api' 且 elapsed_ms 非空的原始样本，通过 percentile_cont 计算，不能平均各租户 P95。显示样本数。计时到服务返回响应，不代表流式完整生成时间。只覆盖已进入计量链的请求。
- 检索：resource_daily.searches。每次获准检索计一次，包括空命中、翻页、问答内部检索；增强评测正常完成两路对比计两次。search.label 为库 ID 文本，按同租户和库 ID 文本双条件关联，已删库归「历史库」。该类 status 固定记录准入，不能据此计算命中率、最终成功率或内部检索延迟。单列 POST 搜索路由的 API 延迟。
- 模型：model_calls、input_tokens、output_tokens、unknown_calls 按日求和。用量覆盖率 = (模型记录数 − 未知次数) / 模型记录数。未知次数大于零标「用量不完整」。模型排行按 kind='model' 的 label，限定 usage_known 看已知 Token，未知次数仍保留。现有 label 不能可靠区分 Embedding、LLM、重排、BYOK、供应商及具体业务环节，未配置映射时标「未分类」。模型事件 status 不能推算模型成功率。
- 套餐归属：租户筛选默认按当前 active_resources.code，标「当前套餐」。查询历史使用时套餐只能按 resource_events.plan、revision，日表没有历史套餐字段。两种筛选不混用。
- 所有日表趋势在计量启用前和明确存在采集故障的区间标「无数据」。正常覆盖期内缺行可补零。未知覆盖起点由部署配置提供，未提供时在最早可观察事件前保留空值。

### 5.4 套餐、容量与风险

直接使用 active_resources.code 生效套餐，详情另列 tenant_resources.plan、override_plan、manual、expires_at。覆盖套餐优先，到期且未覆盖降为 basic；套餐名称、额度、revision 以数据库为准。区分「分配将到期」与「到期实际降级」。

- 计费空间和配额文档数对齐 resource_space(org_id, history)。未清除的回收站占额度；启用历史版本按该函数取当前大小与版本合计的较大值。trash_bytes 为当前回收站文件字节，已包含在占用中。展示 GiB/MiB，计算统一 bytes。不要把计费空间当物理磁盘占用。
- 知识库数、文档数、存储、本月检索分别对应 bases、documents、storage_bytes、searches。月检索以本月上海自然月为准。file_bytes 是单文件限制，concurrency 仅用 until_at>now() 的租约数作当前参考，不推算历史峰值。
- 额度 null 显示不限，额度 0 显示未开放，有存量时注明「已有占用」。有限正额度按真实比值比较，低于 80% 正常、80% 至不足 90% 提醒、90% 至不足 100% 高风险、100% 及以上已达限；保留超过 100% 的数字，仅进度条封顶。
- 风险清单按租户与资源逐项列示；风险租户卡按 org_id 去重。临近到期按未来 7/30 天分别计，已到期另列。首版不发送邮件、短信或自动停用。

## 6. 数据层实施清单

| 新增只读对象 | 一行代表 | 关键输出及更新 |
| --- | --- | --- |
| kee_ops.v_tenants | 一个 org | 内部 UUID、名称、创建日期、应用、两种状态、非服务账号数、当前套餐与到期，实时 |
| kee_ops.v_daily | org × 上海日期 | 0133 日报的七个用量字段，实时 |
| kee_ops.v_events | 一个计量事件 | id、org_id、时间、kind、脱敏 label、状态、延时、用量、已知标记、套餐版本。API 只允许路由模板，模型标签做长度和敏感值过滤 |
| kee_ops.v_kb_assets | 一个知识库 | org、workspace、kb、类型、目标级别、各类文档数、Token、切片、当前加工状态。保留零文档库 |
| kee_ops.mv_vectors | 库 × 向量类型 × 维度 | 两类向量数、载荷估算；另用每库去重切片汇总，禁止按维度重复加文档 |
| kee_ops.mv_space | 一个 org | 计费字节、回收站、文档、库数、快照 history 标志 |
| kee_ops.v_limits | 一个 org | 当前生效权益、月用量、有效租约、配额状态 |
| kee_ops.v_refresh | 一个快照对象 | 最近成功时间、耗时、状态、是否过期。失败保留上次成功时间 |

- 轻查询用普通视图。跨库全量向量扫描与空间历史聚合由独立刷新脚本执行，默认每 15 分钟，幂等、防重入，首次填充后建立唯一索引再并发刷新。超过 30 分钟显示过期；刷新失败保留最近成功快照并通知系统页。不同快照不同时标注各自时间。history 改变时不得沿用旧口径计算风险。
- 先用 EXPLAIN (ANALYZE, BUFFERS) 在脱敏测试库查计划。现有 resource_events_org 优先服务单租户，平台跨租户时段查询需单独测。若需业务表索引，提交独立建议与回滚计划，首版不自行改业务表。不得在前端拉全量数据、逐租户发请求或在页面请求中刷新物化视图。

### 6.1 口径核验 SQL

下列 SQL 供 DBA 在临时数据库对账。运营运行账号只查上面授权的对象。示例日期可替换；应用端必须参数化。

```sql
-- A. 区间用量先聚合，保留无调用租户
WITH u AS (
  SELECT org_id, sum(calls) AS calls, sum(failed) AS failed,
         sum(searches) AS searches, sum(model_calls) AS models
  FROM resource_daily
  WHERE day >= DATE '2026-12-01' AND day < DATE '2027-01-01'
  GROUP BY org_id
)
SELECT o.id, o.name, t.application, a.code,
       coalesce(u.calls,0) AS calls, coalesce(u.searches,0) AS searches,
       u.failed::numeric / nullif(u.calls,0) AS error_rate,
       coalesce(u.searches,0) + coalesce(u.models,0) > 0 AS active
FROM organizations o LEFT JOIN managed_tenants t ON t.org_id=o.id
LEFT JOIN active_resources a ON a.org_id=o.id LEFT JOIN u ON u.org_id=o.id;
```

```sql
-- B. 文库统计，禁止直接再 JOIN chunks
SELECT w.org_id,k.id AS kb_id,count(d.id) AS ready_docs,
       coalesce(sum(d.token_count),0) AS measured_tokens,
       count(d.id) FILTER (WHERE d.token_count IS NULL) AS unmeasured,
       coalesce(sum(d.chunk_count),0) AS chunks
FROM knowledge_bases k JOIN workspaces w ON w.id=k.workspace_id
LEFT JOIN documents d ON d.kb_id=k.id AND d.status='ready'
  AND d.deleted_at IS NULL AND d.purged_at IS NULL
GROUP BY w.org_id,k.id;
```

```sql
-- C. 单租户资产快照与实际生效计划
SELECT a.org_id,a.code,a.history,s.*
FROM active_resources a
CROSS JOIN LATERAL resource_space(a.org_id,a.history) s;
```

```sql
-- D. 按租户算 API 延迟，不把模型或检索准入事件混入
SELECT org_id,count(*) AS samples,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_ms) AS p50,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY elapsed_ms) AS p95
FROM resource_events
WHERE kind='api' AND elapsed_ms IS NOT NULL
  AND occurred_at >= TIMESTAMPTZ '2026-12-01 00:00:00+08'
  AND occurred_at <  TIMESTAMPTZ '2027-01-01 00:00:00+08'
GROUP BY org_id;
```

## 7. Next.js 目录与接口约定

| 路径 | 职责 |
| --- | --- |
| ops/src/app/(console)/ | 共享布局、总览、租户、资产、用量、套餐、增强、系统页 |
| ops/src/app/api/ops/v1/ | Route Handlers，身份、校验、审计、统一异常转换 |
| ops/src/server/ | auth、db、repositories、services、audit、export；模块标记 server-only，数据库查询禁止进入客户端 |
| ops/src/lib/ | Zod 契约、筛选、时区与格式化、公用类型、指标说明 |
| ops/src/components/ | 筛选器、统计卡、趋势图、风险标签、明细表、分页、状态与刷新提示 |
| ops/sql/ | 00_preflight、01_roles、02_views、03_snapshots、04_grants、verify、rollback，按序编号 |
| ops/scripts/ | 刷新、对账、只读权限验证、测试数据生成 |
| ops/tests/ | unit、integration、e2e、脱敏 fixtures、性能基准 |
| ops/README.md、.env.example | 安装、端口、权限、初始化、定时刷新、反向代理、升级及回滚 |

所有新接口共用 `/api/ops/v1` 前缀，严禁提供任意 SQL 或通用上游代理。页面与导出共用 service。服务端组件可以直接调用同一受保护 service，避免内部 HTTP 自请求。

| 方法 | 路径 | 返回或行为 |
| --- | --- | --- |
| POST / GET / POST | /session/login、/session/me、/session/logout | 仅返回必要身份字段与会话有效期 |
| GET | /overview | snapshots、period、series、applications、risks |
| GET | /tenants、/tenants/{orgId} | 租户分页或单租户概要。列表默认按创建时间倒序，以 UUID 为稳定次序 |
| GET | /assets、/tenants/{orgId}/kbs/{kbId} | 资产分页、向量分布和增强覆盖，无原文 |
| GET | /usage、/events | channel=api/search/model，趋势/分布与事件明细；后者按 occurred_at、id 倒序游标分页 |
| GET | /resources、/context、/system | 当期风险与套餐分布、加工状态和数据质量 |
| POST | /exports | body 提交 report、filters、columns。服务端复核字段权限与数量后流式输出 CSV |

**统一筛选**：from、to、granularity、orgId、application、status、plan、risk、kbId、channel、q、sort、order、page、pageSize。每个端点只接受声明支持的参数；UUID 格式、日期顺序、枚举和最大区间全部校验，page 从 1 开始，pageSize 仅 25/50/100。搜索限制长度并转义 LIKE 通配符。支持用户手动刷新，默认不做高频轮询。

**响应样例**（模拟数据）。字节、Token、调用次数等可能超过 JS 安全整数的计数用十进制字符串传输；比例为 0 到 1 的数值，超额使用率允许大于 1。未知值用 null。仅在绘图时转换和缩放，表格与 CSV 保留原精度。

```json
{
  "data": {
    "items": [{
      "orgId": "00000000-0000-4000-8000-000000000001",
      "name": "示例租户 A",
      "application": "bid",
      "effectivePlan": "pro",
      "apiCalls": "10",
      "apiErrorRate": 0.2,
      "searches": "3",
      "sourceTokens": "1200",
      "unmeasuredDocuments": "1"
    }]
  },
  "meta": {
    "requestId": "demo-01",
    "from": "2026-12-01",
    "to": "2026-12-25",
    "timezone": "Asia/Shanghai",
    "asOf": "2026-12-26T09:00:00+08:00",
    "page": 1,
    "pageSize": 25,
    "total": "1",
    "warnings": ["PARTIAL_SOURCE_TOKENS"]
  }
}
```

错误统一使用 error.code、error.message、requestId。400 参数错误，401 失效，403 非平台管理员，404 租户或归属不匹配，413 导出过大，429 限流，503 依赖不可用，504 查询超时。页面按模块降级，禁止返回 ORM 错误、SQL、密钥或堆栈。

## 8. 成本与商业分析路线

| 级别 | 可交付范围 | 上线前提 |
| --- | --- | --- |
| P0 | 套餐分布、使用量、到期与额度风险、模型用量覆盖率 | 现有 0132–0135 数据 |
| P1 | 估算模型成本、单位加工成本、存储 GB·日、单租户成本趋势 | 补充供应商、模型类型、平台承担方、业务场景、价格版本、币种、生效区间和每日资产快照。财务字段另设权限 |
| P2 | 实收、退款、续费率、MRR、贡献毛利及应用内部结算 | 对接订单、支付、退款、订阅变更和分摊规则，确认招标神器与 KEE 收费主体、组织映射和幂等键 |

P1 按事件时间匹配唯一价格版本，分别计算输入与输出费用。示例公式为（输入 Token × 输入每百万单价 + 输出 Token × 输出每百万单价）/ 1,000,000。金额用定点小数；未知用量、缺价格、币种冲突单列，公布可估算覆盖率。BYOK 推理费归客户承担，平台存储与检索成本仍独立核算。不能根据本月存储终值倒推历史 GB·日。

P2 禁止以套餐目录价乘租户数推算实际收入。外部应用用户只收一次，内部结算和外部收入分账；需有交易、退款冲正和收入确认规则后再做毛利。P0 不显示伪造金额、零收入、模拟利润或失效的支付按钮。

## 9. 验收数据与测试矩阵

在隔离的临时 PostgreSQL + pgvector 实例执行 KEE 迁移至 0135，再应用 ops SQL。禁止写真实库。固定上海时间 2026-12-26 09:00，查询 12 月 1–25 日。生成测试数据时只写事件，日报由触发器生成，禁止再手工插入相同日报。

| ID | 用例 | 通过标准 |
| --- | --- | --- |
| T01 | 两个同名组织 A、B，只有 A 受管，B 无调用；A 有两个工作区、三个库 | 两行租户，B 保留零值。A 的三个库都计入。B 的 kbId 搭配 A 的 orgId 返回 404 |
| T02 | A 有 10 次 API，2 次 500；3 次 search；2 条 model，一条 100 输入、20 输出，另一条 unknown | 10 次 API、20% 错误率、3 次检索、2 条模型记录、已知 120 Token、覆盖率 50%。不显示成 15 次 API。资源活跃 1/2 |
| T03 | 独立边界用例：事件发生于 UTC 11 月 30 日 15:59:59、16:00:00，12 月 25 日 15:59:59、16:00:00 | 仅第 2、3 条进入查询。日趋势合计与区间一致；上一月检索不计入当前配额 |
| T04 | A 的就绪文档为 1200 Tokens/4 块和未测/2 块，另有失败、回收站、已清除各一份 | 文库显示 ≥1200、6 块、未测 1。增加任意切片不改变 T02。回收站仍计配额，清除后释放。空库显示 0 |
| T05 | 6 块均有 1024 维原始向量，其中 2 块另有 1024 维增强向量 | 原始 6，增强 2，向量覆盖 6，估算 32768 字节。历史切片不计 |
| T06 | 过期 pro、过期但 override_plan=full、legacy 不限、basic 零额度。分别设置 79.9%、80%、90%、100%、120% | 对应 basic、full、不限、未开放。各阈值正确，降级超额不隐藏。一个租户多项超限只算一家风险企业 |
| T07 | L2 库有 4 份可加工文档，其中 1 完成、1 排队、1 失败、1 仍为 L1 完成；另有记忆日志 | 覆盖率 25%，待补算 1，记忆日志排除。切至 L0 显示未启用 |
| T08 | 未登录、普通用户、知识库 owner、服务账号、失效会话、管理员权限撤销、直接访问 API/导出 | 只有有效部署管理员可访问；拒绝响应无统计正文；页面缓存、导出和浏览器后退不泄漏数据 |
| T09 | 数据库只读账号尝试读取正文、凭据、修改套餐及执行 DDL；输入异常排序、注入字符串、公式型租户名 | 非授权数据库操作均失败；接口拒绝非法参数，CSV 打开时不执行公式 |
| T10 | 过滤、排序、分页、返回、刷新、导出及跨月份切换 | 列表与导出集合严格相同，超过一页无漏行重复；详情与原后台同时间点一致 |
| T11 | 刷新中断、数据库超时、缺迁移、认证服务不可用 | 上次成功时间与过期标志可见；权限依赖失败不显示数据；无虚假零值；审计可查 |
| T12 | 另建 1000 租户、10 万文档、100 万切片、100 万事件的性能样本 | 记录机器配置和冷/热结果；预热后 10 并发、至少 100 次，目标总览 P95 ≤2 秒、列表 ≤1 秒。失败附慢查询及改进方案，不以模拟图表代替压测 |

上线对账抽取至少 3 个不同套餐组织，不足则全查。将当月用量与 resource_snapshot、当前限额与 active_resources、知识资产与文库、增强覆盖与 context 接口比对。固定快照对账整数差异必须为 0。对账期间管理员 API 自身产生的事件单独说明，按同一截止时间核验。

## 10. 交付顺序、运行与回滚

| 迭代 | Cursor 任务 | 验收门槛 |
| --- | --- | --- |
| M1 | 基线核查、ops 独立工程、管理员登录、权限校验、视图与只读角色 | 能启动、拒绝越权、运行账号无法直接读业务表 |
| M2 | 总览、租户列表与详情、全局筛选、按日趋势 | T01–T03、T08；至少一套真实数据库联调 |
| M3 | 知识资产、使用分析、配额、增强状态与定时刷新 | T04–T07，与原后台同口径 |
| M4 | 导出、审计、系统状态、深浅色、性能与交付文档 | T09–T12，完整构建与端到端测试 |

环境示例仅占位，禁止提交实际密钥。KEE_OPS_DATABASE_URL 为只读账号。刷新账号由独立定时进程注入，不得进入 Web 进程。

```dotenv
PORT=8317
KEE_API_BASE_URL=http://127.0.0.1:1516/api/v1
KEE_OPS_ORIGIN=http://127.0.0.1:8317
KEE_OPS_DATABASE_URL=postgresql://kee_ops_reader:CHANGE_ME@127.0.0.1:5432/kee
KEE_OPS_ADMIN_IDS=
KEE_OPS_TIMEZONE=Asia/Shanghai
KEE_OPS_POOL_MAX=5
KEE_OPS_SESSION_IDLE_MINUTES=30
KEE_OPS_EXPORT_LIMIT=50000
```

交付时在 ops/package.json 提供以下命令。以下是目标契约，当前仓库尚未实现。

```bash
cd KEE/ops
pnpm install --frozen-lockfile
pnpm db:verify
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm test:e2e
pnpm build
pnpm dev
# 生产使用 pnpm start，独立调度器使用 pnpm stats:refresh
```

- README 写明本地 macOS 无 Docker 启动方式、PostgreSQL/pgvector 前提、角色和 SQL 应用顺序、首次刷新、失败重试、独立域名与 HTTPS、生产启动和反向代理。提供平台管理员首次登录步骤和本地验收截图。
- CI 使用隔离数据库，数据库不可用时集成测试必须失败而不能静默通过。提交测试结果、实际执行命令、对账报告、性能数据、已知限制。禁止修改原测试以掩盖失败。
- 回滚先停调度与 ops 服务并撤销访问。保留原 KEE 运行；必要时执行有依赖检查的 ops 回滚脚本，仅删除本模块明确创建的对象，不使用全库 CASCADE，不回滚 0132–0135。
- 完成定义：P0 所有页面使用真实数据，租户与权限验收通过，读写边界可证明，汇总可复算，原 KEE 登录、文库、图谱和检索不受影响。提交前核对 diff，不携带本地凭据、构建产物或业务数据。
