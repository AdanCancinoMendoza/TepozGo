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
  room: string;
  event: string;
  data: unknown;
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
        if (envelope.room && envelope.event) {
          this.server.to(envelope.room).emit(envelope.event, envelope.data);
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

      const user: AuthenticatedUser = {
        userId: payload.sub,
        role: payload.role,
        driverId: payload.driverId ?? null,
        email: payload.email ?? null,
        phone: payload.phone ?? null,
      };

      client.data.user = user;
      await client.join(SOCKET_ROOMS.user(user.userId));

      if (user.driverId) {
        await client.join(SOCKET_ROOMS.driver(user.driverId));
        await client.join(SOCKET_ROOMS.driversAvailable());
      }

      this.logger.debug(`Socket conectado: ${client.id} (user=${user.userId})`);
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

  @SubscribeMessage(SOCKET_EVENTS.DRIVER_LOCATION_UPDATE)
  async handleDriverLocationUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: DriverLocationUpdateDto,
  ) {
    const user = client.data.user as AuthenticatedUser | undefined;
    if (!user?.driverId) {
      return { ok: false, error: 'Solo conductores registrados pueden emitir ubicación GPS' };
    }

    return sendRpc(this.geoClient, GEO_PATTERNS.UPDATE_DRIVER_LOCATION, {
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

    client.to(SOCKET_ROOMS.ride(body.rideId)).emit(SOCKET_EVENTS.CHAT_TYPING, {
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
