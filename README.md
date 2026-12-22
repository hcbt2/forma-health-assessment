# Forma 健康测评系统

中文移动端健康测评应用，支持匿名会话、分步续填、服务端健康评估、模拟订阅及单独授权的 AI 解读。请使用虚构数据体验，演示会话有效期为 7 天。

---

## 一、快速体验与评审复现入口

- **线上演示地址**：[https://oheb.top](https://oheb.top)
- **持续集成**：[![工程检查](https://github.com/hcbt2/forma-health-assessment/actions/workflows/ci.yml/badge.svg)](https://github.com/hcbt2/forma-health-assessment/actions/workflows/ci.yml) · [首轮验收记录](https://github.com/hcbt2/forma-health-assessment/actions/runs/51011891638)
- **已付费只读样本** `Hk7ASbWZOPqeEBcQFef1kG5z5G3c7rtHDuiHPAkAzvQ`，有效期至 **2026-12-29 16:38:41 北京时间**。仅限合成数据的读取，写请求返回 `403 DEMO_READ_ONLY`。维护者可运行 `npm run db:seed` 生成新的 7 天样本，旧会话随即失效。

### 1. 浏览器完整路径体验
1. 打开首页 `/` → 点击「开始测评」创建匿名会话（`HttpOnly` Cookie，7 天有效）。
2. 在 `/quiz` 依次填写前 3 步 → 关闭页面或刷新重新进入 `/quiz`，验证进度从服务端精准恢复。
3. 填完 7 步必填项（及第 8 步可跳过偏好页）→ 在确认页提交 → 进入免费报告 `/report`（仅展示 BMI、目标差值与占位锁定区）。
4. 点击「解锁完整报告」打开权益弹窗 → 进入独立 `/checkout` 模拟收银台（展示 ¥19.90 演示价与 ¥0.00 实付声明）→ 可先点「取消并返回报告」验证绝不扣款/不调用 `/pay` → 再次进入点击「确认模拟支付」。
5. 解锁后自动返回完整报告，查看维持参考能量估算、目标预测日期与可交互周趋势图，刷新页面仍保持已解锁状态；如需体验 AI 摘要或详细解读，可自愿打开授权弹窗同意后生成。

### 2. 评审 `curl` 可重放验证命令（付费前后差异化返回 + 幂等 `/pay`）

> 在浏览器中提交一次虚构测评并停留在免费报告页。从开发者工具的 Cookie 面板复制该站点的 `sessionId` 填入 `SID`，仅在本机使用。只读样本可以直接运行第 4 条命令。

```bash
BASE="https://oheb.top"
SID="<你的已提交免费会话 sessionId>"
PAID_SID="Hk7ASbWZOPqeEBcQFef1kG5z5G3c7rtHDuiHPAkAzvQ"

# 1. 非会员免费态（严格白名单，仅含 access=free, summary, requiresPayment=true）
curl -i -b "sessionId=$SID" "$BASE/api/report"

# 2. 模拟支付激活（严格空对象 {} 且须携带精确 Origin 头；重复调用幂等返回 ACTIVE）
curl -i -b "sessionId=$SID" -H "Origin: $BASE" -H "Content-Type: application/json" -d '{}' "$BASE/pay"

# 3. 付费后完整态（包含 dailyKcal, targetDate, curve）
curl -i -b "sessionId=$SID" "$BASE/api/report"

# 4. 只读已付费演示样本对比验证
curl -i -b "sessionId=$PAID_SID" "$BASE/api/report"
```

预期四次响应依次包含 `free` → `ACTIVE` → `full` → `full`。

---

## 二、技术栈与本地启动指南

- **应用框架**：Next.js 15 App Router + React 19 + TypeScript (`strict`)
- **视觉与图表**：Tailwind CSS 3 + Framer Motion + Recharts + Lucide
- **数据层**：Prisma 6 + PostgreSQL（线上使用自建 PostgreSQL 16，迁移内建 7 表 SQL `CHECK` 约束与 RLS 浏览器角色隔离）
- **AI 与可观测性**：服务端 DeepSeek 适配器（测试/CI 零外发注入 `FakeProvider`）+ OpenTelemetry 脱敏白名单追踪
- **测试体系**：Vitest + fast-check（属性测试）+ Playwright（375px 手机 & 1440px 桌面双端）

### 本地启动步骤
1. **准备环境与数据库**（Node `>= 20`，推荐使用项目根目录 `docker-compose.yml` 或本机 PostgreSQL 建两个独立库 `forma_dev` 与 `forma_test`）：
   ```bash
   cp .env.example .env
   # 本地演示支付需设置 DEMO_PAY_ENABLED=true，APP_ORIGIN 与浏览器地址保持一致
   # 使用开发 Compose 时在 .env 设置 FORMA_DEV_DB_PASSWORD、FORMA_TEST_DB_PASSWORD
   # 按对应的用户名 forma、密码和端口 5432、5433 填写下方连接串
   # 编辑 .env 配置 DATABASE_URL、DIRECT_URL（指向 forma_dev）及 TEST_DATABASE_URL（指向 forma_test）
   docker compose up -d  # 使用已有本地数据库时跳过
   ```
2. **安装依赖并应用迁移**：
   ```bash
   npm ci
   npx prisma generate
   npx prisma migrate deploy
   ```
3. **生成只读付费演示样本 & 启动开发服务**：
   ```bash
   npm run db:seed    # 打印只读付费 PAID_SID 及 7 天到期时间
   npm run dev        # 访问 http://localhost:3000
   ```
4. **定期清理过期演示用户**（严格保留 `is_demo = true` 公开样本）：
   ```bash
   npm run db:cleanup
   ```

---

## 三、数据库 Schema 关系图（与最终 Prisma 迁移一致）

迁移文件位于 `prisma/migrations/`（含 `20261221000000_initial` 建表与 `CHECK` 约束，以及 `20261221000001_enable_rls_lockdown` 开启 7 表 RLS 并撤销 `anon`/`authenticated` 浏览器角色权限）：

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : owns
    USERS ||--|| ASSESSMENTS : fills
    ASSESSMENTS ||--o| ASSESSMENT_RESULTS : produces
    ASSESSMENT_RESULTS ||--o{ AI_INSIGHTS : enriches
    USERS ||--|| SUBSCRIPTIONS : holds

    USERS {
        uuid id PK
        boolean is_demo
        timestamptz created_at
    }
    SESSIONS {
        uuid id PK
        uuid user_id FK
        text token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }
    ASSESSMENTS {
        uuid id PK
        uuid user_id FK
        assessment_status status
        int version
        goal goal
        sex sex
        smallint age
        smallint height_cm
        numeric weight_kg
        numeric target_weight_kg
        smallint workouts_per_week
        jsonb preferences
        timestamptz updated_at
        timestamptz submitted_at
        timestamptz created_at
    }
    ASSESSMENT_RESULTS {
        uuid id PK
        uuid assessment_id FK
        numeric bmi
        int daily_kcal
        date target_date
        jsonb curve
        text algorithm_version
        date base_date
        timestamptz created_at
    }
    SUBSCRIPTIONS {
        uuid id PK
        uuid user_id FK
        subscription_status subscription_status
        timestamptz activated_at
        timestamptz created_at
    }
    AI_INSIGHTS {
        uuid id PK
        uuid result_id FK
        ai_insight_tier tier
        ai_insight_status status
        jsonb content
        text provider
        text model
        text prompt_version
        text notice_version
        timestamptz consented_at
        int attempt_count
        uuid attempt_id
        timestamptz lease_until
        text error_code
        timestamptz created_at
        timestamptz updated_at
    }
    AI_DAILY_USAGE {
        date day PK
        int calls
    }
```

---

## 四、HTTP API 契约总览

所有业务响应均携带 `X-Request-Id` 与 `Cache-Control: private, no-store`；所有写接口（含创建会话）强制要求 `Content-Type: application/json` 与精确匹配 `APP_ORIGIN` 的 `Origin` 头。错误体统一为 `{"error":{"code","message","requestId","field?"}}`。

| 方法与路径 | 请求体 | 成功响应 | 核心保护与错误码 |
|---|---|---|---|
| `POST /api/session` | `{}` | `201` 新建 / `200` 复用 `{status}` + `Set-Cookie` | 32 字节安全随机令牌哈希存储、`HttpOnly` + `SameSite=Lax`；只读样本写返 `403 DEMO_READ_ONLY` |
| `GET /api/assessment` | 无 | `200` `Progress`（由服务端有效答案推导 `nextStep`） | 无效/过期/撤销会话返 `401 SESSION_INVALID` |
| `PATCH /api/assessment` | `{step, value, version}` | `200` 更新后的 `Progress` | 严格输入校验 `400`/`422`、跳步 `409 STEP_OUT_OF_ORDER`、并发旧版本 `409 STALE_VERSION`、目标 30% 规则联动清空 |
| `POST /api/assessment/submit` | `{version}` | `200` `{status:"SUBMITTED", reportUrl:"/report"}` | 事务内 `SELECT ... FOR UPDATE` 行锁、未填完 `409 INCOMPLETE`、重复提交幂等 |
| `GET /api/report` | 无 | `200` 免费白名单或完整 `Report` | 未提交 `409 NOT_SUBMITTED`；免费响应按白名单构造，付费键名零泄露 |
| `POST /pay` | `{}` | `200` `{subscriptionStatus:"ACTIVE"}` | `DEMO_PAY_ENABLED=false` 返 `404`；事务条件更新 `FREE→ACTIVE` 幂等不改首次激活时间与原报告 |
| `GET /api/report/insights` | 无 | `200` `{insights, notice}` | 免费用户仅读 `brief` 且省略 `detailed` 键；只读样本允许 GET |
| `POST /api/report/insights` | `{tier, consent: true, noticeVersion}` | `200` 已完成 / `202` 生成中 | 未同意/越权 `403`、旧告知版本 `409`、单档 3 次/全站日额 `429`、服务关闭 `503`、模型异常 `502 AI_FAILED` |

---

## 五、自动化测试（一键运行与覆盖范围）

首次运行需安装 Chromium。以下命令在项目根目录执行，Linux 可在 install 后加 --with-deps。

```bash
PLAYWRIGHT_BROWSERS_PATH="$PWD/playwright/.cache/browsers" npx playwright install chromium
```

PowerShell 用户可执行以下命令。

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $PWD "playwright/.cache/browsers"
npx playwright install chromium
```

### 一键运行方式
```bash
npm test                 # 串行执行：测试库隔离校验 → 独立临时 Schema 迁移 → 单测 → 启动测试服务 → 集成测试 → 浏览器 E2E → 自动清理
npm run test:unit        # 纯函数算法、契约、server-only 守卫与 fast-check 属性测试
npm run test:integration # 真实 PostgreSQL 迁移、并发事务、权限隔离、AI 租约配额与 OpenTelemetry 脱敏追踪
npm run test:e2e         # Playwright 双端（375px 手机 & 1440px 桌面）全链路与异常恢复测试
```

> 安全护栏：启动前强制校验 `TEST_DATABASE_URL` 存在且与 `DATABASE_URL` 严格隔离；E2E 入口（含直跑 `npx playwright test`）通过 `global-setup.ts` 探测 `/api/health`，确认未启用真实大模型才放行。

### 为什么重点覆盖这些场景（T01–T24 全量覆盖）
- **算法与边界精度（T01、T02、T17）**：`BigInt` 定点 `ROUND_HALF_UP` 匹配固定样本（`2026-01-01` → `BMI 26.12`、`dailyKcal 2395`、`2026-07-30`、31 点）及 `fast-check` 属性不变式，挡住非法数值注入、溢出与越界输入。
- **并发与事务一致性（T03、T04、T05、T06、T09、T14）**：真实 PostgreSQL 验证乐观锁并发写、`SELECT ... FOR UPDATE` 双提交/保存竞争、事务异常回滚零孤立记录、`/pay` 并发幂等不改 `activatedAt`，以及 `pg_advisory_xact_lock` 串行化 AI 租约恢复防止覆盖刚落库的 `READY` 结果。
- **权限白名单与异常恢复（T07、T08、T10、T11、T21–T24）**：深比较断言免费 JSON/HTML/RSC 零泄露付费键名；覆盖权益弹窗、取消支付、双击防重、响应丢失核查、多标签页切换与会话轮换降级。
- **AI 隐私最小化与脱敏追踪（T12、T13、T15、T16、T18、T19、T20）**：`FakeProvider` 断言外发字段仅含脱敏白名单、高危/数字/外链输出整份丢弃不入库、OpenTelemetry 内存导出器扫描哨兵值确保零 PII 泄露且导出器异常不影响主流程。

### 暂未在自动化测试中覆盖的范围与原因
- **真实外部支付渠道扣款与 Webhook 验签**：按挑战定位仅提供模拟 `/pay` 闭环，不采集银行卡或不接入真实支付网关。
- **CI 中真实 DeepSeek 在线模型调用**：为保证 CI 确定性与零额外费用，自动化测试默认注入 `FakeProvider`；真实 DeepSeek 模型质量通过发布前 A/B/C 四项合成样本人工抽验核对。
- **跨设备找回与真实账号登录体系**：按设计边界采用同浏览器 7 天匿名 Cookie 会话。

---

## 六、AI 功能接入说明

### 1. 产品侧 AI 解读接入、限额、降级与脱敏追踪
- **授权与最小化外发**：默认不勾选同意；授权弹窗与外发请求共用同一投影函数（`src/server/ai/projection.ts`），仅发送 `goal`、`activityBand`、`changeBand`（仅会员详细版附带主动选择的 `setting`/`barrier`），绝不外发年龄、性别、身高、体重、精确指标或任何标识符。
- **限额与降级**：单档最多预留 3 次调用，全站按 UTC 日分桶限制每日调用量（`AI_DAILY_LIMIT`）；模型超时（15 秒无自动重试）、限流或输出校验失败时写入 `FAILED` 并展示明确标注的「通用说明」与通用记录习惯清单，不影响核心报告与支付。
- **脱敏 Trace 定位**：服务端 OpenTelemetry 默认以受限 JSON 日志输出（配置 `OTEL_EXPORTER_OTLP_ENDPOINT` 时启用 OTLP 导出），仅允许固定路由、`requestId`、`traceId`、`attemptId`、模型/模板版本、分支、耗时、错误分类与 token 用量，可通过响应头 `X-Request-Id` 反查完整子跨度（`auth.check` → `insight.claim` → `model.generate` → `output.validate` → `insight.persist`）。

## 七、自建服务器部署

生产环境使用 Docker Compose、PostgreSQL 16 和 Nginx。应用仅绑定 `127.0.0.1:3000`，数据库只在容器网络中可见。反向代理应转发原始 Origin，设置正确的 Host 和 X-Forwarded-Proto，并在公网启用 HTTPS。

在部署目录创建两个权限为 600 的本地文件，均不提交到 Git。

- `.env.db.local` 设置 `POSTGRES_USER`、`POSTGRES_PASSWORD`、`POSTGRES_DB`。首次启动后给应用创建独立的非超级用户并授予该数据库所有权。
- `.env.production.local` 参照 `.env.example`，数据库主机填 `db`，使用应用账号。设置 `APP_ORIGIN` 为正式 HTTPS 来源且不带末尾斜杠，打开 `DEMO_PAY_ENABLED`。AI 功能需要单独配置模型与密钥。测试库配置仅供本地与 CI 使用。

```bash
dc() { docker compose -f docker-compose.prod.yml "$@"; }
dc build web
dc up -d --wait db
# 首次部署须在此完成上述应用账号授权
dc run --rm --no-deps web ./node_modules/.bin/prisma migrate deploy
dc up -d --no-build web
dc exec -T web npm run db:seed
```

定时执行 `dc exec -T web npm run db:cleanup` 清理过期普通会话。通过 `dc logs web` 按请求编号定位结构化日志。公开演示仅使用模拟支付。
