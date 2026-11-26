import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger, LoggerModule } from 'nestjs-pino';
import { buildPinoLoggerConfig } from '@app/common';
import { buildNestRedisMicroserviceOptions } from '@app/redis';
import { DriversFleetModule } from './drivers-fleet.module';

@Module({
  imports: [
    LoggerModule.forRoot(buildPinoLoggerConfig('drivers-fleet-service')),
    DriversFleetModule,
  ],
})
class DriversFleetStandaloneModule {}

async function bootstrap() {
  const app = await NestFactory.createMicroservice(
    DriversFleetStandaloneModule,
    buildNestRedisMicroserviceOptions(),
  );
  app.useLogger(app.get(Logger));
  await app.listen();
  app.get(Logger).log('drivers-fleet-service escuchando vía Redis Transport');
}

bootstrap();
