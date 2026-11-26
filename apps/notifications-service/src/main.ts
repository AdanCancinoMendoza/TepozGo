import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger, LoggerModule } from 'nestjs-pino';
import { buildPinoLoggerConfig } from '@app/common';
import { buildNestRedisMicroserviceOptions } from '@app/redis';
import { NotificationsModule } from './notifications.module';

@Module({
  imports: [
    LoggerModule.forRoot(buildPinoLoggerConfig('notifications-service')),
    NotificationsModule,
  ],
})
class NotificationsStandaloneModule {}

async function bootstrap() {
  const app = await NestFactory.createMicroservice(
    NotificationsStandaloneModule,
    buildNestRedisMicroserviceOptions(),
  );
  app.useLogger(app.get(Logger));
  await app.listen();
  app.get(Logger).log('notifications-service escuchando vía Redis Transport');
}

bootstrap();
