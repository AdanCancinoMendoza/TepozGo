import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { buildPinoLoggerConfig } from '@app/common';
import { AuthUsersModule } from '../../auth-users-service/src/auth-users.module';
import { ChatSafetyModule } from '../../chat-safety-service/src/chat-safety.module';
import { DriversFleetModule } from '../../drivers-fleet-service/src/drivers-fleet.module';
import { GeoLocationModule } from '../../geo-location-service/src/geo-location.module';
import { NotificationsModule } from '../../notifications-service/src/notifications.module';
import { RidesBiddingModule } from '../../rides-bidding-service/src/rides-bidding.module';

/**
 * Runner agrupado (core-services) para despliegue económico en Render (1-2 contenedores).
 * Agrupa los 6 microservicios de dominio escuchando sobre el mismo bus Redis.
 * Cuando TepozGo escale, basta desplegar apps individuales sin cambiar ni una línea de lógica.
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    LoggerModule.forRoot(buildPinoLoggerConfig('core-services')),
    AuthUsersModule,
    DriversFleetModule,
    GeoLocationModule,
    RidesBiddingModule,
    ChatSafetyModule,
    NotificationsModule,
  ],
})
export class CoreServicesModule {}
