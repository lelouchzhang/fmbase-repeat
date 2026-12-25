import {
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import {
  getSqlState,
  mapDatabaseErrors,
  toHttpException,
} from './sqlstate.js';

function pgError(code: string, message = `postgres error ${code}`) {
  return Object.assign(new Error(message), { code });
}

function drizzleWrapped(cause: unknown) {
  return Object.assign(new Error('Failed query: select 1'), { cause });
}

describe('getSqlState', () => {
  it('reads the SQLSTATE from the error itself', () => {
    expect(getSqlState(pgError('22P02'))).toBe('22P02');
  });

  it('reads the SQLSTATE from a drizzle DrizzleQueryError cause', () => {
    expect(getSqlState(drizzleWrapped(pgError('42P01')))).toBe('42P01');
  });

  it('reads the SQLSTATE from a nested cause chain', () => {
    const nested = Object.assign(new Error('outer'), {
      cause: Object.assign(new Error('middle'), { cause: pgError('23505') }),
    });

    expect(getSqlState(nested)).toBe('23505');
  });

  it('ignores codes that are not SQLSTATEs', () => {
    expect(getSqlState(Object.assign(new Error('x'), { code: 'ECONNRESET' })))
      .toBeNull();
    expect(getSqlState(Object.assign(new Error('x'), { code: 42 }))).toBeNull();
  });

  it('returns null for values that cannot carry a SQLSTATE', () => {
    expect(getSqlState(null)).toBeNull();
    expect(getSqlState('22P02')).toBeNull();
    expect(getSqlState(new Error('plain'))).toBeNull();
  });

  it('stops walking a cyclic cause chain', () => {
    const a = new Error('a') as Error & { cause?: unknown };
    const b = new Error('b') as Error & { cause?: unknown };
    a.cause = b;
    b.cause = a;

    expect(getSqlState(a)).toBeNull();
  });
});

describe('toHttpException', () => {
  it('maps 22P02 to BadRequestException', () => {
    expect(toHttpException(pgError('22P02'))).toBeInstanceOf(
      BadRequestException,
    );
  });

  it('maps 42P01 to NotFoundException', () => {
    expect(toHttpException(pgError('42P01'))).toBeInstanceOf(NotFoundException);
  });

  it('maps 23505 to ConflictException', () => {
    expect(toHttpException(pgError('23505'))).toBeInstanceOf(ConflictException);
  });

  it('maps a drizzle-wrapped error', () => {
    expect(toHttpException(drizzleWrapped(pgError('22P02')))).toBeInstanceOf(
      BadRequestException,
    );
  });

  it('returns null for SQLSTATEs outside the whitelist', () => {
    expect(toHttpException(pgError('57P01'))).toBeNull();
    expect(toHttpException(pgError('42601'))).toBeNull();
  });

  it('returns null for errors without a SQLSTATE', () => {
    expect(toHttpException(new Error('boom'))).toBeNull();
  });

  it('does not remap an exception that is already an HttpException', () => {
    expect(toHttpException(new NotFoundException('Row not found'))).toBeNull();
  });

  it('does not leak the driver message to the client', () => {
    const exception = toHttpException(
      pgError('22P02', 'invalid input syntax for type integer: "abc"'),
    );

    expect(JSON.stringify(exception?.getResponse())).not.toContain(
      'invalid input syntax',
    );
    expect(JSON.stringify(exception?.getResponse())).toContain('22P02');
  });
});

describe('mapDatabaseErrors', () => {
  it('returns the value of a successful operation', async () => {
    await expect(mapDatabaseErrors(async () => 'ok')).resolves.toBe('ok');
  });

  it('maps a known SQLSTATE rejection to a 4xx exception', async () => {
    await expect(
      mapDatabaseErrors(async () => {
        throw pgError('22P02');
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rethrows unknown errors unchanged', async () => {
    const error = pgError('57P01');

    await expect(
      mapDatabaseErrors(async () => {
        throw error;
      }),
    ).rejects.toBe(error);
  });

  it('rethrows HttpException unchanged', async () => {
    const error = new NotFoundException('Row not found');

    await expect(
      mapDatabaseErrors(async () => {
        throw error;
      }),
    ).rejects.toBe(error);
  });

  it('maps errors thrown inside a transaction-style callback', async () => {
    const transaction = async (run: (tx: { execute: () => Promise<void> }) => Promise<void>) => {
      const tx = {
        execute: async () => {
          throw drizzleWrapped(pgError('42P07'));
        },
      };
      return run(tx);
    };

    await expect(
      mapDatabaseErrors(() => transaction((tx) => tx.execute())),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('HttpException shape', () => {
  it('keeps a 4xx status for every whitelisted SQLSTATE', () => {
    const states = [
      '22P02',
      '22P03',
      '22001',
      '22003',
      '22007',
      '22008',
      '22023',
      '23502',
      '23503',
      '23505',
      '23514',
      '42703',
      '42P01',
      '42P07',
      '42701',
    ];

    for (const state of states) {
      const exception = toHttpException(pgError(state));

      expect(exception, state).toBeInstanceOf(HttpException);
      expect(exception?.getStatus(), state).toBeGreaterThanOrEqual(400);
      expect(exception?.getStatus(), state).toBeLessThan(500);
    }
  });
});
