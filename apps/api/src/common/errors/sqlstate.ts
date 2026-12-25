import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';

/**
 * @description SQLSTATE → HTTP 状态码白名单。
 * 只收录“客户端输入可以导致”的错误；连接失败、42601 语法错误等服务端问题不在表内，
 * 保持原样交给框架兜底成 500，避免把服务端 bug 伪装成 400。
 * 新增错误码只改这里，并补一条 sqlstate.spec.ts 用例。
 */
export const SQLSTATE_STATUS_MAP: ReadonlyMap<string, HttpStatus> = new Map([
  // 22xxx Data Exception：值本身不合法
  ['22P02', HttpStatus.BAD_REQUEST], // invalid_text_representation，如给 integer 列传 "abc"
  ['22P03', HttpStatus.BAD_REQUEST], // invalid_binary_representation
  ['22001', HttpStatus.BAD_REQUEST], // string_data_right_truncation：值超出列长度
  ['22003', HttpStatus.BAD_REQUEST], // numeric_value_out_of_range
  ['22007', HttpStatus.BAD_REQUEST], // invalid_datetime_format
  ['22008', HttpStatus.BAD_REQUEST], // datetime_field_overflow
  ['22023', HttpStatus.BAD_REQUEST], // invalid_parameter_value
  // 23xxx Integrity Constraint Violation
  ['23502', HttpStatus.BAD_REQUEST], // not_null_violation
  ['23514', HttpStatus.BAD_REQUEST], // check_violation
  ['23503', HttpStatus.CONFLICT], // foreign_key_violation
  ['23505', HttpStatus.CONFLICT], // unique_violation
  // 42xxx Syntax Error or Access Rule Violation：请求里的表名 / 列名不存在或重复
  ['42703', HttpStatus.BAD_REQUEST], // undefined_column
  ['42P01', HttpStatus.NOT_FOUND], // undefined_table
  ['42P07', HttpStatus.CONFLICT], // duplicate_table
  ['42701', HttpStatus.CONFLICT], // duplicate_column
]);

const SQLSTATE_PATTERN = /^[0-9A-Z]{5}$/;
const MAX_CAUSE_DEPTH = 5;

/**
 * @description 处理db.execute时出现的错误。
 * @param error（外层 catch 捕获到的 unknown），每一轮循环它会被替换成 current.cause，也就是"造成这个错误的底层原因"。
 * 所以沿 cause 链向上找；带深度上限，环状 cause 不会死循环。
 * @example 
 * {
    name: 'QueryFailedError',
    message: '...',
    cause: {                    // ← 下一层
      name: 'error',
      message: 'duplicate key value violates unique constraint',
      code: '23505',            // ← SQLSTATE，在这里
      detail: '...',
      // 可能还有 cause...
    }
  }
 * @returns {string | null} 5 位 SQLSTATE，取不到时为 null
 */
export function getSqlState(error: unknown): string | null {
  let current: unknown = error;

  // 循环五次，能解析到五位数字 code就返回code，没有就返回null
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (current === null || typeof current !== 'object') return null;

    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && SQLSTATE_PATTERN.test(code)) return code;

    current = (current as { cause?: unknown }).cause;
  }

  return null;
}

/**
 * @param sqlState 5 位 SQLSTATE
 * @param status 4xx HTTP 状态码
 * @returns 根据 SQLSTATE 和 HTTP 状态码创建 HttpException 实例
 * @example
 * BadRequestException("Invalid request data (22P02)")
 * 在过滤器中创建：响应400 {"statusCode":400,"message":"Invalid request data (22P02)","error":"Bad Request"}
 */
function createHttpException(
  sqlState: string,
  status: HttpStatus,
): HttpException {
  // 只带 SQLSTATE，不回传驱动原始 message，避免泄露表结构
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return new BadRequestException(`Invalid request data (${sqlState})`);
    case HttpStatus.NOT_FOUND:
      return new NotFoundException(`Resource not found (${sqlState})`);
    case HttpStatus.CONFLICT:
      return new ConflictException(`Conflicting data (${sqlState})`);
    default:
      return new HttpException(`Request rejected (${sqlState})`, status);
  }
}

/**
 * @description 把白名单内的数据库错误翻译成 HttpException。
 */
export function toHttpException(error: unknown): HttpException | null {
  // 已经是 HttpException 的错误、以及白名单之外的错误都返回 null，不做处理。
  if (error instanceof HttpException) return null;

  const sqlState = getSqlState(error);
  if (sqlState === null) return null;

  const status = SQLSTATE_STATUS_MAP.get(sqlState);
  if (status === undefined) return null;

  return createHttpException(sqlState, status);
}

/**
 * @description 在数据库操作边界统一转换错误：白名单内 → 4xx，其余原样抛出。
 * ts严格模式下，catch捕获的error类型是unknown，不能直接当作Error用。
 * @example
 * 对于事务，必须位于事务外，如：
 * mapDatabaseErrors(() => db.transaction(async tx => ...))
 * 或 return mapDatabaseErrors(() => result);
 */
export async function mapDatabaseErrors<T>(
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error: unknown) {
    throw toHttpException(error) ?? error;
  }
}
