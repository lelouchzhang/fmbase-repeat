import {
  FILTER_OPERATORS,
  type FilterOperator,
  RESERVED_QUERY_PARAMS,
} from '@fmbase/constants';
import { BadRequestException } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1000;
const MAX_IDENTIFIER_LENGTH = 63;

const SQL_FILTER_OPERATORS = new Set<string>(Object.values(FILTER_OPERATORS));

export interface ParsedQuery {
  select: string[];
  filters: FilterClause[];
  orderBy: OrderClause | null;
  limit: number;
  offset: number;
}

interface FilterClause {
  column: string;
  operator: string;
  value: string;
}

interface OrderClause {
  column: string;
  direction: 'ASC' | 'DESC';
}

function assertSafeIdentifier(name: string, label: string): void {
  if (
    name.length === 0 ||
    name.length > MAX_IDENTIFIER_LENGTH ||
    !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)
  ) {
    throw new BadRequestException(`Invalid ${label}: ${name}`);
  }
}

function isFilterOperator(operator: string): operator is FilterOperator {
  return Object.hasOwn(FILTER_OPERATORS, operator);
}

function formatIsValue(rawValue: string): 'NULL' | 'NOT NULL' {
  const value = rawValue.trim().toLowerCase();

  if (value === 'null') return 'NULL';
  if (value === 'notnull' || value === 'not null' || value === 'not.null') {
    return 'NOT NULL';
  }

  throw new BadRequestException(
    `Invalid IS filter value: ${rawValue}. Expected "null" or "notnull"`,
  );
}

function formatSqlValue(operator: string, rawValue: string): SQL {
  if (operator === 'IS') {
    return formatIsValue(rawValue) === 'NULL' ? sql`NULL` : sql`NOT NULL`;
  }

  return sql`${rawValue}`;
}

function parseLimit(value: string): number {
  const normalized = value.trim();

  if (!/^\d+$/.test(normalized)) {
    throw new BadRequestException(`Invalid limit: ${value}`);
  }

  const limit = Number(normalized);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new BadRequestException(
      `Invalid limit: ${value}. Expected an integer between 1 and ${MAX_LIMIT}`,
    );
  }

  return limit;
}

function parseOffset(value: string): number {
  const normalized = value.trim();

  if (!/^\d+$/.test(normalized)) {
    throw new BadRequestException(`Invalid offset: ${value}`);
  }

  const offset = Number(normalized);
  if (!Number.isSafeInteger(offset)) {
    throw new BadRequestException(`Invalid offset: ${value}`);
  }

  return offset;
}

export function parseQueryParams(params: Record<string, string>): ParsedQuery {
  const filters: FilterClause[] = [];
  let select: string[] = [];
  let orderBy: OrderClause | null = null;
  let limit = DEFAULT_LIMIT;
  let offset = 0;

  for (const [key, value] of Object.entries(params)) {
    if (typeof value !== 'string') {
      throw new BadRequestException(`Invalid query parameter: ${key}`);
    }

    if (RESERVED_QUERY_PARAMS.has(key)) {
      switch (key) {
        case 'select': {
          const columns = value.split(',').map((col) => col.trim());

          if (columns.length === 0 || columns.some((col) => col.length === 0)) {
            throw new BadRequestException(`Invalid select: ${value}`);
          }

          columns.forEach((col) => assertSafeIdentifier(col, 'select column'));
          select = columns;
          break;
        }
        case 'order': {
          const parts = value.split('.').map((part) => part.trim());

          if (parts.length > 2) {
            throw new BadRequestException(`Invalid order: ${value}`);
          }

          const [column, rawDirection] = parts;
          assertSafeIdentifier(column, 'order column');

          const direction = (rawDirection ?? 'ASC').toUpperCase();
          if (direction !== 'ASC' && direction !== 'DESC') {
            throw new BadRequestException(
              `Invalid order direction: ${rawDirection}`,
            );
          }

          orderBy = { column, direction };
          break;
        }
        case 'limit':
          limit = parseLimit(value);
          break;
        case 'offset':
          offset = parseOffset(value);
          break;
      }
      continue;
    }

    assertSafeIdentifier(key, 'filter column');

    const dotIndex = value.indexOf('.');
    if (dotIndex <= 0 || dotIndex === value.length - 1) {
      throw new BadRequestException(
        `Invalid filter: ${key}=${value}. Expected "<operator>.<value>"`,
      );
    }

    const operator = value.slice(0, dotIndex);
    const filterValue = value.slice(dotIndex + 1);

    if (!isFilterOperator(operator)) {
      throw new BadRequestException(`Unsupported filter operator: ${operator}`);
    }

    if (operator === 'is') {
      formatIsValue(filterValue);
    }

    filters.push({
      column: key,
      operator: FILTER_OPERATORS[operator],
      value: filterValue,
    });
  }

  return { select, filters, orderBy, limit, offset };
}

export function buildWhereClause(filters: FilterClause[]): SQL | undefined {
  if (!Array.isArray(filters)) {
    throw new BadRequestException('Invalid filters');
  }

  if (filters.length === 0) return undefined;

  const clauses = filters.map(({ column, operator, value }) => {
    assertSafeIdentifier(column, 'filter column');

    if (!SQL_FILTER_OPERATORS.has(operator)) {
      throw new BadRequestException(`Invalid filter operator: ${operator}`);
    }

    return sql`${sql.identifier(column)} ${sql.raw(operator)} ${formatSqlValue(operator, value)}`;
  });

  return sql`WHERE ${sql.join(clauses, sql` AND `)}`;
}

// todo: 全局错误处理，也许会用到
/**
 * @Catch(DatabaseError)
    export class PostgresErrorFilter implements ExceptionFilter {
      catch(err: DatabaseError, host: ArgumentsHost) {
        // 22xxx = 数据异常, 42xxx = 语法/未定义对象
        const status = /^(22|42)/.test(err.code) ? 400 : 500;
        const message = status === 400 ? 'Invalid query parameter' : 'Internal server error';
        host.switchToHttp().getResponse().status(status).json({ message });
      }
    }
 */
