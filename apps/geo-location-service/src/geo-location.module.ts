import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ClientsModule } from '@nestjs/microservices';
import { SERVICE_TOKENS } from '@app/common';
import { DatabaseModule } from '@app/database';
import { RedisModule, buildNestRedisMicroserviceOptions } from '@app/redis';
import { FeaturedSpotsService } from './featured-spots.service';
import { GeoLocationController } from './geo-location.controller';
import { GeoLocationService } from './geo-location.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    RedisModule,
    ClientsModule.register([
      {
        name: SERVICE_TOKENS.NOTIFICATIONS,
        ...buildNestRedisMicroserviceOptions(),
      },
    ]),
  ],
  controllers: [GeoLocationController],
  providers: [GeoLocationService, FeaturedSpotsService],
})
export class GeoLocationModule {}
