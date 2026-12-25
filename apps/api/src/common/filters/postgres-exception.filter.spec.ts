import { Logger, NotFoundException } from '@nestjs/common';
import type { ArgumentsHost, HttpServer } from '@nestjs/common';
import { vi } from 'vitest';
import { PostgresExceptionFilter } from './postgres-exception.filter.js';

function pgError(code: string, message = `postgres error ${code}`) {
  return Object.assign(new Error(message), { code });
}

function drizzleWrapped(cause: unknown) {
  return Object.assign(new Error('Failed query: select 1'), { cause });
}

function createHost() {
  const response = { kind: 'response' };
  const host = {
    getArgByIndex: (index: number) => (index === 1 ? response : {}),
  } as unknown as ArgumentsHost;

  return { host, response };
}

function createAdapter() {
  const replies: Array<{ response: unknown; body: unknown; status: number }> =
    [];

  const adapter = {
    isHeadersSent: () => false,
    reply: (response: unknown, body: unknown, status: number) => {
      replies.push({ response, body, status });
    },
    end: () => undefined,
  } as unknown as HttpServer;

  return { adapter, replies };
}

describe('PostgresExceptionFilter', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('maps a known SQLSTATE to a 4xx response', () => {
    const { adapter, replies } = createAdapter();
    const { host } = createHost();
    const filter = new PostgresExceptionFilter(adapter);

    filter.catch(pgError('22P02'), host);

    expect(replies).toHaveLength(1);
    expect(replies[0].status).toBe(400);
  });

  it('maps a drizzle-wrapped SQLSTATE to a 4xx response', () => {
    const { adapter, replies } = createAdapter();
    const { host } = createHost();
    const filter = new PostgresExceptionFilter(adapter);

    filter.catch(drizzleWrapped(pgError('42P01')), host);

    expect(replies[0].status).toBe(404);
  });

  it('does not leak the driver message', () => {
    const { adapter, replies } = createAdapter();
    const { host } = createHost();
    const filter = new PostgresExceptionFilter(adapter);

    filter.catch(
      pgError('22P02', 'invalid input syntax for type integer: "abc"'),
      host,
    );

    expect(JSON.stringify(replies[0].body)).not.toContain(
      'invalid input syntax',
    );
  });

  it('passes an existing HttpException through untouched', () => {
    const { adapter, replies } = createAdapter();
    const { host } = createHost();
    const filter = new PostgresExceptionFilter(adapter);

    filter.catch(new NotFoundException('Row not found'), host);

    expect(replies[0].status).toBe(404);
    expect(JSON.stringify(replies[0].body)).toContain('Row not found');
  });

  it('falls back to 500 for unmapped errors', () => {
    const { adapter, replies } = createAdapter();
    const { host } = createHost();
    const filter = new PostgresExceptionFilter(adapter);

    filter.catch(pgError('57P01'), host);

    expect(replies[0].status).toBe(500);
    expect(JSON.stringify(replies[0].body)).not.toContain('57P01');
  });

  it('falls back to 500 for errors without a SQLSTATE', () => {
    const { adapter, replies } = createAdapter();
    const { host } = createHost();
    const filter = new PostgresExceptionFilter(adapter);

    filter.catch(new Error('boom'), host);

    expect(replies[0].status).toBe(500);
  });
});
