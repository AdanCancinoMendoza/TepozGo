import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '@app/database';
import { RedisModule } from '@app/redis';
import { DriversFleetController } from './drivers-fleet.controller';
import { DriversFleetService } from './drivers-fleet.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    RedisModule,
  ],
  controllers: [DriversFleetController],
  providers: [DriversFleetService],
})
export class DriversFleetModule {}
