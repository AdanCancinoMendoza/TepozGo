import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger, LoggerModule } from 'nestjs-pino';
import { buildPinoLoggerConfig } from '@app/common';
import { buildNestRedisMicroserviceOptions } from '@app/redis';
import { RidesBiddingModule } from './rides-bidding.module';

@Module({
  imports: [
    LoggerModule.forRoot(buildPinoLoggerConfig('rides-bidding-service')),
    RidesBiddingModule,
  ],
})
class RidesBiddingStandaloneModule {}

async function bootstrap() {
  const app = await NestFactory.createMicroservice(
    RidesBiddingStandaloneModule,
    buildNestRedisMicroserviceOptions(),
  );
  app.useLogger(app.get(Logger));
  await app.listen();
  app.get(Logger).log('rides-bidding-service escuchando vía Redis Transport');
}

bootstrap();
