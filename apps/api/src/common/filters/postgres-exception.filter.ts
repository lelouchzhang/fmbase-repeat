import { Catch } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { toHttpException } from '../errors/sqlstate.js';

/**
 * @description 全局过滤器：把白名单内的 Postgres 错误翻译成 4xx 响应。
 * @Catch() 不带参数 = 接管全部异常，
 * @param exception toHttpException翻译成功与否的异常
 * @param host 透传的上下文对象，父类拿到上下文的response后生成http响应
 * 行为与框架默认一致（HttpException 原样输出，未知错误 500 + 日志）保证幂等性。
 * ArgumentsHost 是 NestJS 提供的上下文访问器，它在异常发生的那一刻，把"当前这次请求的各种上下文对象"打包给你。它不是 HTTP 请求本身，而是一个能按需取出不同平台上下文对象的容器。
 * @example
 * // main.ts
 * app.useGlobalFilters(new PostgresExceptionFilter(app.getHttpAdapter()));
 */
@Catch()
export class PostgresExceptionFilter extends BaseExceptionFilter {
  // 子类不写constructor则等于静默继承父类的constructor，传入httpAdapter.类似”
  // constructor(adapter: HttpAdapterHost) {
  //   super(adapter);
  // }
  catch(exception: unknown, host: ArgumentsHost): void {
    super.catch(toHttpException(exception) ?? exception, host);
  }
}
