import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ClientsModule } from '@nestjs/microservices';
import { SERVICE_TOKENS } from '@app/common';
import { DatabaseModule } from '@app/database';
import { RedisModule, buildNestRedisMicroserviceOptions } from '@app/redis';
import { RidesBiddingController } from './rides-bidding.controller';
import { RidesBiddingService } from './rides-bidding.service';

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
  controllers: [RidesBiddingController],
  providers: [RidesBiddingService],
})
export class RidesBiddingModule {}
