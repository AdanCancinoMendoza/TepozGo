import { Inject, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ClientProxy } from '@nestjs/microservices';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { DriverStatus, UserRole } from '@prisma/client';
import { Server, Socket } from 'socket.io';
import {
  AuthenticatedUser,
  CHAT_SAFETY_PATTERNS,
  DriverLocationUpdateDto,
  GEO_PATTERNS,
  JwtPayload,
  REALTIME_CHANNEL,
  SERVICE_TOKENS,
  SOCKET_EVENTS,
  SOCKET_ROOMS,
  sendRpc,
} from '@app/common';
import { PrismaService } from '@app/database';
import { RedisService } from '@app/redis';

interface RealtimeBridgeEnvelope {
  action?: 'emit' | 'join_room' | 'leave_room';
  room?: string;
  targetRoom?: string;
  exceptRoom?: string;
  event?: string;
  data?: unknown;
}

@WebSocketGateway({ namespace: '/realtime' })
export class RealtimeGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    @Inject(SERVICE_TOKENS.GEO_LOCATION) private readonly geoClient: ClientProxy,
    @Inject(SERVICE_TOKENS.CHAT_SAFETY) private readonly chatClient: ClientProxy,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.redis.subClient.subscribe(REALTIME_CHANNEL);
    this.redis.subClient.on('message', (channel, rawMessage) => {
      if (channel !== REALTIME_CHANNEL) return;
      try {
        const envelope = JSON.parse(rawMessage) as RealtimeBridgeEnvelope;
        if (envelope.action === 'join_room' && envelope.targetRoom && envelope.room) {
          this.server.in(envelope.targetRoom).socketsJoin(envelope.room);
          return;
        }
        if (envelope.action === 'leave_room' && envelope.targetRoom && envelope.room) {
          this.server.in(envelope.targetRoom).socketsLeave(envelope.room);
          return;
        }
        if (envelope.room && envelope.event) {
          if (envelope.exceptRoom) {
            this.server.to(envelope.room).except(envelope.exceptRoom).emit(envelope.event, envelope.data);
          } else {
            this.server.to(envelope.room).emit(envelope.event, envelope.data);
          }
        }
      } catch (err) {
        this.logger.error(`Error parseando evento realtime Redis: ${(err as Error).message}`);
      }
    });
    this.logger.log(`Suscrito a puente Redis Pub/Sub en canal ${REALTIME_CHANNEL}`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.subClient.unsubscribe(REALTIME_CHANNEL).catch(() => undefined);
  }

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token = this.extractToken(client);
      if (!token) {
        client.disconnect(true);
        return;
      }

      const payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret: process.env.JWT_ACCESS_SECRET || 'dev-access-secret',
      });

      const dbUser = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, role: true, isActive: true, suspendedUntil: true },
      });

      if (!dbUser || !dbUser.isActive || (dbUser.suspendedUntil && dbUser.suspendedUntil > new Date())) {
        this.logger.warn(`Socket rechazado por cuenta desactivada/suspendida: ${payload.sub}`);
        client.disconnect(true);
        return;
      }

      const user: AuthenticatedUser = {
        userId: dbUser.id,
        role: dbUser.role,
        driverId: payload.driverId ?? null,
        email: payload.email ?? null,
        phone: payload.phone ?? null,
      };

      await client.join(SOCKET_ROOMS.user(user.userId));

      if (user.role === UserRole.DRIVER || user.driverId) {
        const driver = user.driverId
          ? await this.prisma.driver.findUnique({
              where: { id: user.driverId },
              select: {
                id: true,
                isOnline: true,
                isAvailable: true,
                status: true,
                isVerified: true,
                verificationStatus: true,
                billingStatus: true,
                walletBalanceMxn: true,
              },
            })
          : await this.prisma.driver.findUnique({
              where: { userId: user.userId },
              select: {
                id: true,
                isOnline: true,
                isAvailable: true,
                status: true,
                isVerified: true,
                verificationStatus: true,
                billingStatus: true,
                walletBalanceMxn: true,
              },
            });

        if (driver) {
          user.driverId = driver.id;
          await client.join(SOCKET_ROOMS.driver(driver.id));
          const walletBalanceMxn = Number(driver.walletBalanceMxn ?? 0);
          const canReceiveRides =
            driver.isVerified &&
            driver.verificationStatus.toUpperCase() === 'APPROVED' &&
            driver.status !== DriverStatus.SUSPENDED &&
            driver.billingStatus.toUpperCase() !== 'FROZEN' &&
            walletBalanceMxn > -5;
          if (
            canReceiveRides &&
            ((driver.isOnline && driver.isAvailable) ||
              driver.status === DriverStatus.AVAILABLE)
          ) {
            await client.join(SOCKET_ROOMS.driversOnline());
          }
        }
      }

      client.data.user = user;
      this.logger.debug(
        `Socket conectado: ${client.id} (user=${user.userId}, driver=${user.driverId ?? 'none'})`,
      );
    } catch {
      this.logger.warn(`Socket rechazado por JWT inválido: ${client.id}`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    const user = client.data.user as AuthenticatedUser | undefined;
    this.logger.debug(`Socket desconectado: ${client.id} (user=${user?.userId ?? 'anon'})`);
  }

  @SubscribeMessage(SOCKET_EVENTS.RIDE_JOIN)
  async handleJoinRide(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { rideId: string },
  ) {
    const user = client.data.user as AuthenticatedUser | undefined;
    if (!user || !body?.rideId) {
      return { ok: false, error: 'Solicitud inválida' };
    }

    const ride = await this.prisma.ride.findUnique({
      where: { id: body.rideId },
      select: { id: true, passengerId: true, driverId: true },
    });

    if (!ride) {
      return { ok: false, error: 'Viaje no encontrado' };
    }

    const isAuthorized =
      ride.passengerId === user.userId ||
      (user.driverId !== null && ride.driverId === user.driverId);

    if (!isAuthorized) {
      return { ok: false, error: 'No autorizado para escuchar este viaje' };
    }

    await client.join(SOCKET_ROOMS.ride(ride.id));
    return { ok: true, room: SOCKET_ROOMS.ride(ride.id) };
  }

  @SubscribeMessage(SOCKET_EVENTS.RIDE_LEAVE)
  async handleLeaveRide(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { rideId: string },
  ) {
    if (body?.rideId) {
      await client.leave(SOCKET_ROOMS.ride(body.rideId));
    }
    return { ok: true };
  }

  @SubscribeMessage(SOCKET_EVENTS.DRIVER_LOCATION)
  async handleDriverLocation(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: DriverLocationUpdateDto,
  ) {
    return this.processDriverLocation(client, body);
  }

  @SubscribeMessage(SOCKET_EVENTS.DRIVER_LOCATION_UPDATE)
  async handleDriverLocationUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: DriverLocationUpdateDto,
  ) {
    return this.processDriverLocation(client, body);
  }

  private async processDriverLocation(client: Socket, body: DriverLocationUpdateDto) {
    const user = client.data.user as AuthenticatedUser | undefined;
    if (!user?.driverId) {
      return { ok: false, error: 'Solo conductores registrados pueden emitir ubicación GPS' };
    }

    return sendRpc(this.geoClient, GEO_PATTERNS.UPDATE_DRIVER_LOCATION, {
      userId: user.userId,
      driverId: user.driverId,
      ...body,
    });
  }

  @SubscribeMessage(SOCKET_EVENTS.PASSENGER_WATCH_NEARBY)
  async handleWatchNearby(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { lat: number; lng: number; radiusKm?: number },
  ) {
    const user = client.data.user as AuthenticatedUser | undefined;
    if (!user) return { ok: false };

    const drivers = await sendRpc(this.geoClient, GEO_PATTERNS.NEARBY_DRIVERS, {
      lat: body.lat,
      lng: body.lng,
      radiusKm: body.radiusKm ?? 4,
    });

    client.emit(SOCKET_EVENTS.GEO_NEARBY_DRIVERS, drivers);
    return { ok: true, count: Array.isArray(drivers) ? drivers.length : 0 };
  }

  @SubscribeMessage(SOCKET_EVENTS.CHAT_SEND)
  async handleChatSend(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { rideId: string; body: string },
  ) {
    const user = client.data.user as AuthenticatedUser | undefined;
    if (!user || !body?.rideId || !body?.body?.trim()) {
      return { ok: false, error: 'Mensaje inválido' };
    }

    const message = await sendRpc(this.chatClient, CHAT_SAFETY_PATTERNS.SEND_MESSAGE, {
      rideId: body.rideId,
      senderId: user.userId,
      driverId: user.driverId,
      body: body.body.trim(),
    });

    return { ok: true, message };
  }

  @SubscribeMessage(SOCKET_EVENTS.CHAT_TYPING)
  handleChatTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { rideId: string; isTyping: boolean },
  ) {
    const user = client.data.user as AuthenticatedUser | undefined;
    if (!user || !body?.rideId) return;

    const rideRoom = SOCKET_ROOMS.ride(body.rideId);
    if (!client.rooms.has(rideRoom)) return;

    client.to(rideRoom).emit(SOCKET_EVENTS.CHAT_TYPING, {
      rideId: body.rideId,
      userId: user.userId,
      isTyping: Boolean(body.isTyping),
    });
  }

  private extractToken(client: Socket): string | null {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.length > 0) {
      return authToken.replace(/^Bearer\s+/i, '');
    }

    const headerAuth = client.handshake.headers?.authorization;
    if (typeof headerAuth === 'string' && headerAuth.length > 0) {
      return headerAuth.replace(/^Bearer\s+/i, '');
    }

    return null;
  }
}
