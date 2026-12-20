# Cloudflare Workers + D1 免费版

这是把原 Spring Boot + PostgreSQL 系统重写后的 **0 元长期运行版**：

- 运行时：Cloudflare Workers（免费计划）
- 数据库：Cloudflare D1（SQLite，免费 5 GB）
- 前端：Workers static assets
- 违约扫描：管理员页面“运行违约扫描”按钮（Workers Free 的 Cron 触发器额度为 0）
- 网址：`https://library-seat.<你的子域>.workers.dev`（国内网络可能被 DNS 污染）
- 不需要服务器、域名、信用卡

## 已实现

- 学生/管理员登录
- 学生自助注册、自动登录
- 空闲座位查询、任意起止时间、区间重叠判断
- 预约不能选择已经开始的时间段；待签到预约在开始后 15 分钟内仍可取消
- 已签到（IN_USE）可点“结束使用”释放座位
- 管理员座位增删/启停、替学生订座
- 我的预约、信用分、违约记录
- 超时未签到违约、扣 5 分；打开“我的预约”时自动处理该学生的超时预约，管理员也可手动扫描
- 登录后修改自己的密码；管理员按学号重置学生密码，并使旧会话全部失效
- 绑定邮箱后可通过邮箱找回密码（QQ SMTP，15 分钟一次性 token）
- CSRF 双提交 Cookie、PBKDF2 密码哈希、会话 Cookie

## 本地开发

需要 Node.js 20+ 和 pnpm。

```bash
cd cloudflare
pnpm install
pnpm db:local
pnpm dev
```

打开 <http://127.0.0.1:8787>。

本地不会自动触发 Cron；手动触发：

```bash
curl "http://127.0.0.1:8787/cdn-cgi/local/scheduled"
```

## 部署到 Cloudflare

### 1. 注册

<https://dash.cloudflare.com/sign-up> 用邮箱注册，免费，不需要信用卡。

### 2. 登录 Wrangler

```bash
cd cloudflare
pnpm exec wrangler login
```

浏览器会打开 Cloudflare 授权页，点 Allow。

### 3. 创建 D1 数据库

```bash
pnpm exec wrangler d1 create library-seat
```

把输出的 `database_id` 复制到 `wrangler.toml`：

```toml
[[d1_databases]]
binding = "DB"
database_name = "library-seat"
database_id = "这里替换成真实ID"
```

### 4. 建表并写入种子数据

```bash
pnpm exec wrangler d1 execute library-seat --remote --file=./schema.sql
pnpm exec wrangler d1 execute library-seat --remote --file=./seed.sql
```

### 5. 部署

```bash
pnpm exec wrangler deploy
```

输出会给出：

```text
https://library-seat.<你的子域>.workers.dev
```

打开即可。首次访问如果报 D1 错误，检查 `database_id` 是否已替换、schema 是否在 remote 执行过。

## 账号

- 管理员登录入口是 `/admin.html`；学生端登录页选择“管理员”登录后会自动跳转过去。

- 管理员：`1` / 种子密码（部署交接时单独提供，不写进仓库）
- 学生：`2023001 / 123456`、`2023002 / 123456`
- 新学生可以注册
- 邮箱字段是可选的；旧账号登录后可在“绑定邮箱”补绑，管理员账号也可在后台绑定

### 修改/重置密码

- 学生和管理员登录后：页面中的“修改登录密码/修改管理员密码”，需要输入当前密码
- 管理员后台：输入学生学号和临时新密码，可以重置学生密码；该学生所有旧会话立即失效
- 修改自己的密码后，当前会话会轮换，其他设备上的旧会话失效
- 忘记密码页输入已绑定邮箱，系统发送 15 分钟有效的一次性重置链接；链接使用一次后立即失效
- 学生忘记密码也可以由管理员后台直接重置；没有配置 QQ SMTP 时，邮箱找回不可用，但管理员重置仍可用

管理员自己忘记密码时，用本机脚本恢复：

```bash
cd cloudflare
node scripts/hash-password.mjs '新的强密码'
# 把输出的 pbkdf2$... 填到下面 SQL：
pnpm exec wrangler d1 execute library-seat --remote --command \
  "UPDATE admin SET password_hash='pbkdf2$...' WHERE admin_id=1; DELETE FROM session WHERE user_type='admin' AND user_id='1'"
```

学生忘记密码且没有管理员账号时，也可以用同样方式直接更新 `student` 表并删除该 `student_id` 的 session。

### QQ 邮箱 SMTP 找回密码

项目使用 Netlify Function `functions/send-email.mjs` 通过 QQ 邮箱 SMTP 发信：

1. QQ 邮箱网页版 → 设置 → 账号 → 开启 POP3/SMTP 服务，生成一个 **SMTP 授权码**（不是 QQ 登录密码）
2. 在 Netlify 项目 `library-seat-h0521` 的 Environment variables 中设置：

   | 变量 | 值 |
   |---|---|
   | `QQ_SMTP_USER` | 发件 QQ 邮箱，例如 `123456@qq.com` |
   | `QQ_SMTP_PASS` | QQ 邮箱 SMTP 授权码 |
   | `EMAIL_SHARED_SECRET` | 与 Worker 的 `EMAIL_SHARED_SECRET` 相同的一串随机值 |

   `QQ_SMTP_PASS` 建议在 Netlify 里标记为 secret，不要写进代码或提交到 GitHub。
3. Worker 已经配置：
   - `APP_PUBLIC_URL = https://library-seat-h0521.netlify.app`
   - `EMAIL_FUNCTION_URL = https://library-seat-h0521.netlify.app/.netlify/functions/send-email`
   - 密钥：`wrangler secret put EMAIL_SHARED_SECRET`
4. 重新部署 Netlify 站点，让函数读到环境变量。

没有配置 `QQ_SMTP_PASS` 时，发送重置邮件会失败（HTTP 502），但登录、注册、管理员重置密码不受影响。QQ SMTP 默认使用 `smtp.qq.com:465` SSL；测试时可以临时设置 `QQ_SMTP_HOST`、`QQ_SMTP_PORT`、`QQ_SMTP_SECURE=false` 指向本地模拟 SMTP。

### 升级已有 D1 数据库

已有数据库需要执行一次邮箱字段迁移：

```bash
pnpm exec wrangler d1 execute library-seat --remote \
  --file=./migrations/002_email_password_reset.sql
```

新数据库直接使用更新后的 `schema.sql`，不需要再执行这次迁移。

## 免费额度

- Workers Free：100,000 请求/天；**10 ms CPU/请求**（[官方限制](https://developers.cloudflare.com/workers/platform/limits/)）
- D1 Free：5 GB 存储、500 万行读/天、10 万行写/天（[D1 定价](https://developers.cloudflare.com/d1/platform/pricing/)）
- Cron：Workers Free 当前 Cron 触发器额度为 0，所以默认不配置 Cron；
  管理员页面用“运行违约扫描”手动触发

为了适配 10 ms CPU，密码哈希用 **PBKDF2-SHA256 10,000 次**，比常见的 100,000 次弱；这是免费额度下的取舍。项目是课程/演示级，不建议直接存敏感个人信息。

## workers.dev 被 DNS 污染时：Netlify 代理

部分网络会把 `*.workers.dev` 解析到错误 IP（表现为打不开/超时）。`cloudflare/netlify-site`
已经准备好一个 Netlify 站点 + Functions 代理：

1. 注册 <https://app.netlify.com>（可用 GitHub，免费，无需信用卡）
2. `Add new site → Import an existing project → GitHub`
3. 选仓库 `H-0521/library-seat`
4. Base directory 填 `cloudflare/netlify-site`
5. Build command 留空，Publish directory 填 `.`，Functions directory 填 `functions`
6. Deploy

Netlify 的 `/api/*` 会由 `functions/proxy.mjs` 转发到
`https://library-seat.libraryseat-h0521.workers.dev`，浏览器只访问 `*.netlify.app`；
当前线上入口是 `https://library-seat-h0521.netlify.app`。
如果 Worker 地址变了，改 `functions/proxy.mjs` 顶部的 `WORKER_ORIGIN` 后重新部署。

## 关闭注册

编辑 `wrangler.toml`：

```toml
[vars]
APP_REGISTRATION_ENABLED = "false"
```

然后重新 `pnpm exec wrangler deploy`。

## 数据迁移

原 Java 版数据在 PostgreSQL，不会自动进 D1。当前种子只保留管理员和两个学生；如果要迁移旧预约/违约，需要导出 CSV/SQL 再按 D1 表结构导入。
