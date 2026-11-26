import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger, LoggerModule } from 'nestjs-pino';
import { buildPinoLoggerConfig } from '@app/common';
import { buildNestRedisMicroserviceOptions } from '@app/redis';
import { AuthUsersModule } from './auth-users.module';

@Module({
  imports: [LoggerModule.forRoot(buildPinoLoggerConfig('auth-users-service')), AuthUsersModule],
})
class AuthUsersStandaloneModule {}

async function bootstrap() {
  const app = await NestFactory.createMicroservice(
    AuthUsersStandaloneModule,
    buildNestRedisMicroserviceOptions(),
  );
  app.useLogger(app.get(Logger));
  await app.listen();
  app.get(Logger).log('auth-users-service escuchando vía Redis Transport');
}

bootstrap();
