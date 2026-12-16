import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import { RideStatus, SafetyCategory, SafetyEventStatus } from '@prisma/client';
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

  private resolvePublicShareBaseUrl(): string {
    const configured = this.config.get<string>('PUBLIC_SHARE_BASE_URL')?.trim();
    const renderUrl = this.config.get<string>('RENDER_EXTERNAL_URL')?.trim();
    if (configured && !configured.includes('tepozgo.app')) {
      return configured.replace(/\/+$/, '');
    }
    if (renderUrl) {
      return `${renderUrl.replace(/\/+$/, '')}/track`;
    }
    return 'https://tepozgo-ii1j.onrender.com/track';
  }

  async createShareLink(rideId: string, userId: string) {
    const ride = await this.prisma.ride.findUnique({ where: { id: rideId } });
    if (!ride || ride.passengerId !== userId) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado');
    }

    if (ride.status === RideStatus.COMPLETED || ride.status === RideStatus.CANCELLED) {
      throwRpcHttpError(HttpStatus.BAD_REQUEST, 'No se puede compartir un viaje finalizado');
    }

    const shareToken = randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 6 * 60 * 60 * 1000);

    const link = await this.prisma.rideShareLink.create({
      data: {
        rideId: ride.id,
        createdBy: userId,
        shareToken,
        expiresAt,
      },
    });

    const baseUrl = this.resolvePublicShareBaseUrl();
    return {
      shareToken: link.shareToken,
      shareUrl: `${baseUrl}/${link.shareToken}`,
      expiresAt: link.expiresAt,
    };
  }

  async getSharedRide(token: string) {
    const link = await this.prisma.rideShareLink.findUnique({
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

    if (!link || !link.ride) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Enlace de seguimiento no válido');
    }

    const expired =
      Boolean(link.revokedAt) ||
      link.expiresAt < new Date() ||
      link.ride.status === RideStatus.COMPLETED ||
      link.ride.status === RideStatus.CANCELLED;

    if (expired) {
      throwRpcHttpError(HttpStatus.GONE, 'Este enlace de viaje en vivo ha expirado');
    }

    const liveLocation = link.ride.driverId
      ? await this.redis.getDriverLocation(link.ride.driverId)
      : null;

    const latestSos = await this.prisma.safetyEvent.findFirst({
      where: {
        rideId: link.ride.id,
        category: SafetyCategory.SOS,
        status: SafetyEventStatus.OPEN,
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, lat: true, lng: true, description: true, createdAt: true },
    });

    return {
      rideId: link.ride.id,
      status: link.ride.status,
      passengerName: link.ride.passenger.name,
      pickupAddress: link.ride.pickupAddress,
      pickupLat: link.ride.pickupLat,
      pickupLng: link.ride.pickupLng,
      destAddress: link.ride.destAddress,
      destLat: link.ride.destLat,
      destLng: link.ride.destLng,
      driver: link.ride.driver
        ? {
            name: link.ride.driver.user.name,
            taxiNumber: link.ride.driver.taxiNumber,
            concessionPlate: link.ride.driver.concessionPlate,
            vehicleModel: link.ride.driver.vehicleModel,
            driverPhotoUrl: link.ride.driver.driverPhotoUrl,
            taxiPhotoUrl: link.ride.driver.taxiPhotoUrl,
          }
        : null,
      liveLocation,
      sosAlert: latestSos,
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

    const event = await this.prisma.safetyEvent.create({
      data: {
        rideId: dto.rideId,
        userId,
        category: SafetyCategory.SOS,
        type: 'SOS',
        description: dto.description ?? 'Botón SOS activado',
        lat: dto.lat,
        lng: dto.lng,
        status: SafetyEventStatus.OPEN,
      },
    });

    // Generar o reutilizar enlace de rastreo en vivo para compartir por WhatsApp y al Admin
    let shareUrl: string | null = null;
    if (ride && ride.status !== RideStatus.COMPLETED && ride.status !== RideStatus.CANCELLED) {
      const existingLink = await this.prisma.rideShareLink.findFirst({
        where: {
          rideId: ride.id,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: 'desc' },
      });

      const token =
        existingLink?.shareToken ??
        (
          await this.prisma.rideShareLink.create({
            data: {
              rideId: ride.id,
              createdBy: userId,
              shareToken: randomBytes(24).toString('hex'),
              expiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
            },
          })
        ).shareToken;

      shareUrl = `${this.resolvePublicShareBaseUrl()}/${token}`;
    }

    const mapsUrl =
      dto.lat !== undefined && dto.lng !== undefined
        ? `https://maps.google.com/?q=${dto.lat},${dto.lng}`
        : null;

    this.notificationsClient.emit(NOTIFICATION_EVENTS.SAFETY_SOS_TRIGGERED, {
      eventId: event.id,
      user,
      coords: { lat: dto.lat, lng: dto.lng },
      mapsUrl,
      shareUrl,
      ride: ride
        ? {
            id: ride.id,
            taxiNumber: ride.driver?.taxiNumber,
            concessionPlate: ride.driver?.concessionPlate,
            vehicleModel: ride.driver?.vehicleModel,
            driverName: ride.driver?.user.name,
            driverPhone: ride.driver?.user.phone,
          }
        : null,
    });

    return {
      ...event,
      shareUrl,
      mapsUrl,
      emergencyContact: user?.emergencyContact ?? null,
    };
  }

  async createReport(userId: string, dto: CreateSafetyReportDto) {
    return this.prisma.safetyEvent.create({
      data: {
        rideId: dto.rideId,
        userId,
        category: SafetyCategory.REPORT,
        type: dto.type.trim().toUpperCase(),
        description: dto.description,
        lat: dto.lat,
        lng: dto.lng,
        status: SafetyEventStatus.OPEN,
      },
    });
  }
}
