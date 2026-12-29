import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ClientsModule } from '@nestjs/microservices';
import { PassportModule } from '@nestjs/passport';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { SERVICE_TOKENS, buildPinoLoggerConfig } from '@app/common';
import { DatabaseModule } from '@app/database';
import { RedisModule, buildNestRedisMicroserviceOptions } from '@app/redis';
import { JwtStrategy } from './auth/jwt.strategy';
import { AuthController } from './controllers/auth.controller';
import { ChatSafetyController } from './controllers/chat-safety.controller';
import { DriverAppController } from './controllers/driver-app.controller';
import { DriversController } from './controllers/drivers.controller';
import { GeoController } from './controllers/geo.controller';
import { HealthController } from './controllers/health.controller';
import { LegalController } from './controllers/legal.controller';
import { RidesController } from './controllers/rides.controller';
import { SpotsController } from './controllers/spots.controller';
import { SystemController } from './controllers/system.controller';
import { TrackController } from './controllers/track.controller';
import { UsersController } from './controllers/users.controller';
import { ZonesController } from './controllers/zones.controller';
import { KeepAliveService } from './keep-alive/keep-alive.service';
import { RealtimeGateway } from './realtime/realtime.gateway';
import { AuthUsersModule } from '../../auth-users-service/src/auth-users.module';
import { ChatSafetyModule } from '../../chat-safety-service/src/chat-safety.module';
import { DriversFleetModule } from '../../drivers-fleet-service/src/drivers-fleet.module';
import { GeoLocationModule } from '../../geo-location-service/src/geo-location.module';
import { NotificationsModule } from '../../notifications-service/src/notifications.module';
import { RidesBiddingModule } from '../../rides-bidding-service/src/rides-bidding.module';

const redisClientOptions = buildNestRedisMicroserviceOptions();
const embeddedCoreModules =
  process.env.EMBED_CORE_SERVICES === 'true'
    ? [
        AuthUsersModule,
        DriversFleetModule,
        GeoLocationModule,
        RidesBiddingModule,
        ChatSafetyModule,
        NotificationsModule,
      ]
    : [];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    LoggerModule.forRoot(buildPinoLoggerConfig('api-gateway')),
    ThrottlerModule.forRoot([
      {
        ttl: Number(process.env.THROTTLE_TTL_MS || 60000),
        limit: Number(process.env.THROTTLE_LIMIT || 120),
      },
    ]),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({
      secret: process.env.JWT_ACCESS_SECRET || 'dev-access-secret',
    }),
    DatabaseModule,
    RedisModule,
    ClientsModule.register([
      { name: SERVICE_TOKENS.AUTH_USERS, ...redisClientOptions },
      { name: SERVICE_TOKENS.DRIVERS_FLEET, ...redisClientOptions },
      { name: SERVICE_TOKENS.GEO_LOCATION, ...redisClientOptions },
      { name: SERVICE_TOKENS.RIDES_BIDDING, ...redisClientOptions },
      { name: SERVICE_TOKENS.CHAT_SAFETY, ...redisClientOptions },
      { name: SERVICE_TOKENS.NOTIFICATIONS, ...redisClientOptions },
    ]),
    ...embeddedCoreModules,
  ],
  controllers: [
    HealthController,
    LegalController,
    AuthController,
    UsersController,
    DriverAppController,
    DriversController,
    GeoController,
    SpotsController,
    SystemController,
    TrackController,
    ZonesController,
    RidesController,
    ChatSafetyController,
  ],
  providers: [
    JwtStrategy,
    RealtimeGateway,
    KeepAliveService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
