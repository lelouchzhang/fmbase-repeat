'use client';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { PostgresExceptionFilter } from './common/filters/postgres-exception.filter.js';
async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.use(cookieParser());

  app.setGlobalPrefix('api'); // /api/...

  // 已知客户端输入导致的数据库错误（SQLSTATE）统一转成 4xx，其余保持框架默认
  app.useGlobalFilters(new PostgresExceptionFilter(app.getHttpAdapter()));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.enableCors({
    origin: process.env.WEB_URL ?? 'HTTP://localhost:3001',
    credentials: true, // 允许cookie跨源
  });

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`Application is running on: http://localhost:${port}/api`);
}

await bootstrap();
