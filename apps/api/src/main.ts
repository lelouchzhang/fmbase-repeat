'use client';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.use(cookieParser());

  app.setGlobalPrefix('api'); // /api/...
  // 数据库错误只在用户可控表/列的 service 边界（mapDatabaseErrors）映射为 4xx，
  // 不做全局映射：auth 等固定表缺失或列不匹配属于服务端故障，保持框架默认 500。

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
