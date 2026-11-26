import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { ClientsModule } from '@nestjs/microservices';
import { SERVICE_TOKENS } from '@app/common';
import { DatabaseModule } from '@app/database';
import { RedisModule, buildNestRedisMicroserviceOptions } from '@app/redis';
import { AuthUsersController } from './auth-users.controller';
import { AuthUsersService } from './auth-users.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    JwtModule.register({}),
    DatabaseModule,
    RedisModule,
    ClientsModule.register([
      {
        name: SERVICE_TOKENS.NOTIFICATIONS,
        ...buildNestRedisMicroserviceOptions(),
      },
    ]),
  ],
  controllers: [AuthUsersController],
  providers: [AuthUsersService],
})
export class AuthUsersModule { }
