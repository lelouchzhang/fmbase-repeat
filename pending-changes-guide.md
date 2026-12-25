# 挂起更改讲解：数据库错误统一映射为 4xx

> 范围：`apps/api` 下 4 个已修改文件 + 2 个新增生产文件（`sqlstate.ts`、`postgres-exception.filter.ts`），并串上未改动但参与链路的 guard / controller / constants。
> 不含：4 个新增 `*.spec.ts` 与 `apps/api/docs/*.md`（文末列为延伸阅读）。

---

## 0. 一句话概括这次改动

**改动前**：客户端传了非法数据（类型不对、超长、违反唯一约束、引用不存在的表/列），Postgres 抛的驱动错误一路冒泡到 NestJS 默认处理器 → **500 Internal Server Error**，而且响应体里可能带出数据库原始 message（泄露表结构）。

**改动后**：新增一张 **SQLSTATE → HTTP 状态码白名单**（`common/errors/sqlstate.ts`），在两个位置生效：

1. **service 层出口**：`mapDatabaseErrors()` 包住每一次数据库调用，白名单内 → 4xx，其余原样抛。
2. **全局兜底**：`PostgresExceptionFilter`（`@Catch()` 全局过滤器）在 `main.ts` 注册，接管所有异常，白名单内 → 4xx，其余交给框架默认行为。

配套的小改动：`query-parser` 放开了「空过滤值」；`table-editor` 删掉了自己手写的 `isMissingTableError`，改由白名单统一处理。

**新模式的关键词**：*白名单、双层拦截、只暴露 SQLSTATE 不暴露驱动 message、服务端 bug 不伪装成 400。*

---

## 1. 主线：一次请求的数据流

### 链路 A：项目 REST API（对外，API Key 访问）

```
GET /api/projects/:projectSlug/rest/:table?col=eq.abc&limit=10
  │
  ├─ 1. main.ts            全局前缀 /api、全局 ValidationPipe、全局 PostgresExceptionFilter
  ├─ 2. ProjectKeyGuard    校验 Bearer JWT（JWT_PROJECT_KEY_SECRET），把 {projectId, role} 挂到 req.projectKey
  ├─ 3. ProjectApisController  取 projectId；写操作额外 assertWriteAccess（role 必须是 service_role）
  ├─ 4. ProjectApisService
  │      ├─ assertSafeIdentifier(tableName)      表名/列名白名单正则
  │      ├─ resolveProjectSchema(projectId, slug) 校验 key 属于该项目，拿到 databaseSchema
  │      ├─ parseQueryParams(rawParams)           query → {select, filters, orderBy, limit, offset}
  │      ├─ buildWhereClause(filters)             filters → SQL 片段
  │      └─ this.execute(sql`SELECT ...`)         ★ 唯一数据库出口，内部 = mapDatabaseErrors(db.execute)
  ├─ 5. Postgres 抛错（如 22P02 invalid_text_representation）
  │      └─ mapDatabaseErrors 捕获 → toHttpException → BadRequestException('Invalid request data (22P02)')
  └─ 6. 响应 400 {"statusCode":400,"message":"Invalid request data (22P02)","error":"Bad Request"}
```

### 链路 B：表编辑器（管理端，登录用户 + 组织角色）

```
PATCH /api/organizations/:slug/projects/:projectSlug/tables/:tableName/rows/:pk
  │
  ├─ 1. main.ts（同上）
  ├─ 2. JwtAuthGuard → OrganizationRoleGuard（查 organization_members，校验角色）
  ├─ 3. TableEditorController  只做 parseInt / 取参
  ├─ 4. TableEditorService
  │      ├─ assertSafeIdentifier / normalizePagination   二次校验
  │      ├─ getProjectDatabaseSchema(orgSlug, projectSlug)
  │      └─ run = () => db.transaction(...)  →  mapDatabaseErrors(run)   ★ 事务整体包在外面
  └─ 5. 错误同上被翻译成 4xx；未命中白名单（连接失败、42601 语法错）仍是 500
```

**为什么两层都要有？**

- service 层的 `mapDatabaseErrors` 是「主动、就近」转换：事务回滚后错误仍能被翻译，且调用方可以预期。
- 全局 filter 是「兜底」：任何漏网的数据库错误（比如某个 service 忘了包 `execute`）也不会以 500 + 原始 message 泄露出去。
- 两层不会重复转换：`toHttpException` 开头就是 `if (error instanceof HttpException) return null`，已被 service 转过的错误到 filter 时原样放行。

---

## 2. 逐站解析

### 2.1 `apps/api/src/main.ts`（改动 +3 行）

```ts
app.useGlobalFilters(new PostgresExceptionFilter(app.getHttpAdapter()));
```

- **输入**：`app.getHttpAdapter()` —— `BaseExceptionFilter` 的构造函数需要它来写响应。
- **位置**：在 `setGlobalPrefix('api')` 之后、`useGlobalPipes` 之前。过滤器与管道互不依赖，顺序无功能影响。
- **效果**：整个应用的所有路由都经过它。
- **坑**：全局过滤器用 `new` 实例化而非 DI，因此 `PostgresExceptionFilter` 不能注入 provider（当前实现无依赖，符合）。若以后要注入 Logger，必须改用 `APP_FILTER` provider 方式注册。

### 2.2 `apps/api/src/common/errors/sqlstate.ts`（新增，108 行，核心）

#### `SQLSTATE_STATUS_MAP: ReadonlyMap<string, HttpStatus>`

只收录「客户端输入可以导致」的错误码，共 14 条：

| SQLSTATE | 含义 | HTTP | 典型触发 |
|---|---|---|---|
| 22P02 | invalid_text_representation | 400 | 给 integer 列传 `"abc"` |
| 22P03 | invalid_binary_representation | 400 | 非法二进制 |
| 22001 | string_data_right_truncation | 400 | 值超出列长度 |
| 22003 | numeric_value_out_of_range | 400 | 数值越界 |
| 22007 | invalid_datetime_format | 400 | 非法时间格式 |
| 22008 | datetime_field_overflow | 400 | 时间溢出 |
| 22023 | invalid_parameter_value | 400 | 非法参数值 |
| 23502 | not_null_violation | 400 | 漏传 NOT NULL 列 |
| 23514 | check_violation | 400 | 违反 CHECK |
| 23503 | foreign_key_violation | **409** | 外键指向不存在行 |
| 23505 | unique_violation | **409** | 唯一键重复 |
| 42703 | undefined_column | 400 | 请求里的列名不存在 |
| 42P01 | undefined_table | **404** | 表不存在 |
| 42P07 | duplicate_table | **409** | 建表重名 |
| 42701 | duplicate_column | **409** | 加列重名 |

设计取舍（注释里写明）：连接失败、42601 语法错误等**服务端问题不在表内**，保持 500，避免把服务端 bug 伪装成 400。
约定：新增错误码只改这里，并补一条 `sqlstate.spec.ts` 用例。

#### `getSqlState(error: unknown): string | null`

- **输入**：任意 catch 到的东西。
- **逻辑**：从 `error` 出发，最多沿 `cause` 链向上走 **5 层**（`MAX_CAUSE_DEPTH`）；每层先判非对象/null → 返回 null；再取 `code`，若是 5 位大写字母数字（`/^[0-9A-Z]{5}$/`）→ 立即返回；否则继续看 `cause`。
- **输出**：SQLSTATE 字符串或 null。
- **为什么要走 cause**：drizzle 会把驱动错误包进 `DrizzleQueryError`，原始 `code` 在 `cause` 上。
- **边界**：深度上限防环状 `cause` 死循环；正则防止把 `ENOENT`、`ETIMEDOUT` 这类 Node 系统错误码误当成 SQLSTATE（它们不是 5 位）。

#### `createHttpException(sqlState, status): HttpException`（模块私有）

- 按状态码挑具体异常类：400 → `BadRequestException`，404 → `NotFoundException`，409 → `ConflictException`，其他 → 通用 `HttpException`。
- **message 只带 SQLSTATE**，不回传驱动原始 message —— 这是防表结构泄露的关键设计。
- 客户端拿到的形态：`Invalid request data (22P02)` / `Resource not found (42P01)` / `Conflicting data (23505)`。

#### `toHttpException(error: unknown): HttpException | null`

三道早退，语义是「不归我管就返回 null」：

1. `error instanceof HttpException` → null（业务自己抛的 400/403/404 原样保留）。
2. `getSqlState` 返回 null → null（不是数据库错误）。
3. SQLSTATE 不在白名单 → null（服务端问题，交给框架变 500）。

#### `mapDatabaseErrors<T>(operation: () => Promise<T>): Promise<T>`

```ts
try { return await operation(); }
catch (error) { throw toHttpException(error) ?? error; }
```

- **输入**：一个返回 Promise 的 thunk（懒执行，只有调用时才发起查询）。
- **输出**：原样返回 `operation()` 的结果；出错时抛 `HttpException` 或原错误。
- **事务约定**（注释明确）：事务必须包在 `transaction()` **外层**，即 `mapDatabaseErrors(() => db.transaction(async tx => ...))`。drizzle 在回调抛错时回滚并原样重抛，外层照样能翻译。

### 2.3 `apps/api/src/common/filters/postgres-exception.filter.ts`（新增，19 行）

```ts
@Catch()
export class PostgresExceptionFilter extends BaseExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    super.catch(toHttpException(exception) ?? exception, host);
  }
}
```

- `@Catch()` 无参 = 接管**全部**异常。
- **内部逻辑**：只有一行 —— 尝试翻译，翻译不了就原样交给 `BaseExceptionFilter`。
- **输出行为**：`HttpException` 按其状态码输出；未知错误 → 500 + 框架默认日志。与改动前完全一致，所以这是纯增量。
- **继承而非实现 `ExceptionFilter`**：复用框架的响应写入与日志逻辑，不重造。

### 2.4 `apps/api/src/project-apis/project-apis.service.ts`（改动：新增 `execute`，5 处调用点替换）

#### 新增私有出口

```ts
private execute<T extends Record<string, unknown>>(query: SQL) {
  return mapDatabaseErrors(() => this.drizzleService.db.execute<T>(query));
}
```

- **输入**：drizzle 的 `SQL` 片段；泛型 `T` 描述返回行形状。
- **输出**：`Promise<QueryResult<T>>`（含 `.rows`）。
- **意义**：把「错误翻译」收敛到唯一出口 —— 查元数据、查询、插入、更新、删除走同一条路径。改动就是把它接进 5 个调用点。

#### 未包裹的例外

`resolveProjectSchema()` 仍用 drizzle query builder 直连（`this.drizzleService.db.select()...`），没有走 `execute`。它只查自家 `projects` 表，报错属于服务端问题，500 是合理的。

#### 各方法（按调用顺序）

| 方法 | 签名 | 内部步骤 | 边界 / 坑 |
|---|---|---|---|
| `assertSafeIdentifier` | `(name: string, label: string) => void` | 长度 1–63 + `/^[a-zA-Z_][a-zA-Z0-9_]*$/` | `sql.identifier` 只加引号不防注入，必须先过这一关；与 `query-parser.ts` 里的同名函数是**两份重复实现**（后者多长度校验） |
| `formatLiteral` | `(value: unknown, columnType?: string) => SQL` | null/undefined → `NULL`；json/jsonb 列 → `JSON.stringify` 后 `::jsonb`；boolean → `TRUE/FALSE`；number/string → 参数绑定；object → `::jsonb`；其余抛 400 | 非有限数（NaN/Infinity）与 `JSON.stringify` 返回 undefined（如函数、Symbol）都抛 400。json 列的标量保留 JSON 类型（字符串会变成 JSON 字符串） |
| `resolveRowKeyParam` | `(primaryKeyColumns: string[], id: string \| undefined, query?: Record<string, unknown>) => string \| Record<string, unknown>` | 单列主键 → 路径段 `:id` 优先，其次查询参数里的主键列名；复合主键 → **优先按主键列名从查询参数取值**（缺列 400），没有查询参数时兼容旧的路径段 JSON（`JSON.parse`，非对象/数组/null 则 400，主键值为 null 也 400） | 单列主键**即使内容是合法 JSON 也不解析**（约定写在注释里）；查询参数只接受字符串，jsonb 主键请用路径段 JSON 形式；同名查询参数重复出现（数组）→ 400 |
| `buildPrimaryKeyWhere` | `(pkCols, rowKey, columnTypes) => SQL` | 字符串分支：必须单列主键，否则 400（`resolveRowKeyParam` 已保证复合主键是对象，这里是防御性分支）；对象分支：逐列 `sql.identifier(col) = formatLiteral(...)`，用 `Object.hasOwn` 检查缺失列，缺则 400；多条件 `AND` 连接 | 值同样过 `formatLiteral`，所以 jsonb 主键也能正确比较 |
| `execute` | 见上 | — | — |
| `resolveProjectSchema` | `(projectId, projectSlug) => Promise<string>` | 按 id 查 `projects`；查不到 404；`slug` 不匹配 403；返回 `databaseSchema` | 「key 不属于该项目」用 403 而非 404，语义是越权 |
| `getPrimaryKeyColumns` | `(schema, tableName) => Promise<string[]>` | 查 `information_schema` 主键列，`ORDER BY ordinal_position`；空数组 → 400 `has no primary key` | 走 `execute` |
| `getColumnTypes` | `(schema, tableName) => Promise<Map<string, string>>` | 查 `information_schema.columns` 得 `column_name → data_type` | 类型信息只用于 `formatLiteral` 决定是否按 JSON 序列化；**未知列不在 Map 里 → `columnType` 为 undefined → 走普通分支**，随后由 Postgres 报 42703 → 400 |
| `getRows` | `(projectId, projectSlug, tableName, rawParams) => Promise<TableRows['rows']>` | 校验表名 → 解析 schema → `parseQueryParams` → 拼 `SELECT cols FROM schema.table WHERE ... ORDER BY ... LIMIT ... OFFSET ...` → 返回 `result.rows` | `orderBy.direction` 走 `sql.raw`（已白名单为 ASC/DESC）；无过滤时 `buildWhereClause` 返回 undefined → 用 `sql``` 空片段占位 |
| `insertRow` | `(..., body) => Promise<TableRow>` | 校验表名/schema/列类型 → body 空则 400 → 每个列名过白名单 → `INSERT ... VALUES ... RETURNING *` → 返回首行 | 返回 `rows[0]`；body 为空直接 400 而不是让 Postgres 报语法错 |
| `updateRow` | `(..., rowKey: string \| undefined, body, query?: Record<string, unknown>) => Promise<TableRow>` | 取主键列 → `resolveRowKeyParam(pkCols, rowKey, query)` → 取列类型 → 校验 body 与列名 → `UPDATE ... SET ... WHERE buildPrimaryKeyWhere(...) RETURNING *`；无行 → 404 `Row not found` | 404 由「影响 0 行」推断，不依赖驱动错误；主键来源见 `resolveRowKeyParam` |
| `deleteRow` | `(..., rowKey: string \| undefined, query?: Record<string, unknown>) => Promise<TableRow>` | 同上，`DELETE ... WHERE ... RETURNING *`；无行 → 404 | 同上 |

### 2.5 `apps/api/src/project-apis/query-parser.ts`（改动 1 行）

```diff
- if (dotIndex <= 0 || dotIndex === value.length - 1) {
+ if (dotIndex <= 0) {
```

- **影响**：以前 `col=eq.`（点后为空）会被 400 拒绝，现在**允许空过滤值**。
- 后续流程：`filterValue = ''` → `formatSqlValue` 走 `sql`${''}``（参数绑定空字符串）。
- `is.` 仍会被 `formatIsValue('')` 拒绝（只接受 `null` / `notnull` / `not null` / `not.null`）。
- **和主线的呼应**：空值对 text 列是合法的（匹配空串）；对 integer 列会触发 **22P02**，而 22P02 正是这次新白名单里映射为 400 的条目 —— 也就是说这次放宽不会把错误变成 500，正是因为有了统一映射。（这是两处改动在效果上的耦合；代码注释未写明放宽动机。）

其余未改动但需要读懂的部分：

- `parseQueryParams(params: Record<string, string>): ParsedQuery` —— 遍历参数；保留字 `select/order/limit/offset` 走专用解析；其余 key 当过滤列，值形如 `操作符.值`；操作符必须在 `FILTER_OPERATORS`（`eq/neq/gt/lt/gte/lte/like/ilike/is`，定义在 `packages/constants`）；`limit` 1–1000（默认 100），`offset` ≥ 0。
- `buildWhereClause(filters): SQL | undefined` —— 空数组返回 undefined；每个条件 `sql.identifier(column) + sql.raw(operator) + 参数绑定值`，条件间 `AND`。
- **固有边界**：因为 `params` 是 `Record<string, string>`，同一列只能有一个条件，不支持 `IN` / `BETWEEN` / `OR`。
- 文件末尾有一段注释掉的 `PostgresErrorFilter` 草稿（用 `/^(22|42)/` 前缀粗暴判断 400/500）—— 这次的 `sqlstate.ts` 就是它的正式版：改成精确白名单 + 复用 NestJS 过滤器 + 隐藏原始 message。

### 2.6 `apps/api/src/table-editor/table-editor.service.ts`（改动最多）

#### 删除 `isMissingTableError`

```ts
// 已删除：只识别 err.cause.code === '42P01'，只在 getTableRows 里用
```

- **为什么删**：功能被白名单里的 `42P01 → 404` 覆盖，不再需要业务侧手写判断。
- **行为差异（重要）**：原来 404 消息是 `Table "xxx" not found`；现在若走到 42P01，消息是 `Resource not found (42P01)`。
- **实际是否还走得到 42P01**：`getTableRows` 里先查 `information_schema.columns`，表不存在时返回 0 行 → 提前抛 `NotFoundException('Table "xxx" not found')`。所以正常路径下 42P01 不会由这里触发，白名单那条更像兜底。

#### 新增私有出口

```ts
private execute<T extends Record<string, unknown> = Record<string, unknown>>(query: SQL) {
  return mapDatabaseErrors(() => this.drizzleService.db.execute<T>(query));
}
```

与 `ProjectApisService.execute` 同构（多了默认泛型）。用于 `getTables` / `createTable` / `deleteTable` / `addColumn` / `dropColumn` 五个单语句方法。

#### 三种包裹写法（值得注意的不一致）

| 方法 | 写法 | 说明 |
|---|---|---|
| `getTables`、`createTable`、`deleteTable`、`addColumn`、`dropColumn` | `await this.execute(sql``)` | 单语句，走私有出口 |
| `getTableRows`、`updateRow` | `const run = () => db.transaction(...); return mapDatabaseErrors(run);` | 事务懒启动，推荐写法 |
| `getTableInfo` | `const result = db.transaction(...); return mapDatabaseErrors(() => result);` | **事务在包裹前就已启动**；因为 `mapDatabaseErrors` 在同一 tick 内 `await` 了这个 promise，处理器会及时挂上，不会出现 unhandled rejection，但风格与前两者不一致，建议统一成 `run` 写法 |

#### 各方法要点

| 方法 | 签名 | 内部步骤 | 边界 / 坑 |
|---|---|---|---|
| `assertSafeIdentifier` | `(name, label) => void` | 正则白名单 | 与 project-apis 版本相比**没有长度上限校验** |
| `mapPgTypeToDataType` / `mapDataTypeToPgType` | `(string) => DataType` / 反向 | 查两张映射表 | 未知 PG 类型兜底为 `text` |
| `quoteLiteral` | `(value: string) => string` | 单引号翻倍 | 供 DDL 默认值内联用 |
| `formatDefaultValue` | `(value, type) => string` | 空 → `''`；命中函数白名单（`now()` / `gen_random_uuid()` / `current_timestamp`）原样；boolean/integer/bigint/numeric 各自正则校验；jsonb → `'...'::jsonb`；其余加引号 | DDL 是 utility statement，**不接受占位参数**，只能内联字面量 → 白名单是防注入的唯一屏障 |
| `getProjectDatabaseSchema` | `(orgSlug, projectSlug) => Promise<string>` | `projects` join `organizations`，按两个 slug 查；无行 404 | 未包 `mapDatabaseErrors`（同 project-apis 的理由） |
| `normalizePagination` | `(limit, offset) => {limit, offset}` | 非整数/越界 → 400；limit 收敛到 `MAX_ROWS_LIMIT`(1000) | 存在是因为 controller 只做了 `parseInt`，非法值会变 `NaN` |
| `execute` | 见上 | — | — |
| `getTables` | `(orgSlug, projectSlug) => Promise<string[]>` | 查 `information_schema.tables`，`table_type='BASE TABLE'`，按名排序 | 现在走 `execute` |
| `getTableInfo` | `(..., tableName) => Promise<TableDefinition>` | 校验表名 → 取 schema → **repeatable read 事务**内查列 / 主键 / 外键三张视图 → 组装 `ColumnDefinition[]`；列为空 → 404 | 事务保证结构快照一致；包裹写法见上表 |
| `getTableRows` | `(..., tableName, limit=100, offset=0) => Promise<TableRows>` | 校验表名 + 分页 → 取 schema → repeatable read 事务：查列（含 `is_primary_key`）→ 无列 404 → 决定排序键（有主键按主键，否则按全部列）→ `SELECT * ... LIMIT/OFFSET` → `COUNT(*)` → `{rows, count}` | 排序键兜底是为避免无 ORDER BY 翻页重复/漏行；同事务内两条查询**顺序执行**（单连接，不能 `Promise.all`）；原来的 try/catch + `isMissingTableError` 已删除，改为 `mapDatabaseErrors(run)` |
| `createTable` | `(..., dto: CreateTableDto) => Promise<void>` | 校验表名/列名/外键表列名 → 逐列拼片段（类型 `sql.raw`、bigint 主键无默认值加 `GENERATED ALWAYS AS IDENTITY`、单列主键内联 `PRIMARY KEY`、非空加 `NOT NULL`、默认值经 `formatDefaultValue`）→ 复合主键生成表级约束 → 外键生成表级 `FOREIGN KEY ... REFERENCES` → `CREATE TABLE` | 类型名走 `sql.raw`，依赖 `DATA_TYPE_TO_PG_TYPE` 这张封闭映射表；建表重名 → 42P07 → 409（新映射） |
| `deleteTable` | `(..., tableName) => Promise<void>` | 校验 → `DROP TABLE IF EXISTS` | `IF EXISTS` 使其不报错 |
| `addColumn` | `(..., tableName, dto: AddColumnDto) => Promise<void>` | 校验表名/列名 → 拼类型 + 可选默认值 → `ALTER TABLE ... ADD COLUMN` | 列重名 → 42701 → 409（新映射） |
| `dropColumn` | `(..., tableName, columnName) => Promise<void>` | 校验 → `ALTER TABLE ... DROP COLUMN` | 删不存在的列 → 42703 → 400（新映射） |
| `updateRow` | `(..., tableName, primaryKeyColumn, primaryKeyValue, updates) => Promise<void>` | 校验表名/主键列名/各更新列名；空 updates → 400 → 取 schema → **事务**内：查主键列集合，传入列不在其中 → 400；`UPDATE ... WHERE pk = value`；`rowCount === 0` → 404；`rowCount > 1` → 400（说明该列不是唯一主键）→ 抛错即回滚 | 值直接 `sql`${value}`` 参数绑定，**没有 project-apis 的 `formatLiteral`**：布尔/对象靠驱动推断，类型不符会触发 22P02 → 现在被映射成 400；`rowCount` 可能为 `null`，用 `?? 0` |

---

## 3. 改动前后对比速查

| 场景 | 改动前 | 改动后 |
|---|---|---|
| 给 integer 列传 `"abc"`（22P02） | 500 + 可能带驱动 message | 400 `Invalid request data (22P02)` |
| 唯一键重复（23505） | 500 | 409 `Conflicting data (23505)` |
| 外键指向不存在行（23503） | 500 | 409 |
| 表不存在（42P01） | table-editor 手写判断 → 404 `Table "x" not found` | 白名单 → 404 `Resource not found (42P01)`（正常路径被更早的 404 拦截） |
| 建表重名（42P07）/ 加列重名（42701） | 500 | 409 |
| 删不存在的列（42703） | 500 | 400 |
| 连接失败 / 42601 语法错 | 500 | **仍 500**（刻意不映射） |
| 业务自己抛的 `BadRequestException` 等 | 原样 | 原样（`toHttpException` 早退） |
| `col=eq.`（空值） | 400 拒绝 | 允许；类型不符时由 22P02 → 400 |
| 忘记包 `execute` 的数据库错误 | 500 + 原始 message | 全局 filter 兜底 → 4xx 或干净的 500 |

---

## 4. 边界与坑（读代码时重点留意）

1. **白名单是刻意收窄的**：不要看到 500 就以为是漏配，连接/语法类错误保持 500 是设计。
2. **消息只有 SQLSTATE**：客户端无法从 message 得到「哪一列」「哪个约束」，调试要靠服务端日志。
3. **`getTableInfo` 的事务先启动后包裹**，与另外两处 `run` 写法不一致。
4. **两份 `assertSafeIdentifier`**（project-apis 有长度校验，table-editor 没有），以及 `execute` 在两个 service 各写一份 —— 后续可考虑提到 `common`。
5. **复合主键现在优先走查询参数**（每个主键列一个 query 参数、参数名 = 主键列名），路径段 JSON 作为兼容保留（`project-apis.service.ts` 注释已标注 `@version 1.0.7`）；写操作不经过 `parseQueryParams`，所以 `select/order/limit/offset` 保留字不冲突，但查询参数只能是字符串，jsonb 主键仍需用路径段 JSON 形式。
6. **`table-editor.updateRow` 未用 `formatLiteral`**，与 project-apis 的值处理策略不同。
7. **`resolveProjectSchema` / `getProjectDatabaseSchema` 未包映射** —— 自家元数据表查询，出错视为服务端问题。
8. **新增错误码的唯一入口是 `SQLSTATE_STATUS_MAP`**，且约定要同步补 `sqlstate.spec.ts`。

---

## 5. 阅读清单（建议顺序）

### 第一遍：建立骨架（约 15 分钟）

1. `apps/api/src/main.ts` —— 看 `useGlobalFilters` 那一行落在哪。
2. `apps/api/src/common/errors/sqlstate.ts` —— **本次核心**，按顺序读：`SQLSTATE_STATUS_MAP` → `getSqlState` → `createHttpException` → `toHttpException` → `mapDatabaseErrors`。自问：*三个早退分别对应什么情况？*
3. `apps/api/src/common/filters/postgres-exception.filter.ts` —— 一行实现，确认它只是复用 `toHttpException`。

### 第二遍：跟着链路 A 走一遍（约 30 分钟）

4. `apps/api/src/common/guards/project-key.guard.ts` —— API Key 是 JWT，payload 只有 `{projectId, role}`。
5. `apps/api/src/project-apis/project-apis.controller.ts` —— 注意 `assertWriteAccess` 只在写操作调用。
6. `apps/api/src/project-apis/query-parser.ts` —— 先看 diff 那一行（空值放宽），再通读 `parseQueryParams` / `buildWhereClause`。
7. `apps/api/src/project-apis/project-apis.service.ts` —— 从 `execute` 读起，再看 5 个调用点；`formatLiteral` / `resolveRowKeyParam` / `buildPrimaryKeyWhere` 三个纯函数最后读。
8. `packages/constants/src/index.ts` 的 `FILTER_OPERATORS` / `RESERVED_QUERY_PARAMS` / `PROJECT_KEY_ROLES`。

### 第三遍：链路 B 与差异（约 20 分钟）

9. `apps/api/src/table-editor/table-editor.controller.ts` —— 只做取参，校验都在 service。
10. `apps/api/src/table-editor/table-editor.service.ts` —— 重点三处：`execute`、三种事务包裹写法、已删除的 `isMissingTableError`。
11. `apps/api/src/common/guards/o-role.guard.ts` + `jwt-auth.guard.ts` —— 理解管理端的鉴权与 REST 链路不同。

### 第四遍（可选）：验证与延伸

12. `apps/api/src/common/errors/sqlstate.spec.ts`、`common/filters/postgres-exception.filter.spec.ts` —— 看白名单与早退的断言。
13. `apps/api/src/project-apis/*.spec.ts`、`table-editor/table-editor.service.spec.ts` —— 看新模式如何被测试固定下来。
14. `apps/api/docs/database-error-mapping.md`、`apps/api/docs/sqlstate-error-mapping-notes.md` —— 设计背景。

### 自测问题（读完能答就说明掌握了）

1. 为什么 `toHttpException` 对 `HttpException` 返回 `null` 而不是它本身？
2. `getSqlState` 为什么要有深度上限和 5 位正则？
3. 为什么不把 42601（语法错误）也映射成 400？
4. `mapDatabaseErrors` 为什么要求事务包在外层？
5. `getTableInfo` 与 `getTableRows` 的包裹写法有何不同，为什么后者更稳？
6. `col=eq.` 现在能通过解析，值最终怎么进 SQL、类型不符会得到什么状态码？
7. 复合主键的 `PATCH /:table/:id` 里 `id` 长什么样，单列主键时又如何？（复合主键首选 `PATCH /:table?col1=..&col2=..`，`:id` 只在兼容旧的 URL 编码 JSON 约定时用）

---

## 附：本次挂起更改文件清单

**已修改（4）**
- `apps/api/src/main.ts`
- `apps/api/src/project-apis/project-apis.service.ts`
- `apps/api/src/project-apis/query-parser.ts`
- `apps/api/src/table-editor/table-editor.service.ts`

**新增生产代码（2）**
- `apps/api/src/common/errors/sqlstate.ts`
- `apps/api/src/common/filters/postgres-exception.filter.ts`

**新增测试（4，未在本文展开）**
- `apps/api/src/common/errors/sqlstate.spec.ts`
- `apps/api/src/common/filters/postgres-exception.filter.spec.ts`
- `apps/api/src/project-apis/project-apis.service.spec.ts`
- `apps/api/src/project-apis/query-parser.spec.ts`
- `apps/api/src/table-editor/table-editor.service.spec.ts`

**新增文档（2，未在本文展开）**
- `apps/api/docs/database-error-mapping.md`
- `apps/api/docs/sqlstate-error-mapping-notes.md`
