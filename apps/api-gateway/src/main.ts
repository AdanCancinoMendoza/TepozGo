import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { buildNestRedisMicroserviceOptions } from '@app/redis';
import { RedisIoAdapter } from './adapters/redis-io.adapter';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const logger = app.get(Logger);
  app.useLogger(logger);

  // Render corre detrás de un reverse proxy: confiar en el primer proxy para rate-limiting real por IP
  const httpAdapter = app.getHttpAdapter();
  if (httpAdapter?.getInstance) {
    const expressApp = httpAdapter.getInstance();
    expressApp.set('trust proxy', 1);
    expressApp.disable('x-powered-by');
  }

  // Límite seguro de payload para evitar ataques DoS por memoria (fotos compactas caben en < 2 MB)
  app.use(json({ limit: '6mb' }));
  app.use(urlencoded({ extended: true, limit: '6mb' }));

  if (
    process.env.NODE_ENV === 'production' &&
    (!process.env.JWT_ACCESS_SECRET ||
      process.env.JWT_ACCESS_SECRET === 'dev-access-secret' ||
      process.env.JWT_ACCESS_SECRET.length < 24)
  ) {
    logger.warn(
      'ALERTA DE SEGURIDAD: Configura un JWT_ACCESS_SECRET fuerte (>= 32 caracteres) en las variables de entorno de Render.',
    );
  }

  app.use(
    helmet({
      contentSecurityPolicy: false,
    }),
  );

  const corsOrigins = (process.env.CORS_ORIGINS || '*')
    .split(',')
    .map((origin) => origin.trim());

  app.enableCors({
    origin: corsOrigins.includes('*') ? true : corsOrigins,
    credentials: true,
  });

  app.setGlobalPrefix('api/v1', {
    exclude: ['health', 'health/ping', 'track/:token', 'privacy', 'terms', 'delete-account'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  const redisIoAdapter = new RedisIoAdapter(app);
  await redisIoAdapter.connectToRedis();
  app.useWebSocketAdapter(redisIoAdapter);

  if (process.env.EMBED_CORE_SERVICES === 'true') {
    app.connectMicroservice(buildNestRedisMicroserviceOptions());
    await app.startAllMicroservices();
    logger.log('Modo híbrido activo (EMBED_CORE_SERVICES=true): 6 microservicios embebidos vía Redis.');
  }

  if (process.env.NODE_ENV !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('TepozGo API Gateway')
      .setDescription('API REST + Socket.IO para el sistema de taxis TepozGo')
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  const port = Number(process.env.PORT || 3000);
  await app.listen(port, '0.0.0.0');
  logger.log(`TepozGo api-gateway escuchando en http://0.0.0.0:${port}`);
}

bootstrap();
