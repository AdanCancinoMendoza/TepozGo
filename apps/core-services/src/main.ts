import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { buildNestRedisMicroserviceOptions } from '@app/redis';
import { CoreServicesModule } from './core-services.module';

async function bootstrap() {
  const app = await NestFactory.createMicroservice(
    CoreServicesModule,
    buildNestRedisMicroserviceOptions(),
  );
  app.useLogger(app.get(Logger));
  await app.listen();
  app.get(Logger).log(
    'core-services (auth + drivers + geo + rides + chat-safety + notifications) escuchando vía Redis',
  );
}

bootstrap();
