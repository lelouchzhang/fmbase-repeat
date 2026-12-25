import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { vi } from 'vitest';
import { DrizzleService } from '../db/drizzle.service.js';
import { AddColumnDto } from './dto/alter-table.dto.js';
import { CreateTableDto } from './dto/table-editor.dto.js';
import { TableEditorService } from './table-editor.service.js';

const ORG_SLUG = 'acme';
const PROJECT_SLUG = 'shop';
const TABLE = 'todos';

function pgError(code: string) {
  return Object.assign(new Error(`postgres error ${code}`), { code });
}

function drizzleWrapped(cause: unknown) {
  return Object.assign(new Error('Failed query: ...'), { cause });
}

function createService(execute: ReturnType<typeof vi.fn>) {
  const db = {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            limit: async () => [{ databaseSchema: 'schema_shop' }],
          }),
        }),
      }),
    }),
    execute,
    transaction: (
      run: (tx: { execute: typeof execute }) => Promise<unknown>,
    ) => run({ execute }),
  };

  return new TableEditorService({ db } as unknown as DrizzleService);
}

const createTableDto: CreateTableDto = {
  name: TABLE,
  columns: [
    { name: 'id', type: 'bigint', isNullable: false, isPrimaryKey: true },
    { name: 'title', type: 'text', isNullable: true, isPrimaryKey: false },
  ],
};

const addColumnDto: AddColumnDto = { name: 'title', type: 'text' };

describe('TableEditorService SQLSTATE mapping', () => {
  it('maps 42P07 in createTable to ConflictException', async () => {
    const execute = vi.fn().mockRejectedValueOnce(pgError('42P07'));
    const service = createService(execute);

    await expect(
      service.createTable(ORG_SLUG, PROJECT_SLUG, createTableDto),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('maps a drizzle-wrapped 42701 in createTable to ConflictException', async () => {
    const execute = vi
      .fn()
      .mockRejectedValueOnce(drizzleWrapped(pgError('42701')));
    const service = createService(execute);

    await expect(
      service.createTable(ORG_SLUG, PROJECT_SLUG, createTableDto),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('maps 42701 in addColumn to ConflictException', async () => {
    const execute = vi.fn().mockRejectedValueOnce(pgError('42701'));
    const service = createService(execute);

    await expect(
      service.addColumn(ORG_SLUG, PROJECT_SLUG, TABLE, addColumnDto),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('maps 42P01 in dropColumn to NotFoundException', async () => {
    const execute = vi.fn().mockRejectedValueOnce(pgError('42P01'));
    const service = createService(execute);

    await expect(
      service.dropColumn(ORG_SLUG, PROJECT_SLUG, TABLE, 'title'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('maps 42P01 inside the getTableRows transaction to NotFoundException', async () => {
    const execute = vi
      .fn()
      .mockRejectedValueOnce(drizzleWrapped(pgError('42P01')));
    const service = createService(execute);

    await expect(
      service.getTableRows(ORG_SLUG, PROJECT_SLUG, TABLE),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('maps 22P02 on the UPDATE inside the updateRow transaction', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ column_name: 'id' }] })
      .mockRejectedValueOnce(pgError('22P02'));
    const service = createService(execute);

    await expect(
      service.updateRow(ORG_SLUG, PROJECT_SLUG, TABLE, 'id', '1', {
        title: 'x',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps HttpExceptions thrown inside a transaction untouched', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ column_name: 'id' }] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });
    const service = createService(execute);

    await expect(
      service.updateRow(ORG_SLUG, PROJECT_SLUG, TABLE, 'id', '1', {
        title: 'x',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('leaves unmapped SQLSTATEs untouched', async () => {
    const error = pgError('57P01');
    const execute = vi.fn().mockRejectedValueOnce(error);
    const service = createService(execute);

    await expect(
      service.dropColumn(ORG_SLUG, PROJECT_SLUG, TABLE, 'title'),
    ).rejects.toBe(error);
  });
});
