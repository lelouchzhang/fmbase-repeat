# 数据库错误 → HTTP 响应映射（SQLSTATE）

Postgres 的错误自带 5 位 **SQLSTATE**（`err.code`）。当 SQL 里的值或标识符来自客户端时，
数据库抛出的错误其实是**客户端错误**，但默认会被 Nest 兜底成 `500 Internal Server Error`：
既误导调用方，也可能把库表细节带进日志噪音。本模块把这些已知错误翻译成 4xx。

## 组成

| 文件 | 作用 |
| --- | --- |
| `src/common/errors/sqlstate.ts` | 纯函数：`getSqlState()` / `toHttpException()` / `mapDatabaseErrors()` + SQLSTATE 白名单 |
| `src/common/filters/postgres-exception.filter.ts` | 全局 `PostgresExceptionFilter`，在 `main.ts` 注册，兜住所有 service |

命名沿用社区惯例：NestJS 官方文档的同类过滤器叫 `PrismaClientExceptionFilter`（放在 `src/common/filters/`），
并通过继承 `BaseExceptionFilter` 复用框架默认响应逻辑；错误码沿用 PostgreSQL 官方术语 SQLSTATE。

## 白名单

只收录**客户端输入可以导致**的错误，其余（连接失败、`42601` 语法错误等服务端 bug）保持原样 → 500。

| SQLSTATE | 含义 | HTTP |
| --- | --- | --- |
| `22P02` | invalid_text_representation（如给 integer 列传 `"abc"`） | 400 |
| `22P03` | invalid_binary_representation | 400 |
| `22001` | string_data_right_truncation（值超长） | 400 |
| `22003` | numeric_value_out_of_range | 400 |
| `22007` | invalid_datetime_format | 400 |
| `22008` | datetime_field_overflow | 400 |
| `22023` | invalid_parameter_value | 400 |
| `23502` | not_null_violation | 400 |
| `23514` | check_violation | 400 |
| `42703` | undefined_column（请求里的列名不存在） | 400 |
| `42P01` | undefined_table（表名不存在） | 404 |
| `42P07` | duplicate_table | 409 |
| `42701` | duplicate_column | 409 |
| `23503` | foreign_key_violation | 409 |
| `23505` | unique_violation | 409 |

响应体只带状态码与 `(<SQLSTATE>)` 标记，**不回传驱动原始 message**，避免泄露表结构。

## 用法

### 1. 全局过滤器（默认路径，覆盖所有 service）

```ts
// main.ts
import { PostgresExceptionFilter } from './common/filters/postgres-exception.filter.js';

app.useGlobalFilters(new PostgresExceptionFilter(app.getHttpAdapter()));
```

`@Catch()` 不带参数 = 接管全部异常；未命中白名单时原样交给 `super.catch()`，
行为与框架默认一致（`HttpException` 原样输出，未知错误 500 + 日志）。

### 2. service 边界显式映射（需要在本层就得到 4xx 语义时）

适用于「客户端可控值直接进 SQL」的边界：REST 数据接口、表编辑器 DDL。

```ts
import { mapDatabaseErrors } from '../common/errors/sqlstate.js';

// db.execute
await mapDatabaseErrors(() => this.db.execute(sql`...`));

// 事务：必须包在 transaction 外层
await mapDatabaseErrors(() =>
  this.db.transaction(async (tx) => {
    await tx.execute(sql`...`);
  }),
);

// query builder 同样适用
await mapDatabaseErrors(() => this.db.insert(users).values({ ... }));
```

或者封装成私有出口，让同一 service 的所有操作走同一条路径：

```ts
private execute<T extends Record<string, unknown>>(query: SQL) {
  return mapDatabaseErrors(() => this.drizzleService.db.execute<T>(query));
}
```

### 3. 只判断、不抛（需要自定义语义时）

```ts
import { getSqlState, toHttpException } from '../common/errors/sqlstate.js';

const sqlState = getSqlState(err); // '42P01' | null
const httpException = toHttpException(err); // HttpException | null
```

## 注意事项 / 建议

1. **不要用前缀匹配**（如 `/^(22|42)/`）：`42601`（语法错误）、`42501`（权限不足）会被误报成 400，
   掩盖服务端 bug 和部署问题。只用显式白名单。
2. **白名单是"客户端可导致"的错误，不是"4xx 都行"**：`57014`（statement_timeout）之类必须留 500/503。
3. **事务要在外层包**：drizzle 的 `transaction()` 会在回调抛错时回滚并**原样重抛**，
   包在回调内部拿不到最终异常；且 `HttpException` 会被原样透传，不会被二次映射。
4. **不要重复映射**：`toHttpException()` 遇到 `HttpException` 直接返回 `null`，
   service 已抛出的 4xx 不会被过滤器改写。
5. **别把驱动 message 透给客户端**：白名单命中时统一用安全文案。
6. **service 级 wrapper 与全局过滤器是互补的**：过滤器负责兜底与 query builder 服务，
   wrapper 负责在边界处就给出明确语义；两者共用同一份白名单，不会漂移。
7. 新增错误码时只改 `SQLSTATE_STATUS_MAP`，并补一条 `sqlstate.spec.ts` 用例。
