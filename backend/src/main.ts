import 'reflect-metadata';

import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import type { Express } from 'express';

import helmet from 'helmet';

import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/api-exception.filter';
import { slowRequestLogger } from './common/slow-request-logger';
import { assertAccessCodeKeyConfigured } from './auth/access-code-vault';
import { RedisIoAdapter } from './notifications/redis-io.adapter';

async function bootstrap() {
  assertAccessCodeKeyConfigured();
  const app = await NestFactory.create(AppModule);

  // In production the backend is reachable only through the Docker reverse
  // proxy. Trust exactly this immediate proxy so Express can interpret the
  // proxy-provided HTTPS scheme for CSRF origin checks and secure cookies.
  // Development keeps direct connections untrusted.
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.set('trust proxy', process.env.NODE_ENV === 'production' ? 1 : false);

  app.setGlobalPrefix('api');

  // Requests slower than 3 s are logged (route and duration only).
  app.use(slowRequestLogger());

  // A database or programme error reaches the screens as an explanation
  // (code, French message, reference also written in the log), never as a
  // bare "Internal server error".
  app.useGlobalFilters(new ApiExceptionFilter(app.get(HttpAdapterHost).httpAdapter));

  app.use(
    helmet({
      // API responses never execute browser code. The frontend has its own
      // compatible policy at the reverse proxy; this protects JSON endpoints
      // and Socket.IO handshakes by default.
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          baseUri: ["'none'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
          objectSrc: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

  const configService = app.get(ConfigService);

  // ==========================================================
  // REDIS / SOCKET.IO
  // ==========================================================

  const redisUrl = configService.get<string>('REDIS_URL');

  let redisAdapter: RedisIoAdapter | undefined;

  if (redisUrl) {
    redisAdapter = new RedisIoAdapter(app);

    await redisAdapter.connect(redisUrl);

    app.useWebSocketAdapter(redisAdapter);
  }

  // ==========================================================
  // CORS
  // ==========================================================

  const corsOrigins = configService
    .getOrThrow<string>('CORS_ORIGIN')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
  });

  // ==========================================================
  // CSRF PROTECTION
  // ==========================================================

  // Cookies authenticate browser requests. Every state-changing
  // browser request must also carry the non-HttpOnly per-session
  // CSRF value.
  app.use((req, res, next) => {
    const unsafeMethod = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(
      req.method,
    );

    // Protect refreshes too: otherwise an expired access cookie
    // would make the browser's refresh operation the only
    // state-changing cookie request that bypasses CSRF verification.
    const cookieHeader = String(req.headers.cookie || '');

    const hasSessionCookie =
      cookieHeader.includes('aulia_access_token=') ||
      cookieHeader.includes('aulia_refresh_token=');

    const exemptPath = ['/api/auth/login'].includes(req.path);

    if (!unsafeMethod || !hasSessionCookie || exemptPath) {
      return next();
    }

    const origin = req.headers.origin;

    const hostOrigin = `${req.protocol}://${req.get('host')}`;

    const csrfCookie = cookieHeader
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('aulia_csrf_token='))
      ?.slice('aulia_csrf_token='.length);

    const csrfHeader = req.headers['x-csrf-token'];

    if (
      !origin ||
      (!corsOrigins.includes(origin) && origin !== hostOrigin) ||
      !csrfHeader ||
      !csrfCookie ||
      csrfHeader !== csrfCookie
    ) {
      return res.status(403).json({
        message: 'Requête CSRF refusée',
      });
    }

    return next();
  });

  // ==========================================================
  // SERVER
  // ==========================================================

  const port = configService.get<number>('PORT') || 3000;

  await app.listen(port, '0.0.0.0');

  console.log(`Backend running on port ${port}`);

  // ==========================================================
  // GRACEFUL SHUTDOWN
  // ==========================================================

  let shuttingDown = false;

  const shutdown = async (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;

    console.log(`Received ${signal}. Shutting down gracefully...`);

    try {
      if (redisAdapter) {
        await redisAdapter.close()
      }
      
      await app.close();

      console.log('Backend shutdown completed');
    } catch (error) {
      console.error('Error during backend shutdown:', error);

      process.exitCode = 1;
    }
  };

  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

bootstrap().catch((error) => {
  console.error('Failed to start backend:', error);

  process.exitCode = 1;
});
