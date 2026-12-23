import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TableRows } from '@fmbase/types';
import { eq, sql, type SQL } from 'drizzle-orm';
import { DrizzleService } from '../db/drizzle.service.js';
import { projects } from '../db/schema/projects.js';
import {
  buildWhereClause,
  parseQueryParams,
  type ParsedQuery,
} from './query-parser.js';

// tips: 后续接入 Controller 时需要注意：若路由只提供一个 :rowId 字符串，那么对复合主键表只能拒绝删除和更新；若要支持复合主键，Controller 需要从 query、body 或编码后的路径参数中取出完整的主键对象，再把该对象传给 updateRow 和 deleteRow。

const MAX_IDENTIFIER_LENGTH = 63;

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

function formatLiteral(value: unknown): SQL {
  if (value === null || value === undefined) return sql`NULL`;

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

function buildPrimaryKeyWhere(
  primaryKeyColumns: string[],
  rowKey: string | Record<string, unknown>,
): SQL {
  if (typeof rowKey === 'string') {
    if (primaryKeyColumns.length !== 1) {
      throw new BadRequestException(
        `Table has a composite primary key (${primaryKeyColumns.join(', ')}); provide row key values as an object`,
      );
    }

    return sql`${sql.identifier(primaryKeyColumns[0])} = ${formatLiteral(rowKey)}`;
  }

  const clauses = primaryKeyColumns.map((column) => {
    if (!Object.hasOwn(rowKey, column)) {
      throw new BadRequestException(
        `Missing primary key column in row key: ${column}`,
      );
    }

    return sql`${sql.identifier(column)} = ${formatLiteral(rowKey[column])}`;
  });

  return sql.join(clauses, sql` AND `);
}

@Injectable()
export class ProjectApisService {
  constructor(private drizzleService: DrizzleService) {}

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

  private async getPrimaryKeyColumns(
    schema: string,
    tableName: string,
  ): Promise<string[]> {
    const result = await this.drizzleService.db.execute<{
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

    const result = await this.drizzleService.db.execute<TableRow>(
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
    const values = sql.join(
      entries.map(([, value]) => formatLiteral(value)),
      sql`, `,
    );

    const result = await this.drizzleService.db.execute<TableRow>(
      sql`INSERT INTO ${sql.identifier(schema)}.${sql.identifier(tableName)} (${columns})
          VALUES (${values})
          RETURNING *`,
    );
    return result.rows[0];
  }

  async updateRow(
    projectId: string,
    projectSlug: string,
    tableName: string,
    rowKey: string | Record<string, unknown>,
    body: Record<string, unknown>,
  ): Promise<TableRow> {
    assertSafeIdentifier(tableName, 'table name');
    const schema = await this.resolveProjectSchema(projectId, projectSlug);
    const primaryKeyColumns = await this.getPrimaryKeyColumns(
      schema,
      tableName,
    );

    const entries = Object.entries(body);
    if (entries.length === 0) {
      throw new BadRequestException('Request body cannot be empty');
    }

    entries.forEach(([column]) => assertSafeIdentifier(column, 'column name'));

    const setClauses = sql.join(
      entries.map(
        ([column, value]) =>
          sql`${sql.identifier(column)} = ${formatLiteral(value)}`,
      ),
      sql`, `,
    );

    const result = await this.drizzleService.db.execute<TableRow>(
      sql`UPDATE ${sql.identifier(schema)}.${sql.identifier(tableName)}
          SET ${setClauses}
          WHERE ${buildPrimaryKeyWhere(primaryKeyColumns, rowKey)}
          RETURNING *`,
    );
    if (!result.rows[0]) throw new NotFoundException('Row not found');
    return result.rows[0];
  }

  async deleteRow(
    projectId: string,
    projectSlug: string,
    tableName: string,
    rowKey: string | Record<string, unknown>,
  ): Promise<TableRow> {
    assertSafeIdentifier(tableName, 'table name');
    const schema = await this.resolveProjectSchema(projectId, projectSlug);
    const primaryKeyColumns = await this.getPrimaryKeyColumns(
      schema,
      tableName,
    );

    const result = await this.drizzleService.db.execute<TableRow>(
      sql`DELETE FROM ${sql.identifier(schema)}.${sql.identifier(tableName)}
          WHERE ${buildPrimaryKeyWhere(primaryKeyColumns, rowKey)}
          RETURNING *`,
    );
    if (!result.rows[0]) throw new NotFoundException('Row not found');
    return result.rows[0];
  }
}
