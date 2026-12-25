import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TableRows } from '@fmbase/types';
import { eq, sql, type SQL } from 'drizzle-orm';
import { mapDatabaseErrors } from '../common/errors/sqlstate.js';
import { DrizzleService } from '../db/drizzle.service.js';
import { projects } from '../db/schema/projects.js';
import {
  buildWhereClause,
  parseQueryParams,
  type ParsedQuery,
} from './query-parser.js';

// tips: 路由约定——写操作（PATCH / DELETE）的主键有两种来源：
// 1) 路径段 :id，适用于单列主键（原始字符串，不做 JSON 解析）；
// 2) 查询参数，每个主键列一个参数、参数名 = 主键列名，适用于复合主键
//    （例：PATCH /projects/:slug/rest/order_items?tenant_id=1&order_id=100）。
// 复合主键仍兼容“路径段里放 JSON”的旧约定，见 resolveRowKeyParam 的注释。

const MAX_IDENTIFIER_LENGTH = 63; // PostgreSQL 约束 - 标识符最大63字节。

type TableRow = TableRows['rows'][number];

function assertSafeIdentifier(name: string, label: string): void {
  if (
    name.length === 0 ||
    name.length > MAX_IDENTIFIER_LENGTH ||
    !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)
  ) {
    throw new BadRequestException(`Invalid ${label}: ${name}`);
  }
}

const JSON_COLUMN_TYPES = new Set(['json', 'jsonb']);

function formatLiteral(value: unknown, columnType?: string): SQL {
  if (value === null || value === undefined) return sql`NULL`;

  if (columnType !== undefined && JSON_COLUMN_TYPES.has(columnType)) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new BadRequestException(
        `Unsupported column value: ${String(value)}`,
      );
    }

    const serialized = JSON.stringify(value);
    if (serialized === undefined) {
      throw new BadRequestException(
        `Unsupported column value of type: ${typeof value}`,
      );
    }
    return sql`${serialized}::jsonb`;
  }

  if (typeof value === 'boolean') {
    return value ? sql`TRUE` : sql`FALSE`;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new BadRequestException(
        `Unsupported column value: ${String(value)}`,
      );
    }
    return sql`${value}`;
  }

  if (typeof value === 'string') {
    return sql`${value}`;
  }

  if (typeof value === 'object') {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) {
      throw new BadRequestException('Unsupported column value: object');
    }
    return sql`${serialized}::jsonb`;
  }

  throw new BadRequestException(
    `Unsupported column value of type: ${typeof value}`,
  );
}

/**
 * @description 从 Express 的查询参数对象里取一个主键列的值。
 * 同名参数重复出现时（例如 ?id=1&id=2）Express 会解析成数组，
 * 这里统一转成 400，避免数组被当成列值传进 SQL。
 * @return 某个主键列的值，或 undefined
 */
function readQueryValue(
  query: Record<string, unknown>,
  column: string,
): string | undefined {
  // 如果query对象中没有column这个属性，则返回undefined
  if (!Object.hasOwn(query, column)) return undefined;

  const value = query[column];
  if (typeof value === 'string') return value;

  throw new BadRequestException(
    `Query parameter "${column}" must be provided exactly once`,
  );
}

// 主键取值来源的约定（v1.0.7 起把“查询参数”作为复合主键的首选方式）：
// 1. 查询参数（复合主键首选）：每个主键列一个 query 参数，参数名 = 主键列名。
//    例：PATCH /api/projects/:slug/rest/order_items?tenant_id=1&order_id=100
//    写操作不经过 parseQueryParams，所以 select/order/limit/offset 这些保留字
//    在这里不构成冲突；本函数只读取主键列名对应的参数，其余查询参数一律忽略。
// 2. 路径段 JSON（兼容旧约定）：复合主键也可以把整份主键对象以 JSON 放进 :id，
//    客户端需 encodeURIComponent 一次，例如
//    PATCH /api/projects/:slug/rest/order_items/%7B%22tenant_id%22%3A1%7D
// 3. 单列主键：路径段 :id 优先（原始字符串，普通列不做 JSON 解析；jsonb 主键会按
//    JSON 文本交给 Postgres 解析成对应类型，例如 42 是数字、%2242%22 是字符串 "42"）；
//    没有 :id 时也可以用主键列名的查询参数传入，但id必须存在，要么在路由上，要么在查询参数里。
/**
 * @version 1.0.7
 * 复合键 JSON 直接放路径段里是个可用但脆弱的约定：客户端必须正确 URL 编码 {、"、/ 等字符，部分代理或客户端处理不当时会出问题。
 * 现在复合主键优先走查询参数（约定 1），路径段 JSON 只作为向后兼容保留（约定 2）。
 */
function resolveRowKeyParam(
  primaryKeyColumns: string[],
  id: string | undefined,
  query: Record<string, unknown> = {},
): string | Record<string, unknown> {
  // 单列主键：路径段优先，其次是查询参数里的主键列名
  if (primaryKeyColumns.length === 1) {
    const column = primaryKeyColumns[0];
    if (id !== undefined) return id;

    const fromQuery = readQueryValue(query, column);
    if (fromQuery !== undefined) return fromQuery;

    throw new BadRequestException(
      `Missing primary key value: pass it in the path or as the "${column}" query parameter`,
    );
  }

  // 复合主键：优先按主键列名从查询参数取值（只认主键列名，其余查询参数忽略）
  const hasQueryKey = primaryKeyColumns.some((column) =>
    Object.hasOwn(query, column),
  );
  if (hasQueryKey) {
    const entries: Array<[string, string]> = [];
    for (const column of primaryKeyColumns) {
      const value = readQueryValue(query, column);
      if (value === undefined) {
        throw new BadRequestException(
          `Missing primary key value for column "${column}": provide every primary key column (${primaryKeyColumns.join(', ')}) as a query parameter`,
        );
      }
      entries.push([column, value]);
    }
    // 用 Object.fromEntries 定义自有数据属性，避免列名为 __proto__ 时触发原型 setter
    return Object.fromEntries(entries);
  }

  // 没有查询参数时，兼容旧的“路径段里放 JSON”约定
  if (id === undefined) {
    throw new BadRequestException(
      `Table has a composite primary key (${primaryKeyColumns.join(', ')}); provide row key values as query parameters (one per primary key column) or as a URL-encoded JSON object`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(id);
  } catch {
    throw new BadRequestException(
      'Row key id is not valid JSON; URL-encode it exactly once when embedding it in the path',
    );
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BadRequestException(
      `Table has a composite primary key (${primaryKeyColumns.join(', ')}); provide row key values as a JSON object`,
    );
  }

  const key = parsed as Record<string, unknown>;
  for (const column of primaryKeyColumns) {
    // null 会拼成 `col = NULL`，永远匹配不到行；提前拒绝以免误报 404
    if (key[column] === null) {
      throw new BadRequestException(
        `Primary key column "${column}" must not be null`,
      );
    }
  }

  return key;
}

function buildPrimaryKeyWhere(
  primaryKeyColumns: string[],
  rowKey: string | Record<string, unknown>,
  columnTypes: Map<string, string>,
): SQL {
  if (typeof rowKey === 'string') {
    // 防御性分支：resolveRowKeyParam 保证复合主键一定以对象形式返回，
    // 走到这里说明调用方绕过了那层解析约定。
    if (primaryKeyColumns.length !== 1) {
      throw new BadRequestException(
        `Table has a composite primary key (${primaryKeyColumns.join(', ')}); provide row key values as an object`,
      );
    }

    const column = primaryKeyColumns[0];
    const columnType = columnTypes.get(column);
    if (columnType !== undefined && JSON_COLUMN_TYPES.has(columnType)) {
      // 路径/查询参数传入的是 JSON 文本（如 42、{"a":1}、"42"），直接按 jsonb 解析。
      // 不能走 formatLiteral 的 JSON.stringify，否则数字 42 会变成字符串 "42"，误命中字符串键那一行。
      return sql`${sql.identifier(column)} = ${rowKey}::jsonb`;
    }
    return sql`${sql.identifier(column)} = ${formatLiteral(rowKey, columnType)}`;
  }

  const clauses = primaryKeyColumns.map((column) => {
    if (!Object.hasOwn(rowKey, column)) {
      throw new BadRequestException(
        `Missing primary key column in row key: ${column}`,
      );
    }

    return sql`${sql.identifier(column)} = ${formatLiteral(rowKey[column], columnTypes.get(column))}`;
  });

  return sql.join(clauses, sql` AND `);
}

@Injectable()
export class ProjectApisService {
  constructor(private drizzleService: DrizzleService) {}

  /**
   * @description 所有数据库execute操作的唯一出口：已知客户端输入错误统一转成 4xx，
   * 查询、插入、更新、删除走同一条路径
   */
  private execute<T extends Record<string, unknown>>(query: SQL) {
    return mapDatabaseErrors(() => this.drizzleService.db.execute<T>(query));
  }

  async resolveProjectSchema(
    projectId: string,
    projectSlug: string,
  ): Promise<string> {
    const [project] = await this.drizzleService.db
      .select({ databaseSchema: projects.databaseSchema, slug: projects.slug })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    if (!project) {
      throw new NotFoundException(`Project not found: ${projectId}`);
    }
    if (project.slug !== projectSlug) {
      throw new ForbiddenException(
        `API key does not belong to project: ${projectSlug}`,
      );
    }

    return project.databaseSchema;
  }

  /**
   * @description 获取表的主键列名,分三种情况
   * 1. 单列主键：返回主键列名数组 ['id']
   * 2. 复合主键：返回主键列名数组 ['tenant_id', 'order_id']
   * 3. 无主键：抛出错误400,跳过后续的UPDATE/DELETE操作。
   * @returns 主键列名数组
   */
  private async getPrimaryKeyColumns(
    schema: string,
    tableName: string,
  ): Promise<string[]> {
    const result = await this.execute<{
      column_name: string;
    }>(
      sql`SELECT kcu.column_name
          FROM information_schema.table_constraints tc
          JOIN information_schema.key_column_usage kcu
            ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
          WHERE tc.constraint_type = 'PRIMARY KEY'
            AND tc.table_schema = ${schema}
            AND tc.table_name = ${tableName}
          ORDER BY kcu.ordinal_position ASC`,
    );

    const primaryKeyColumns = result.rows.map((row) => row.column_name);
    if (primaryKeyColumns.length === 0) {
      throw new BadRequestException(`Table "${tableName}" has no primary key`);
    }

    return primaryKeyColumns;
  }

  private async getColumnTypes(
    schema: string,
    tableName: string,
    executor: Pick<DrizzleService['db'], 'execute'> = this.drizzleService.db,
  ): Promise<Map<string, string>> {
    const result = await executor.execute<{
      column_name: string;
      data_type: string;
    }>(
      sql`SELECT column_name, data_type
          FROM information_schema.columns
          WHERE table_schema = ${schema}
            AND table_name = ${tableName}`,
    );

    return new Map(result.rows.map((row) => [row.column_name, row.data_type]));
  }

  async getRows(
    projectId: string,
    projectSlug: string,
    tableName: string,
    rawParams: Record<string, string>,
  ): Promise<TableRows['rows']> {
    assertSafeIdentifier(tableName, 'table name');
    const schema = await this.resolveProjectSchema(projectId, projectSlug);
    const { select, filters, orderBy, limit, offset }: ParsedQuery =
      parseQueryParams(rawParams);

    const columns =
      select.length > 0
        ? sql.join(
            select.map((column) => sql.identifier(column)),
            sql`, `,
          )
        : sql`*`;
    const where = buildWhereClause(filters) ?? sql``;
    const order = orderBy
      ? sql`ORDER BY ${sql.identifier(orderBy.column)} ${sql.raw(orderBy.direction)}`
      : sql``;

    const result = await this.execute<TableRow>(
      sql`SELECT ${columns}
          FROM ${sql.identifier(schema)}.${sql.identifier(tableName)}
          ${where}
          ${order}
          LIMIT ${limit}
          OFFSET ${offset}`,
    );
    return result.rows;
  }

  async insertRow(
    projectId: string,
    projectSlug: string,
    tableName: string,
    body: Record<string, unknown>,
  ): Promise<TableRow> {
    assertSafeIdentifier(tableName, 'table name');
    const schema = await this.resolveProjectSchema(projectId, projectSlug);

    const entries = Object.entries(body);
    if (entries.length === 0) {
      throw new BadRequestException('Request body cannot be empty');
    }

    entries.forEach(([column]) => assertSafeIdentifier(column, 'column name'));

    const columns = sql.join(
      entries.map(([column]) => sql.identifier(column)),
      sql`, `,
    );

    return mapDatabaseErrors(() =>
      this.drizzleService.db.transaction(async (tx) => {
        // 在同一事务内先锁表再查列类型、最后 INSERT，避免并发 DDL 在中间把表替换成同名新表。
        // ROW SHARE 与常规 DML（ROW EXCLUSIVE）兼容，只与 DROP/RENAME 等 ACCESS EXCLUSIVE DDL 互斥。
        await tx.execute(
          sql`LOCK TABLE ${sql.identifier(schema)}.${sql.identifier(tableName)} IN ROW SHARE MODE`,
        );
        const columnTypes = await this.getColumnTypes(schema, tableName, tx);
        const values = sql.join(
          entries.map(([column, value]) =>
            formatLiteral(value, columnTypes.get(column)),
          ),
          sql`, `,
        );

        const result = await tx.execute<TableRow>(
          sql`INSERT INTO ${sql.identifier(schema)}.${sql.identifier(tableName)} (${columns})
              VALUES (${values})
              RETURNING *`,
        );
        return result.rows[0];
      }),
    );
  }

  async updateRow(
    projectId: string,
    projectSlug: string,
    tableName: string,
    rowKey: string | undefined,
    body: Record<string, unknown>,
    query: Record<string, unknown> = {},
  ): Promise<TableRow> {
    assertSafeIdentifier(tableName, 'table name');
    const schema = await this.resolveProjectSchema(projectId, projectSlug);
    const primaryKeyColumns = await this.getPrimaryKeyColumns(
      schema,
      tableName,
    );
    const resolvedRowKey = resolveRowKeyParam(primaryKeyColumns, rowKey, query);
    const columnTypes = await this.getColumnTypes(schema, tableName);

    const entries = Object.entries(body);
    if (entries.length === 0) {
      throw new BadRequestException('Request body cannot be empty');
    }

    entries.forEach(([column]) => assertSafeIdentifier(column, 'column name'));

    const setClauses = sql.join(
      entries.map(
        ([column, value]) =>
          sql`${sql.identifier(column)} = ${formatLiteral(value, columnTypes.get(column))}`,
      ),
      sql`, `,
    );

    const result = await this.execute<TableRow>(
      sql`UPDATE ${sql.identifier(schema)}.${sql.identifier(tableName)}
          SET ${setClauses}
          WHERE ${buildPrimaryKeyWhere(primaryKeyColumns, resolvedRowKey, columnTypes)}
          RETURNING *`,
    );
    if (!result.rows[0]) throw new NotFoundException('Row not found');
    return result.rows[0];
  }

  async deleteRow(
    projectId: string,
    projectSlug: string,
    tableName: string,
    rowKey: string | undefined,
    query: Record<string, unknown> = {},
  ): Promise<TableRow> {
    assertSafeIdentifier(tableName, 'table name');
    const schema = await this.resolveProjectSchema(projectId, projectSlug);
    const primaryKeyColumns = await this.getPrimaryKeyColumns(
      schema,
      tableName,
    );
    const resolvedRowKey = resolveRowKeyParam(primaryKeyColumns, rowKey, query);
    const columnTypes = await this.getColumnTypes(schema, tableName);

    const result = await this.execute<TableRow>(
      sql`DELETE FROM ${sql.identifier(schema)}.${sql.identifier(tableName)}
          WHERE ${buildPrimaryKeyWhere(primaryKeyColumns, resolvedRowKey, columnTypes)}
          RETURNING *`,
    );
    if (!result.rows[0]) throw new NotFoundException('Row not found');
    return result.rows[0];
  }
}
