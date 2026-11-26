import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import { RideStatus, SafetyAlertType } from '@prisma/client';
import { randomBytes } from 'crypto';
import {
  CreateSafetyReportDto,
  CreateSosDto,
  NOTIFICATION_EVENTS,
  REALTIME_CHANNEL,
  SERVICE_TOKENS,
  SOCKET_EVENTS,
  SOCKET_ROOMS,
  throwRpcHttpError,
} from '@app/common';
import { PrismaService } from '@app/database';
import { RedisService } from '@app/redis';

@Injectable()
export class ChatSafetyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
    @Inject(SERVICE_TOKENS.NOTIFICATIONS) private readonly notificationsClient: ClientProxy,
  ) {}

  async sendMessage(payload: {
    rideId: string;
    senderId: string;
    driverId?: string | null;
    body: string;
  }) {
    const ride = await this.prisma.ride.findUnique({
      where: { id: payload.rideId },
      include: { driver: true },
    });

    if (!ride) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado');
    }

    const isPassenger = ride.passengerId === payload.senderId;
    const isDriver = Boolean(
      (payload.driverId && ride.driverId === payload.driverId) ||
        ride.driver?.userId === payload.senderId,
    );

    if (!isPassenger && !isDriver) {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'No estás autorizado para escribir en este chat');
    }

    const message = await this.prisma.rideMessage.create({
      data: {
        rideId: ride.id,
        senderId: payload.senderId,
        body: payload.body,
      },
      include: {
        sender: { select: { id: true, name: true } },
      },
    });

    await this.redis.publishRealtime(REALTIME_CHANNEL, {
      room: SOCKET_ROOMS.ride(ride.id),
      event: SOCKET_EVENTS.CHAT_MESSAGE,
      data: message,
    });

    const recipientUserId = isPassenger ? ride.driver?.userId : ride.passengerId;
    if (recipientUserId) {
      this.notificationsClient.emit(NOTIFICATION_EVENTS.CHAT_MESSAGE, {
        rideId: ride.id,
        recipientUserId,
        senderName: message.sender.name,
        body: message.body,
      });
    }

    return message;
  }

  async getMessages(rideId: string, userId: string, driverId?: string | null) {
    const ride = await this.prisma.ride.findUnique({
      where: { id: rideId },
      include: { driver: true },
    });

    if (!ride) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado');
    }

    const isAuthorized =
      ride.passengerId === userId ||
      (driverId && ride.driverId === driverId) ||
      ride.driver?.userId === userId;

    if (!isAuthorized) {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'No autorizado para leer mensajes de este viaje');
    }

    return this.prisma.rideMessage.findMany({
      where: { rideId },
      include: { sender: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async createShareLink(rideId: string, userId: string) {
    const ride = await this.prisma.ride.findUnique({ where: { id: rideId } });
    if (!ride || ride.passengerId !== userId) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado');
    }

    if (ride.status === RideStatus.COMPLETED || ride.status === RideStatus.CANCELLED) {
      throwRpcHttpError(HttpStatus.BAD_REQUEST, 'No se puede compartir un viaje finalizado');
    }

    const shareToken = randomBytes(20).toString('hex');
    const expiresAt = new Date(Date.now() + 6 * 60 * 60 * 1000);

    const alert = await this.prisma.safetyAlert.create({
      data: {
        rideId: ride.id,
        userId,
        type: SafetyAlertType.SHARE_LINK,
        shareToken,
        expiresAt,
      },
    });

    const baseUrl = this.config.get<string>('PUBLIC_SHARE_BASE_URL', 'https://tepozgo.app/track');
    return {
      shareToken: alert.shareToken,
      shareUrl: `${baseUrl}/${alert.shareToken}`,
      expiresAt: alert.expiresAt,
    };
  }

  async getSharedRide(token: string) {
    const alert = await this.prisma.safetyAlert.findUnique({
      where: { shareToken: token },
      include: {
        ride: {
          include: {
            driver: { include: { user: { select: { name: true } } } },
            passenger: { select: { name: true } },
          },
        },
      },
    });

    if (!alert || !alert.ride) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Enlace de seguimiento no válido');
    }

    const expired =
      (alert.expiresAt && alert.expiresAt < new Date()) ||
      alert.ride.status === RideStatus.COMPLETED ||
      alert.ride.status === RideStatus.CANCELLED;

    if (expired) {
      throwRpcHttpError(HttpStatus.GONE, 'Este enlace de viaje en vivo ha expirado');
    }

    const liveLocation = alert.ride.driverId
      ? await this.redis.getDriverLocation(alert.ride.driverId)
      : null;

    return {
      rideId: alert.ride.id,
      status: alert.ride.status,
      passengerName: alert.ride.passenger.name,
      pickupAddress: alert.ride.pickupAddress,
      destAddress: alert.ride.destAddress,
      driver: alert.ride.driver
        ? {
            name: alert.ride.driver.user.name,
            taxiNumber: alert.ride.driver.taxiNumber,
            concessionPlate: alert.ride.driver.concessionPlate,
            vehicleModel: alert.ride.driver.vehicleModel,
            driverPhotoUrl: alert.ride.driver.driverPhotoUrl,
            taxiPhotoUrl: alert.ride.driver.taxiPhotoUrl,
          }
        : null,
      liveLocation,
    };
  }

  async createSos(userId: string, dto: CreateSosDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, phone: true, emergencyContact: true },
    });

    const ride = dto.rideId
      ? await this.prisma.ride.findUnique({
          where: { id: dto.rideId },
          include: { driver: { include: { user: { select: { name: true, phone: true } } } } },
        })
      : null;

    const alert = await this.prisma.safetyAlert.create({
      data: {
        rideId: dto.rideId,
        userId,
        type: SafetyAlertType.SOS,
        description: dto.description ?? 'Botón SOS activado',
        lat: dto.lat,
        lng: dto.lng,
      },
    });

    this.notificationsClient.emit(NOTIFICATION_EVENTS.SAFETY_SOS_TRIGGERED, {
      alertId: alert.id,
      user,
      coords: { lat: dto.lat, lng: dto.lng },
      ride: ride
        ? {
            id: ride.id,
            taxiNumber: ride.driver?.taxiNumber,
            concessionPlate: ride.driver?.concessionPlate,
            driverName: ride.driver?.user.name,
          }
        : null,
    });

    return alert;
  }

  async createReport(userId: string, dto: CreateSafetyReportDto) {
    return this.prisma.safetyAlert.create({
      data: {
        rideId: dto.rideId,
        userId,
        type: dto.type === 'LOST_ITEM' ? SafetyAlertType.LOST_ITEM : SafetyAlertType.INCIDENT,
        description: dto.description,
        lat: dto.lat,
        lng: dto.lng,
      },
    });
  }
}
