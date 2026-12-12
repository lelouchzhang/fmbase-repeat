import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, sql, type SQL } from 'drizzle-orm';

import { DrizzleService } from '../db/drizzle.service.js';
import type {
  ColumnDefinition,
  DataTypes,
  TableDefinition,
  TableRows,
} from '@fmbase/types';
import { projects } from '../db/schema/projects.js';
import { organizations } from '../db/schema/organizations.js';
import { CreateTableDto } from './dto/table-editor.dto.js';
import { AddColumnDto } from './dto/alter-table.dto.js';

const PG_TYPE_TO_DATA_TYPE: Record<string, DataTypes> = {
  text: 'text',
  'character varying': 'text',
  integer: 'integer',
  bigint: 'bigint',
  boolean: 'boolean',
  'timestamp with time zone': 'timestamp',
  'timestamp without time zone': 'timestamp',
  uuid: 'uuid',
  jsonb: 'jsonb',
  numeric: 'numeric',
};

const DATA_TYPE_TO_PG_TYPE = {
  text: 'TEXT',
  integer: 'INTEGER',
  bigint: 'BIGINT',
  boolean: 'BOOLEAN',
  timestamp: 'TIMESTAMPTZ',
  uuid: 'UUID',
  jsonb: 'JSONB',
  numeric: 'NUMERIC',
} satisfies Record<DataTypes, string>;

/** 允许原样透传的默认值函数白名单 */
const DEFAULT_FUNCTIONS = /^(now\(\)|gen_random_uuid\(\)|current_timestamp)$/i;

const DEFAULT_ROWS_LIMIT = 100;
const MAX_ROWS_LIMIT = 1000;

@Injectable()
export class TableEditorService {
  constructor(private drizzleService: DrizzleService) {}

  // utils
  /**
   * @description sql.identifier 只负责加引号，不防注入，
   * 所以所有来自请求的标识符都要先过这一关
   */
  private assertSafeIdentifier(name: string, label: string): void {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
      throw new BadRequestException(`Invalid ${label}: ${name}`);
    }
  }

  private mapPgTypeToDataType(pgType: string): DataTypes {
    return PG_TYPE_TO_DATA_TYPE[pgType] ?? 'text';
  }

  private mapDataTypeToPgType(type: DataTypes): string {
    return DATA_TYPE_TO_PG_TYPE[type];
  }

  private quoteLiteral(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  /**
   * @description DDL（CREATE TABLE / ALTER TABLE）属于 utility statement，
   * PostgreSQL 不接受占位参数，所以默认值只能内联成字面量；
   * 因此这里对每种类型做白名单校验，避免 defaultValue 变成注入入口
   */
  private formatDefaultValue(value: string, type: DataTypes): string {
    const trimmed = value.trim();
    if (!trimmed) return '';

    if (DEFAULT_FUNCTIONS.test(trimmed)) return trimmed;

    switch (type) {
      case 'boolean':
        if (!/^(true|false)$/i.test(trimmed)) {
          throw new BadRequestException(`Invalid boolean default: ${trimmed}`);
        }
        return trimmed;
      case 'integer':
      case 'bigint':
        if (!/^-?\d+$/.test(trimmed)) {
          throw new BadRequestException(`Invalid ${type} default: ${trimmed}`);
        }
        return trimmed;
      case 'numeric':
        if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
          throw new BadRequestException(`Invalid numeric default: ${trimmed}`);
        }
        return trimmed;
      case 'jsonb':
        return `${this.quoteLiteral(trimmed)}::jsonb`;
      default:
        return this.quoteLiteral(trimmed);
    }
  }

  /**
   * @description PG中，database > schema > table> column > index > constraint(约束)
   * 是其余公开方法的起点。
   * @returns {Promise<string>} databaseSchema
   * 相当于project的命名空间，每个组织的每个project只有最多一个databaseSchema，其中又存放着多个table。
   */
  private async getProjectDatabaseSchema(
    orgSlug: string,
    projectSlug: string,
  ): Promise<string> {
    const [row] = await this.drizzleService.db
      .select({ databaseSchema: projects.databaseSchema })
      .from(projects)
      .innerJoin(organizations, eq(projects.organizationId, organizations.id))
      .where(
        and(eq(projects.slug, projectSlug), eq(organizations.slug, orgSlug)),
      )
      .limit(1);
    if (!row) {
      throw new NotFoundException(
        `Project ${orgSlug}/${projectSlug} not found`,
      );
    }
    return row.databaseSchema;
  }

  private isMissingTableError(err: unknown): boolean {
    const code =
      err &&
      typeof err === 'object' &&
      'cause' in err &&
      err.cause &&
      typeof err.cause === 'object' &&
      'code' in err.cause
        ? String(err.cause.code)
        : null;

    return code === '42P01';
  }

  /**
   * @description controller 里只做了 parseInt，非法入参会变成 NaN 并被拼进 SQL；
   * 这里做二次校验，limit 超过上限时收敛到 MAX_ROWS_LIMIT，避免一次拉爆内存
   */
  private normalizePagination(
    limit: number,
    offset: number,
  ): { limit: number; offset: number } {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new BadRequestException(`Invalid limit: ${limit}`);
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw new BadRequestException(`Invalid offset: ${offset}`);
    }

    return { limit: Math.min(limit, MAX_ROWS_LIMIT), offset };
  }

  /**
   * QueryResult 对象，结构大致是 { rows, rowCount, fields, command }
   * @returns {Array<string>} 本schema下的所有真表的table_name
   */
  async getTables(orgSlug: string, projectSlug: string): Promise<string[]> {
    const databaseSchema = await this.getProjectDatabaseSchema(
      orgSlug,
      projectSlug,
    );

    const result = await this.drizzleService.db.execute<{ table_name: string }>(
      sql`SELECT table_name
          FROM information_schema.tables
          WHERE table_schema = ${databaseSchema}
            AND table_type = 'BASE TABLE'
          ORDER BY table_name ASC`,
    );

    return result.rows.map((r) => r.table_name);
  }

  async getTableInfo(
    orgSlug: string,
    projectSlug: string,
    tableName: string,
  ): Promise<TableDefinition> {
    this.assertSafeIdentifier(tableName, 'table name');
    const databaseSchema = await this.getProjectDatabaseSchema(
      orgSlug,
      projectSlug,
    );

    /**
     * @description 列 / 主键 / 外键分别来自三张 information_schema 视图，
     * 放进同一个 repeatable read 事务，避免读取期间被并发 DDL 改结构，拼出前后不一致的 TableDefinition
     */
    return this.drizzleService.db.transaction(
      async (tx) => {
        const columnsResult = await tx.execute<{
          column_name: string;
          data_type: string;
          is_nullable: string;
          column_default: string | null;
        }>(
          sql`SELECT column_name, data_type, is_nullable, column_default
              FROM information_schema.columns
              WHERE table_schema = ${databaseSchema}
                AND table_name = ${tableName}
              ORDER BY ordinal_position ASC`,
        );

        const primaryKeyResult = await tx.execute<{ column_name: string }>(
          sql`SELECT kcu.column_name
              FROM information_schema.table_constraints tc
              JOIN information_schema.key_column_usage kcu
                ON tc.constraint_name = kcu.constraint_name
                AND tc.table_schema = kcu.table_schema
              WHERE tc.constraint_type = 'PRIMARY KEY'
                AND tc.table_schema = ${databaseSchema}
                AND tc.table_name = ${tableName}`,
        );

        const foreignKeyResult = await tx.execute<{
          column_name: string;
          foreign_table_name: string;
          foreign_column_name: string;
        }>(
          sql`SELECT
                kcu.column_name,
                ccu.table_name AS foreign_table_name,
                ccu.column_name AS foreign_column_name
              FROM information_schema.table_constraints tc
              JOIN information_schema.key_column_usage kcu
                ON tc.constraint_name = kcu.constraint_name
                AND tc.table_schema = kcu.table_schema
              JOIN information_schema.constraint_column_usage ccu
                ON ccu.constraint_name = tc.constraint_name
                AND ccu.table_schema = tc.table_schema
              WHERE tc.constraint_type = 'FOREIGN KEY'
                AND tc.table_schema = ${databaseSchema}
                AND tc.table_name = ${tableName}`,
        );

        // 遍历主键查询结果，提取主键列名
        const primaryKeyColumns = new Set(
          primaryKeyResult.rows.map((row) => row.column_name),
        );
        // 遍历外键查询结果，提取外键列名和外键列对应的目标表和列名
        const foreignKeyByColumn = new Map(
          foreignKeyResult.rows.map((row) => [
            row.column_name,
            { table: row.foreign_table_name, column: row.foreign_column_name },
          ]),
        );

        /**
         * 遍历列定义行，把每一行映射成 ColumnDefinition。在这里对每一列做了三次查表
         */
        const columns: ColumnDefinition[] = columnsResult.rows.map((col) => ({
          name: col.column_name,
          type: this.mapPgTypeToDataType(col.data_type),
          isNullable: col.is_nullable === 'YES',
          isPrimaryKey: primaryKeyColumns.has(col.column_name), // 只需判断当前列是否在PK Set中
          defaultValue: col.column_default,
          foreignKey: foreignKeyByColumn.get(col.column_name) ?? null, // 查询foreignKeyByColumn，需要填入外键的目标表和列名
        }));

        if (columns.length === 0) {
          throw new NotFoundException(`Table "${tableName}" not found`);
        }

        return { name: tableName, columns };
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  // Get table rows
  async getTableRows(
    orgSlug: string,
    projectSlug: string,
    tableName: string,
    limit = DEFAULT_ROWS_LIMIT,
    offset = 0,
  ): Promise<TableRows> {
    this.assertSafeIdentifier(tableName, 'table name');
    const { limit: safeLimit, offset: safeOffset } = this.normalizePagination(
      limit,
      offset,
    );
    const databaseSchema = await this.getProjectDatabaseSchema(
      orgSlug,
      projectSlug,
    );

    try {
      /**
       * @description 分页数据与总数必须来自同一快照，
       * 否则翻页时会出现 count 与 rows 对不上的情况；
       * 同一事务内只有一个连接，所以两条查询顺序执行而不是 Promise.all
       */
      return await this.drizzleService.db.transaction(
        async (tx) => {
          const columnsResult = await tx.execute<{
            column_name: string;
            is_primary_key: boolean;
          }>(
            sql`SELECT c.column_name,
                  EXISTS (
                    SELECT 1
                    FROM information_schema.table_constraints tc
                    JOIN information_schema.key_column_usage kcu
                      ON tc.constraint_name = kcu.constraint_name
                      AND tc.table_schema = kcu.table_schema
                    WHERE tc.constraint_type = 'PRIMARY KEY'
                      AND tc.table_schema = c.table_schema
                      AND tc.table_name = c.table_name
                      AND kcu.column_name = c.column_name
                  ) AS is_primary_key
                FROM information_schema.columns c
                WHERE c.table_schema = ${databaseSchema}
                  AND c.table_name = ${tableName}
                ORDER BY c.ordinal_position ASC`,
          );

          if (columnsResult.rows.length === 0) {
            throw new NotFoundException(`Table "${tableName}" not found`);
          }

          /**
           * @description 没有 ORDER BY 的 LIMIT/OFFSET 不保证顺序，
           * 翻页时会重复或漏行；优先按主键排序，无主键时退化为按全部列排序
           */
          const primaryKeyColumns = columnsResult.rows
            .filter((col) => col.is_primary_key)
            .map((col) => col.column_name);
          const orderColumns =
            primaryKeyColumns.length > 0
              ? primaryKeyColumns
              : columnsResult.rows.map((col) => col.column_name);

          const rowsResult = await tx.execute<Record<string, unknown>>(
            sql`SELECT * FROM ${sql.identifier(databaseSchema)}.${sql.identifier(tableName)}
                ORDER BY ${sql.join(
                  orderColumns.map((column) => sql.identifier(column)),
                  sql`, `,
                )}
                LIMIT ${safeLimit} OFFSET ${safeOffset}`,
          );

          const countResult = await tx.execute<{ count: string }>(
            sql`SELECT COUNT(*) AS count
                FROM ${sql.identifier(databaseSchema)}.${sql.identifier(tableName)}`,
          );

          return {
            rows: rowsResult.rows,
            count: parseInt(countResult.rows[0]?.count ?? '0', 10),
          };
        },
        { isolationLevel: 'repeatable read' },
      );
    } catch (err) {
      if (this.isMissingTableError(err)) {
        throw new NotFoundException(`Table "${tableName}" not found`);
      }
      throw err;
    }
  }

  // Create table
  async createTable(
    orgSlug: string,
    projectSlug: string,
    dto: CreateTableDto,
  ): Promise<void> {
    this.assertSafeIdentifier(dto.name, 'table name');
    const databaseSchema = await this.getProjectDatabaseSchema(
      orgSlug,
      projectSlug,
    );

    const primaryKeyColumns = dto.columns.filter(
      (column) => column.isPrimaryKey,
    );

    const columnDefinitions = dto.columns.map((column) => {
      this.assertSafeIdentifier(column.name, 'column name');

      if (column.foreignKeyTable) {
        this.assertSafeIdentifier(column.foreignKeyTable, 'foreign key table');
      }
      if (column.foreignKeyColumn) {
        this.assertSafeIdentifier(
          column.foreignKeyColumn,
          'foreign key column',
        );
      }

      const parts: SQL[] = [
        sql`${sql.identifier(column.name)} ${sql.raw(this.mapDataTypeToPgType(column.type))}`,
      ];

      if (
        column.isPrimaryKey &&
        column.type === 'bigint' &&
        !column.defaultValue
      ) {
        parts.push(sql`GENERATED ALWAYS AS IDENTITY`);
      }
      if (column.isPrimaryKey && primaryKeyColumns.length === 1) {
        parts.push(sql`PRIMARY KEY`);
      }
      if (!column.isNullable && !column.isPrimaryKey) {
        parts.push(sql`NOT NULL`);
      }
      if (column.defaultValue) {
        const defaultValue = this.formatDefaultValue(
          column.defaultValue,
          column.type,
        );
        if (defaultValue) parts.push(sql`DEFAULT ${sql.raw(defaultValue)}`);
      }

      return sql.join(parts, sql` `);
    });

    const tableConstraints: SQL[] = [];

    if (primaryKeyColumns.length > 1) {
      tableConstraints.push(
        sql`PRIMARY KEY (${sql.join(
          primaryKeyColumns.map((column) => sql.identifier(column.name)),
          sql`, `,
        )})`,
      );
    }

    const foreignKeyConstraints = dto.columns.flatMap((column) =>
      column.foreignKeyTable && column.foreignKeyColumn
        ? [
            sql`FOREIGN KEY (${sql.identifier(column.name)})
                REFERENCES ${sql.identifier(databaseSchema)}.${sql.identifier(column.foreignKeyTable)} (${sql.identifier(column.foreignKeyColumn)})`,
          ]
        : [],
    );

    await this.drizzleService.db.execute(
      sql`CREATE TABLE ${sql.identifier(databaseSchema)}.${sql.identifier(dto.name)} (${sql.join(
        [...columnDefinitions, ...tableConstraints, ...foreignKeyConstraints],
        sql`, `,
      )})`,
    );
  }

  // Delete table
  async deleteTable(
    orgSlug: string,
    projectSlug: string,
    tableName: string,
  ): Promise<void> {
    this.assertSafeIdentifier(tableName, 'table name');
    const databaseSchema = await this.getProjectDatabaseSchema(
      orgSlug,
      projectSlug,
    );
    await this.drizzleService.db.execute(
      sql`DROP TABLE IF EXISTS ${sql.identifier(databaseSchema)}.${sql.identifier(tableName)}`,
    );
  }

  // Add column
  async addColumn(
    orgSlug: string,
    projectSlug: string,
    tableName: string,
    dto: AddColumnDto,
  ): Promise<void> {
    this.assertSafeIdentifier(tableName, 'table name');
    this.assertSafeIdentifier(dto.name, 'column name');
    const databaseSchema = await this.getProjectDatabaseSchema(
      orgSlug,
      projectSlug,
    );

    const parts: SQL[] = [
      sql`${sql.identifier(dto.name)} ${sql.raw(this.mapDataTypeToPgType(dto.type))}`,
    ];

    if (dto.defaultValue) {
      const defaultValue = this.formatDefaultValue(dto.defaultValue, dto.type);
      if (defaultValue) parts.push(sql`DEFAULT ${sql.raw(defaultValue)}`);
    }

    await this.drizzleService.db.execute(
      sql`ALTER TABLE ${sql.identifier(databaseSchema)}.${sql.identifier(tableName)}
          ADD COLUMN ${sql.join(parts, sql` `)}`,
    );
  }

  // Drop column
  async dropColumn(
    orgSlug: string,
    projectSlug: string,
    tableName: string,
    columnName: string,
  ): Promise<void> {
    this.assertSafeIdentifier(tableName, 'table name');
    this.assertSafeIdentifier(columnName, 'column name');
    const databaseSchema = await this.getProjectDatabaseSchema(
      orgSlug,
      projectSlug,
    );
    await this.drizzleService.db.execute(
      sql`ALTER TABLE ${sql.identifier(databaseSchema)}.${sql.identifier(tableName)}
          DROP COLUMN ${sql.identifier(columnName)}`,
    );
  }

  // Update row
  async updateRow(
    orgSlug: string,
    projectSlug: string,
    tableName: string,
    primaryKeyColumn: string,
    primaryKeyValue: string,
    updates: Record<string, unknown>,
  ): Promise<void> {
    this.assertSafeIdentifier(tableName, 'table name');
    this.assertSafeIdentifier(primaryKeyColumn, 'primary key column');
    const updateEntries = Object.entries(updates);
    updateEntries.forEach(([column]) =>
      this.assertSafeIdentifier(column, 'column name'),
    );
    if (updateEntries.length === 0) {
      throw new BadRequestException('No columns to update');
    }

    const databaseSchema = await this.getProjectDatabaseSchema(
      orgSlug,
      projectSlug,
    );

    const setFragments = updateEntries.map(
      ([column, value]) => sql`${sql.identifier(column)} = ${value}`,
    );

    /**
     * @description 主键校验与 UPDATE 放在同一事务里，
     * 只有真正命中一行才提交；命中 0 行说明记录不存在，命中多行说明该列不是唯一主键，
     * 两种情况都抛错让事务回滚，避免静默改错数据
     */
    await this.drizzleService.db.transaction(async (tx) => {
      const primaryKeyResult = await tx.execute<{ column_name: string }>(
        sql`SELECT kcu.column_name
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
              ON tc.constraint_name = kcu.constraint_name
              AND tc.table_schema = kcu.table_schema
            WHERE tc.constraint_type = 'PRIMARY KEY'
              AND tc.table_schema = ${databaseSchema}
              AND tc.table_name = ${tableName}`,
      );

      const primaryKeyColumns = new Set(
        primaryKeyResult.rows.map((row) => row.column_name),
      );
      if (!primaryKeyColumns.has(primaryKeyColumn)) {
        throw new BadRequestException(
          `Column "${primaryKeyColumn}" is not a primary key of table "${tableName}"`,
        );
      }

      const result = await tx.execute(
        sql`UPDATE ${sql.identifier(databaseSchema)}.${sql.identifier(tableName)}
            SET ${sql.join(setFragments, sql`, `)}
            WHERE ${sql.identifier(primaryKeyColumn)} = ${primaryKeyValue}`,
      );

      const updatedRows = result.rowCount ?? 0;
      if (updatedRows === 0) {
        throw new NotFoundException(
          `Row with ${primaryKeyColumn} = ${primaryKeyValue} not found in table "${tableName}"`,
        );
      }
      if (updatedRows > 1) {
        throw new BadRequestException(
          `Expected to update 1 row but updated ${updatedRows} rows`,
        );
      }
    });
  }
}
