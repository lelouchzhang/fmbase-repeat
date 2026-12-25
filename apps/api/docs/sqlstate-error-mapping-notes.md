# 笔记：把数据库错误翻译成 HTTP 语义（SQLSTATE 模式）

> 配套文档：`database-error-mapping.md`（用法与白名单）。本篇是可迁移到其他项目/ORM 的方法论。

## 1. 问题本质

数据库错误分两类：

| 类别 | 例子 | 正确的 HTTP 语义 |
| --- | --- | --- |
| 调用方输入不合法 | 给 integer 列传 `"abc"`（`22P02`）、表名不存在（`42P01`）、唯一约束冲突（`23505`） | 4xx |
| 服务端自身问题 | 连接断开、SQL 语法错误（`42601`）、权限不足（`42501`）、超时（`57014`） | 5xx |

框架默认把两者都兜成 500，于是「用户传了个错值」和「数据库挂了」在监控里长得一模一样。
这个模式的全部目的，就是把第一类精确地摘出来。

## 2. 关键认知：SQLSTATE 属于驱动层，与调用方式无关

一开始容易误以为「只有 `db.execute(sql\`...\`)` 才需要处理」。**不是**：

- Postgres 驱动（pg / `@neondatabase/serverless`）对任何语句失败都会抛带 `code`（5 位 SQLSTATE）的错误，
  无论语句来自 `db.execute`、query builder（`db.insert().values()`）还是事务里的 `tx.execute`。
- ORM 只改变**包装层**，不改变错误来源。drizzle-orm 0.45.x 在 `pg-core/session.js` 的 `queryWithCache`
  里把驱动错误统一包成 `DrizzleQueryError`（`query` / `params` / `cause`），query builder 与 `db.execute` 走同一条路径；
  所以读取 SQLSTATE 必须沿 `cause` 链找，不能只看顶层 `err.code`。
- drizzle 的 `transaction()` 在回调抛错时回滚后**原样重抛**（`neon-serverless/session.js`），
  这带来两个推论：① 事务里手抛的 `HttpException` 不会被污染；② 映射必须包在 `transaction()` **外层**，
  包在回调里拿不到最终异常。

结论：**提取函数 + 白名单是一次性的通用能力**，放在 `common/errors/`，用全局过滤器兜底 + 边界处显式包装共用同一份。

## 3. 落地形态（NestJS 生态的常见写法）

- `src/common/errors/sqlstate.ts`：`getSqlState()` / `toHttpException()` / `mapDatabaseErrors()` + `SQLSTATE_STATUS_MAP`。
- `src/common/filters/postgres-exception.filter.ts`：`@Catch()` + 继承 `BaseExceptionFilter`，
  命中则改写、未命中 `super.catch()`。这是 NestJS 官方文档 `PrismaClientExceptionFilter` 的同构写法，
  好处是默认行为（日志、500 文案、`HttpException` 透传）一行不丢。
- `main.ts`：`app.useGlobalFilters(new PostgresExceptionFilter(app.getHttpAdapter()))`
  （`BaseExceptionFilter` 需要 applicationRef，手工 new 的过滤器不会自动注入）。

## 4. 反复踩到的坑

1. **不要前缀匹配**。`/^(22|42)/` 这类写法会把 `42601`（语法错误＝服务端 bug）和 `42501`（权限）
   误报成 400，掩盖真问题。只用显式白名单。
2. **白名单标准是「客户端输入能否导致」**，不是「看起来像 4xx」。`57014` 超时永远别进白名单。
3. **别把驱动 message 回传客户端**。命中后统一用 `Invalid request data (22P02)` 这类安全文案，
   驱动原文含表名、列名、约束名。
4. **别重复映射**：`toHttpException()` 遇到 `HttpException` 返回 `null`，
   service 已经表达过语义的异常不被改写。
5. **cause 链要有深度上限**，否则环状引用会死循环。
6. **一次性的 `isMissingTableError` 之类判断不要留**，它会和白名单漂移。
7. 事务里 `throw new NotFoundException()` 这类既有行为必须保持，靠第 4 点 + 「原样重抛」保证。

## 5. 新代码怎么选

```
需要把数据库错误转 4xx？
├─ 只是想让客户端拿到正确状态码 → 什么都不用写，全局过滤器已覆盖
├─ 边界处就要拿到明确的 HttpException（测试/语义清晰）→ mapDatabaseErrors(() => ...)
└─ 需要自定义语义（例如 23505 要带业务字段）→ getSqlState(err) 自己判断
```

## 6. 迁移到别的技术栈

| 栈 | 错误码来源 | 常见映射 |
| --- | --- | --- |
| PostgreSQL + drizzle / pg | `err.code`（或 `cause.code`） | 本仓库白名单 |
| PostgreSQL + Prisma | `PrismaClientKnownRequestError.code` | `P2002` 唯一冲突→409、`P2025` 记录不存在→404 |
| MySQL | `err.code`（数字 errno）/ `sqlState` | 1062 唯一冲突→409、1452 外键→409 |
| MongoDB | `err.code`（11000 duplicate key） | →409 |

共同点不变：**驱动错误码 → 显式白名单 → 统一出口（过滤器或 wrapper）→ 安全文案**。

## 7. 本仓库现状（2026-12）

- 已覆盖：`project-apis`（REST 数据接口）、`table-editor`（DDL 与行更新），两者在边界显式包装；
  全局过滤器同时兜住 auth / members / organizations / projects 的 query builder 操作。
- 未做（可选后续）：`auth.service.ts` register 的「先查后插」TOCTOU 窗口撞 `users_email_unique` 时，
  现在会由过滤器给出 409，但更准确的做法是业务层显式 `ConflictException`。
