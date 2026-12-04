import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import type { Env } from './config/env.js';

async function bootstrap() {
  const app = configureApp(await NestFactory.create(AppModule, { bodyParser: true, rawBody: true }));
  const config = app.get(ConfigService<Env, true>);

  if (config.get('NODE_ENV', { infer: true }) !== 'production') {
    const doc = new DocumentBuilder()
      .setTitle('Fruit Machine Arcade API')
      .setDescription('Virtual-credit fruit machine. All outcomes are decided server-side.')
      .setVersion('1')
      .addCookieAuth('jackpot_session')
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc));
  }

  await app.listen(config.get('PORT', { infer: true }));
}
await bootstrap();
