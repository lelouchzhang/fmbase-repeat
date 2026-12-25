import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { vi } from 'vitest';
import { DrizzleService } from '../db/drizzle.service.js';
import { ProjectApisService } from './project-apis.service.js';

const PROJECT_ID = 'project-id';
const PROJECT_SLUG = 'project-slug';
const TABLE = 'todos';

function createService(execute: ReturnType<typeof vi.fn>) {
  const db = {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [
            { databaseSchema: 'project_schema', slug: PROJECT_SLUG },
          ],
        }),
      }),
    }),
    execute,
    transaction: (
      run: (tx: { execute: typeof execute }) => Promise<unknown>,
    ) => run({ execute }),
  };

  return new ProjectApisService({ db } as unknown as DrizzleService);
}

function pgError(code: string) {
  return Object.assign(new Error(`postgres error ${code}`), { code });
}

const PRIMARY_KEY_ROWS = [{ column_name: 'id' }];
const COLUMN_TYPE_ROWS = [{ column_name: 'id', data_type: 'text' }];

const COMPOSITE_PRIMARY_KEY_ROWS = [
  { column_name: 'tenant_id' },
  { column_name: 'order_id' },
];
const COMPOSITE_COLUMN_TYPE_ROWS = [
  { column_name: 'tenant_id', data_type: 'integer' },
  { column_name: 'order_id', data_type: 'bigint' },
];

// 用 PgDialect 把 drizzle 的 SQL 对象渲染成最终 SQL 文本与参数，便于断言 WHERE 条件
const dialect = new PgDialect();

function renderedSql(
  execute: ReturnType<typeof vi.fn>,
  callIndex: number,
): { sql: string; params: unknown[] } {
  const call = execute.mock.calls[callIndex];
  if (!call) {
    throw new Error(`execute was not called at index ${callIndex}`);
  }
  return dialect.sqlToQuery(call[0] as SQL);
}

describe('ProjectApisService SQLSTATE mapping', () => {
  it('maps 22P02 in getRows to BadRequestException', async () => {
    const execute = vi.fn().mockRejectedValueOnce(pgError('22P02'));
    const service = createService(execute);

    await expect(
      service.getRows(PROJECT_ID, PROJECT_SLUG, TABLE, { id: 'eq.abc' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps 22P02 in insertRow to BadRequestException', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: COLUMN_TYPE_ROWS })
      .mockRejectedValueOnce(pgError('22P02'));
    const service = createService(execute);

    await expect(
      service.insertRow(PROJECT_ID, PROJECT_SLUG, TABLE, { id: 'abc' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps 22P02 in updateRow to BadRequestException', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: PRIMARY_KEY_ROWS })
      .mockResolvedValueOnce({ rows: COLUMN_TYPE_ROWS })
      .mockRejectedValueOnce(pgError('22P02'));
    const service = createService(execute);

    await expect(
      service.updateRow(PROJECT_ID, PROJECT_SLUG, TABLE, '1', { id: 'abc' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps 22P02 in deleteRow to BadRequestException', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: PRIMARY_KEY_ROWS })
      .mockResolvedValueOnce({ rows: COLUMN_TYPE_ROWS })
      .mockRejectedValueOnce(pgError('22P02'));
    const service = createService(execute);

    await expect(
      service.deleteRow(PROJECT_ID, PROJECT_SLUG, TABLE, '1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps a drizzle-wrapped error (code on cause) to BadRequestException', async () => {
    const execute = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('Failed query'), {
          cause: pgError('22P02'),
        }),
      );
    const service = createService(execute);

    await expect(
      service.getRows(PROJECT_ID, PROJECT_SLUG, TABLE, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps 42P01 to NotFoundException', async () => {
    const execute = vi.fn().mockRejectedValueOnce(pgError('42P01'));
    const service = createService(execute);

    await expect(
      service.getRows(PROJECT_ID, PROJECT_SLUG, TABLE, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('leaves unknown SQLSTATEs untouched (stays a 500)', async () => {
    const error = pgError('57P01');
    const execute = vi.fn().mockRejectedValueOnce(error);
    const service = createService(execute);

    await expect(
      service.getRows(PROJECT_ID, PROJECT_SLUG, TABLE, {}),
    ).rejects.toBe(error);
  });
});

describe('ProjectApisService row key resolution', () => {
  it('builds a composite primary key WHERE clause from query parameters', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: COMPOSITE_PRIMARY_KEY_ROWS })
      .mockResolvedValueOnce({ rows: COMPOSITE_COLUMN_TYPE_ROWS })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] });
    const service = createService(execute);

    await service.updateRow(
      PROJECT_ID,
      PROJECT_SLUG,
      TABLE,
      undefined,
      { status: 'done' },
      { tenant_id: '7', order_id: '100' },
    );

    const { sql, params } = renderedSql(execute, 2);
    expect(sql).toContain('"tenant_id" = $2');
    expect(sql).toContain('"order_id" = $3');
    // 查询参数里的值是字符串，交给 PostgreSQL 按列类型隐式转换
    expect(params).toEqual(['done', '7', '100']);
  });

  it('rejects a composite key that misses a primary key column', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: COMPOSITE_PRIMARY_KEY_ROWS });
    const service = createService(execute);

    await expect(
      service.updateRow(
        PROJECT_ID,
        PROJECT_SLUG,
        TABLE,
        undefined,
        { status: 'done' },
        { tenant_id: '7' },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    // 主键不完整时不应该发出 UPDATE
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('points the client at query parameters when a composite key is missing', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: COMPOSITE_PRIMARY_KEY_ROWS });
    const service = createService(execute);

    await expect(
      service.deleteRow(PROJECT_ID, PROJECT_SLUG, TABLE, undefined),
    ).rejects.toThrow(/query parameters/);
  });

  it('still accepts the legacy URL-encoded JSON row key for composite keys', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: COMPOSITE_PRIMARY_KEY_ROWS })
      .mockResolvedValueOnce({ rows: COMPOSITE_COLUMN_TYPE_ROWS })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] });
    const service = createService(execute);

    await service.updateRow(
      PROJECT_ID,
      PROJECT_SLUG,
      TABLE,
      JSON.stringify({ tenant_id: 7, order_id: 100 }),
      { status: 'done' },
    );

    const { sql, params } = renderedSql(execute, 2);
    expect(sql).toContain('"tenant_id" = $2');
    // JSON 里的数字保持数字类型
    expect(params).toEqual(['done', 7, 100]);
  });

  it('reports a malformed JSON row key separately from a non-object one', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: COMPOSITE_PRIMARY_KEY_ROWS });
    const service = createService(execute);

    await expect(
      service.updateRow(PROJECT_ID, PROJECT_SLUG, TABLE, 'not-json', {
        status: 'done',
      }),
    ).rejects.toThrow(/not valid JSON/);
  });

  it('rejects a null primary key value in the legacy JSON row key', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: COMPOSITE_PRIMARY_KEY_ROWS });
    const service = createService(execute);

    await expect(
      service.deleteRow(
        PROJECT_ID,
        PROJECT_SLUG,
        TABLE,
        JSON.stringify({ tenant_id: null, order_id: 100 }),
      ),
    ).rejects.toThrow(/must not be null/);
  });

  it('prefers the path id for a single-column primary key', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: PRIMARY_KEY_ROWS })
      .mockResolvedValueOnce({ rows: COLUMN_TYPE_ROWS })
      .mockResolvedValueOnce({ rows: [{ id: 'abc' }] });
    const service = createService(execute);

    await service.updateRow(
      PROJECT_ID,
      PROJECT_SLUG,
      TABLE,
      'abc',
      { name: 'x' },
      { id: 'ignored' },
    );

    const { params } = renderedSql(execute, 2);
    expect(params).toEqual(['x', 'abc']);
  });

  it('accepts a single-column primary key from the query parameters', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: PRIMARY_KEY_ROWS })
      .mockResolvedValueOnce({ rows: COLUMN_TYPE_ROWS })
      .mockResolvedValueOnce({ rows: [{ id: 'abc' }] });
    const service = createService(execute);

    await service.updateRow(
      PROJECT_ID,
      PROJECT_SLUG,
      TABLE,
      undefined,
      { name: 'x' },
      { id: 'abc' },
    );

    const { params } = renderedSql(execute, 2);
    expect(params).toEqual(['x', 'abc']);
  });

  it('rejects a duplicated query parameter for a primary key column', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: PRIMARY_KEY_ROWS });
    const service = createService(execute);

    await expect(
      service.updateRow(PROJECT_ID, PROJECT_SLUG, TABLE, undefined, {
        name: 'x',
      }, { id: ['a', 'b'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('deletes a composite row using query parameters', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: COMPOSITE_PRIMARY_KEY_ROWS })
      .mockResolvedValueOnce({ rows: COMPOSITE_COLUMN_TYPE_ROWS })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] });
    const service = createService(execute);

    await service.deleteRow(PROJECT_ID, PROJECT_SLUG, TABLE, undefined, {
      tenant_id: '7',
      order_id: '100',
    });

    const { sql, params } = renderedSql(execute, 2);
    expect(sql).toContain('"tenant_id" = $1');
    expect(sql).toContain('"order_id" = $2');
    expect(params).toEqual(['7', '100']);
  });

  it('supports a __proto__ primary key column from query parameters', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [{ column_name: '__proto__' }, { column_name: 'tenant_id' }],
      })
      .mockResolvedValueOnce({
        rows: [
          { column_name: '__proto__', data_type: 'text' },
          { column_name: 'tenant_id', data_type: 'text' },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] });
    const service = createService(execute);
    const query = { ['__proto__']: 'proto-val', tenant_id: '7' };

    await service.deleteRow(PROJECT_ID, PROJECT_SLUG, TABLE, undefined, query);

    const { sql, params } = renderedSql(execute, 2);
    expect(sql).toContain('"__proto__" = $1');
    expect(sql).toContain('"tenant_id" = $2');
    expect(params).toEqual(['proto-val', '7']);
  });
});

describe('ProjectApisService jsonb primary keys', () => {
  const JSONB_PK_COLUMN_ROWS = [{ column_name: 'id', data_type: 'jsonb' }];

  it('compares a single-column jsonb key by its JSON value, not a JSON string', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: PRIMARY_KEY_ROWS })
      .mockResolvedValueOnce({ rows: JSONB_PK_COLUMN_ROWS })
      .mockResolvedValueOnce({ rows: [{ id: 42 }] });
    const service = createService(execute);

    await service.updateRow(PROJECT_ID, PROJECT_SLUG, TABLE, '42', {
      name: 'x',
    });

    const { sql, params } = renderedSql(execute, 2);
    expect(sql).toContain('"id" = $2::jsonb');
    expect(params).toEqual(['x', '42']);
  });

  it('distinguishes a quoted JSON string key from a JSON number key on delete', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: PRIMARY_KEY_ROWS })
      .mockResolvedValueOnce({ rows: JSONB_PK_COLUMN_ROWS })
      .mockResolvedValueOnce({ rows: [{ id: '42' }] });
    const service = createService(execute);

    await service.deleteRow(PROJECT_ID, PROJECT_SLUG, TABLE, undefined, {
      id: '"42"',
    });

    const { sql, params } = renderedSql(execute, 2);
    expect(sql).toContain('"id" = $1::jsonb');
    expect(params).toEqual(['"42"']);
  });
});

describe('ProjectApisService insert consistency and server metadata boundaries', () => {
  it('locks the target table before reading column types and inserting', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: COLUMN_TYPE_ROWS })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] });
    const service = createService(execute);

    await service.insertRow(PROJECT_ID, PROJECT_SLUG, TABLE, { id: 'abc' });

    expect(execute).toHaveBeenCalledTimes(3);
    const lockQuery = renderedSql(execute, 0).sql;
    expect(lockQuery).toContain('LOCK TABLE');
    expect(lockQuery).toContain('IN ROW SHARE MODE');
    expect(renderedSql(execute, 1).sql).toContain('information_schema.columns');
    expect(renderedSql(execute, 2).sql).toContain('INSERT INTO');
  });

  it('aborts the insert if the table lock cannot be acquired', async () => {
    const execute = vi
      .fn()
      .mockRejectedValueOnce(pgError('42P01'));
    const service = createService(execute);

    await expect(
      service.insertRow(PROJECT_ID, PROJECT_SLUG, TABLE, { id: 'abc' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('leaves fixed metadata table failures unmapped (500) in resolveProjectSchema', async () => {
    const error = pgError('42P01');
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.reject(error),
          }),
        }),
      }),
    };
    const service = new ProjectApisService({ db } as unknown as DrizzleService);

    await expect(
      service.resolveProjectSchema(PROJECT_ID, PROJECT_SLUG),
    ).rejects.toBe(error);
  });
});
