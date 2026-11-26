import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger, LoggerModule } from 'nestjs-pino';
import { buildPinoLoggerConfig } from '@app/common';
import { buildNestRedisMicroserviceOptions } from '@app/redis';
import { ChatSafetyModule } from './chat-safety.module';

@Module({
  imports: [LoggerModule.forRoot(buildPinoLoggerConfig('chat-safety-service')), ChatSafetyModule],
})
class ChatSafetyStandaloneModule {}

async function bootstrap() {
  const app = await NestFactory.createMicroservice(
    ChatSafetyStandaloneModule,
    buildNestRedisMicroserviceOptions(),
  );
  app.useLogger(app.get(Logger));
  await app.listen();
  app.get(Logger).log('chat-safety-service escuchando vía Redis Transport');
}

bootstrap();
