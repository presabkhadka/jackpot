import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { schemaValidationPipe } from './common/validation.js';
import type { Env } from './config/env.js';

/** Shared HTTP setup for main.ts and the integration tests. */
export function configureApp(app: INestApplication) {
  const config = app.get(ConfigService<Env, true>);
  const express = app as NestExpressApplication;

  express.disable('x-powered-by');
  express.set('trust proxy', config.get('TRUST_PROXY_HOPS', { infer: true }));
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(schemaValidationPipe);
  app.enableCors({
    origin: config.get('WEB_ORIGIN', { infer: true }),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Idempotency-Key'],
  });
  app.enableShutdownHooks();
  return app;
}
