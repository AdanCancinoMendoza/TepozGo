import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger, LoggerModule } from 'nestjs-pino';
import { buildPinoLoggerConfig } from '@app/common';
import { buildNestRedisMicroserviceOptions } from '@app/redis';
import { GeoLocationModule } from './geo-location.module';

@Module({
  imports: [
    LoggerModule.forRoot(buildPinoLoggerConfig('geo-location-service')),
    GeoLocationModule,
  ],
})
class GeoLocationStandaloneModule {}

async function bootstrap() {
  const app = await NestFactory.createMicroservice(
    GeoLocationStandaloneModule,
    buildNestRedisMicroserviceOptions(),
  );
  app.useLogger(app.get(Logger));
  await app.listen();
  app.get(Logger).log('geo-location-service escuchando vía Redis Transport');
}

bootstrap();
