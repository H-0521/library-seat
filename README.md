# library-seat

图书馆座位预约与信用管理系统（Spring Boot 3.3 + PostgreSQL 16 + Flyway）。

本工程已在本机完成 **编译、启动、打包和端到端接口验收**，不是只有源码的草稿。

## 一、本机现状

| 项目 | 值 |
|---|---|
| 工程目录 | `D:\library-seat` |
| 便携工具链 | `D:\library-seat-tools`（JDK 17 / Maven 3.9.9 / PostgreSQL 16.4） |
| 数据库 | `library_seat`，用户 `seat_app`，密码 `seat_app_2026` |
| 应用地址 | <http://localhost:8080> |
| 局域网地址 | <http://10.38.66.34:8080>（同一网段设备可直接打开） |
| 新用户 | 学生端支持自助注册，注册成功自动登录 |
| 已构建 jar | `target\library-seat-0.0.1-SNAPSHOT.jar`（约 28 MB） |

> 原始清单基于 Spring Boot 3.2.5。实际升级到 **3.3.5**：3.2.x 管理的 Flyway 9
> 不支持 PostgreSQL 16，也不管理 `flyway-database-postgresql` 模块；3.3.5 使用
> Flyway 10.10，原生支持 PG16。

## 二、启动（本机已验证）

### 1. 数据库

数据目录已经初始化好，日常只需启动：

```powershell
D:\library-seat-tools\pgsql\bin\pg_ctl.exe -D D:\library-seat-tools\pgdata -l D:\library-seat-tools\pg.log start
```

停止：

```powershell
D:\library-seat-tools\pgsql\bin\pg_ctl.exe -D D:\library-seat-tools\pgdata stop -m fast
```

首次在新机器建库：

```sql
CREATE DATABASE library_seat;
CREATE USER seat_app WITH PASSWORD 'seat_app_2026';
GRANT ALL PRIVILEGES ON DATABASE library_seat TO seat_app;
\c library_seat
GRANT ALL ON SCHEMA public TO seat_app;
```

### 2. 启动应用

```powershell
$env:JAVA_HOME = 'D:\library-seat-tools\jdk17'
$env:MAVEN_OPTS = '-Dmaven.repo.local=D:\library-seat-tools\m2 -Dfile.encoding=UTF-8'
$env:Path = "$env:JAVA_HOME\bin;D:\library-seat-tools\apache-maven-3.9.9\bin;$env:Path"

cd D:\library-seat
mvn spring-boot:run
```

看到 `Tomcat started on port 8080` 即成功。Flyway 自动建表，`DataInitializer`
自动把占位密码替换为 BCrypt。

**为什么要 `MAVEN_OPTS`**：本机 Windows 用户名是中文，默认仓库
`C:\Users\黄\.m2\repository` 是含中文的路径。`spring-boot:run` 派生 JVM 时会把
该路径的 classpath 传错，出现 `NoClassDefFoundError: SpringApplication`。
把仓库固定到纯 ASCII 的 `D:\library-seat-tools\m2` 后可稳定启动。

### 3. 打包运行（不依赖 Maven）

```powershell
$env:JAVA_HOME = 'D:\library-seat-tools\jdk17'
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
java -jar target\library-seat-0.0.1-SNAPSHOT.jar
```

### 4. 换到其他机器

装好 JDK 17、Maven 3.8+、PostgreSQL 16 并配好 `PATH` 后，按上面的 SQL 建库，
修改 `src/main/resources/application.yml` 里的数据库账号密码，然后直接：

```powershell
mvn spring-boot:run
```

如果那台机器的用户目录也是中文，仍建议把 Maven 本地仓库指到纯 ASCII 路径
（原因见上）。

## 三、登录账号

| 端 | 账号 | 密码 |
|---|---|---|
| 学生端 <http://localhost:8080/index.html> | `2023001` | `123456` |
| 学生端 | `2023002` | `123456` |
| 管理端 <http://localhost:8080/admin.html> | `1` | 已改为强密码（本次公网部署），不再是 `admin123` |

学生端登录页下方有“立即注册”，注册成功后自动登录。学号要求 4-20 位字母/数字/
下划线/短横线，密码 6-32 位；注册接口同样受 CSRF 保护。公网部署时可用
`APP_REGISTRATION_ENABLED=false` 关闭注册。

> 本次公网部署已把管理员密码改为强密码。如果忘记，用
> `$env:APP_SEED_ADMIN_PASSWORD='新密码'` 重新启动应用即可重置。

## 四、相对原始清单的关键修正

1. **登录必 403**：`/api/auth/login` 原来落入 `anyRequest().authenticated()`，
   未登录根本进不了登录接口。现将 `/api/auth/**` 放行，未登录时由控制器返回 JSON 401。
2. **Boot / Flyway / PG16 不兼容**：升级 Boot 到 3.3.5，保留
   `flyway-database-postgresql`。
3. **登录会话**：用 `SecurityContextRepository.saveContext` 写入 session，并调用
   `changeSessionId()` 防 session fixation。
4. **CSRF**：`/api/auth/csrf` 直接读取 `CsrfFilter` 放入 request 的延迟 token，
   不依赖 `CsrfToken` 参数解析器；首次读取时写入 `XSRF-TOKEN` Cookie。
5. **自身冲突优先**：先查学生时段冲突再查座位冲突。这样“同一座位 10:00–11:00
   且自己已有 09:00–11:00”返回 `SELF_TAKEN`，与验收步骤 3 一致；别人占用时才返回
   `SEAT_TAKEN`。
6. **签到时间窗**：只允许在开始前 15 分钟到结束时间之间签到，防止提前几天把
   预约改成 `IN_USE`。取消仍只允许 `PENDING` 且未开始。
7. **时区**：预约时间按本地墙上时间存储，Hikari 每条连接执行
   `SET TIME ZONE 'Asia/Shanghai'`；签到/取消/违约扫描统一用 `LOCALTIMESTAMP`，
   避免数据库服务器时区不同导致判断偏移。
8. **违约任务 SQL**：`? || ' minutes'` 改为 `make_interval(mins => ?)`，避免
   PostgreSQL 对整数与字符串拼接的类型推断问题。
9. **空信用分**：`/api/seats/mine` 改用 `LinkedHashMap`，避免 `Map.of` 不接受 null。
10. **区间校验**：查询和预订都校验 `end > start`，空日期/时间返回 400。
11. **学生注册**：新增 `POST /api/auth/register`，BCrypt 入库、学号唯一校验、
    注册即登录；受 CSRF 保护，可用 `APP_REGISTRATION_ENABLED=false` 关闭。
12. **公网访问**：`server.address=0.0.0.0` + `forward-headers-strategy=framework`，
    适配 Cloudflare Tunnel / Caddy / Nginx；`prod` profile 把会话 Cookie 设为 `Secure`。
13. **注册 XSS 防护**：学生姓名会显示在管理员页面，注册时限制姓名白名单，
    前端 `app.js` / `admin.js` 统一用 `esc()` 转义后再插入 HTML。

## 五、目录

```
library-seat/
├─ pom.xml
├─ README.md
├─ Dockerfile
├─ render.yaml
├─ deploy/README.md
├─ deploy/render.md
└─ src/main/
   ├─ java/com/example/seat/
   │  ├─ SeatApplication.java
   │  ├─ config/{SecurityConfig,DataInitializer}.java
   │  ├─ common/{ApiException,GlobalExceptionHandler}.java
   │  ├─ auth/{AuthController,CustomUserDetailsService}.java
   │  ├─ seat/{SeatController,SeatService,PrincipalResolver}.java
   │  ├─ admin/AdminController.java
   │  └─ credit/ViolationJob.java
   └─ resources/
      ├─ application.yml
      ├─ application-prod.yml
      ├─ db/migration/V1__init.sql
      └─ static/{index.html,app.js,admin.html,admin.js,api.js,style.css}
```

## 六、已实测通过的验收项

| 场景 | 结果 |
|---|---|
| `GET /api/auth/csrf` + 学生登录 + `/api/auth/me` | 200，session 生效 |
| 明天 09:00–11:00 空闲座位 | 7 个 |
| 预约座位 1 | 201，状态 `PENDING` |
| 再查 10:00–12:00 | 座位 1 不再出现（区间重叠） |
| 同一座位 10:00–11:00 再约 | 409 `SELF_TAKEN` |
| 另一学生约已被占的座位 | 409 `SEAT_TAKEN` |
| 学生访问 `/api/admin/**` | 403 |
| 管理员停用座位 | 学生查询中消失；恢复后重新出现 |
| 管理员替 `2023002` 订座 | 201，`student_id=2023002` |
| 管理员替订不填学号 | 400 `MISSING_STUDENT` |
| 管理员替订不存在学生 | 404 `STUDENT_NOT_FOUND` |
| 开始前 15 分钟内签到 | 200，状态 `IN_USE` |
| 对明天的预约提前签到 | 409 `STATE_CONFLICT` |
| 未开始 `PENDING` 取消 | 200 `CANCELED`；重复取消 409 |
| 违约扫描 | 插入昨日 `PENDING` 后 48 秒变为 `VIOLATED`，信用 100→95，生成 1 条违约 |
| 新学生注册 `2023999` | 200，自动登录，信用 100，密码以 BCrypt 入库 |
| 注册后直接预约 | 201（session 轮换后 CSRF token 仍有效） |
| 重复学号 / 短密码 / 非法学号 / 空姓名 | 409 / 400 / 400 / 400 |
| 注册接口不带 CSRF | 403 |
| 姓名含 HTML 标签（如 `<img src=x>`） | 400 `INVALID_NAME` |
| 关闭注册开关后注册 | 403 `REGISTRATION_DISABLED`（CLI 与 `APP_REGISTRATION_ENABLED=false` 均验证） |
| `APP_SEED_ADMIN_PASSWORD` 新建库 | 强密码登录成功，旧 `admin123` 返回 401（临时库测试后已删除） |
| 通过局域网 IP 访问页面 | 200 |
| 公网隧道（Serveo） | 管理员登录、学生注册均 200；匿名隧道 10 分钟后到期 |
| 公网隧道（localtunnel） | 管理员登录 200；浏览器首次输一次隧道 IP，之后正常 |
| 公网隧道（Cloudflare Quick Tunnel） | 页面 200、管理员登录 200，无警告页、无 10 分钟限制 |
| `mvn package` | BUILD SUCCESS，生成可执行 jar；jar 单独启动验证通过 |

> 本次验收产生的测试账号/预约已清理；公网开放后新注册和预约的数据会保留，不再重置。

## 七、公网 / 局域网部署

- **同一局域网**：当前机器地址是 `10.38.66.34`，同一网段设备直接打开
  <http://10.38.66.34:8080>。Windows 防火墙已有 `java.exe` 的入站放行规则；
  如果换网络或换机器，按 [deploy/README.md](deploy/README.md) 里的命令放行 8080。
- **临时公网 URL（无公网 IP）**：任选一种，电脑需保持开机。
  - **Cloudflare Quick Tunnel（当前采用）**：
    `cloudflared tunnel --url http://localhost:8080`，输出
    `https://<随机名>.trycloudflare.com`。没有 10 分钟限制，进程退出才失效；
    无浏览器警告页。GitHub 下载可能被网络重置，可用镜像分片下载。
  - **SSH 线路**（Windows 自带 OpenSSH）：
    ```powershell
    ssh -T -o StrictHostKeyChecking=no -R 80:localhost:8080 nokey@localhost.run
    ssh -T -o StrictHostKeyChecking=no -R 80:localhost:8080 serveo.net
    ```
    输出 `https://xxxx.app.lhr.life` 或 `https://xxxx.serveousercontent.com`。
    **Serveo 匿名隧道只有 10 分钟**，到期会关闭，只适合快速演示。
  - **localtunnel（无 10 分钟限制，需 Node.js）**：
    ```powershell
    npx localtunnel --port 8080 --local-host 127.0.0.1
    ```
    输出 `https://xxxx.loca.lt`。浏览器首次打开会要求输入“隧道 IP”，
    页面上会显示这个 IP，照着输入一次即可（同一公网 IP 7 天内不再询问）。
- **正式公网**：VPS + PostgreSQL + Caddy（自动 HTTPS）+ systemd，只暴露 80/443。

> 文档里的 `xxx.trycloudflare.com`、`random-words-1234`、`xxxx.app.lhr.life`
> 都只是**占位符**，不是真实可访问地址；真实地址以隧道命令的输出为准。

完整步骤、防火墙、Cloudflare Tunnel、VPS/Caddy 配置和上线安全清单见
[deploy/README.md](deploy/README.md)。

> 公网暴露前务必先把管理员密码从 `admin123` 换掉：
> `$env:APP_SEED_ADMIN_PASSWORD='至少16位强密码'` 后重启应用。
> 不需要陌生人注册时设置 `$env:APP_REGISTRATION_ENABLED='false'`。

## 八、长期托管（不需要服务器和域名）

本机跑 + 免费隧道只适合临时演示；电脑重启、会话结束就会失效。
**长期稳定**建议用 Render + Neon，平台直接给 HTTPS 网址：

- 应用：Render Free Web（Docker，512MB）
- 数据库：Neon Free PostgreSQL 16（1GB）
- 网址：`https://library-seat-xxxx.onrender.com`，不需要买域名
- 限制：Render Free 15 分钟无请求会休眠，下次打开约 1 分钟冷启动；
  数据在 Neon，不会丢
- 想“随时秒开”：升级 Render Starter（约 $7/月）或 Railway Hobby（约 $5/月起）

项目已包含 `Dockerfile` 和 `render.yaml`，完整步骤见
[deploy/render.md](deploy/render.md)。
