import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import { DriverStatus, OfferStatus, PaymentMethod, RideStatus } from '@prisma/client';
import { randomInt } from 'crypto';
import {
  CreateRideDto,
  CreateRideOfferDto,
  NOTIFICATION_EVENTS,
  REALTIME_CHANNEL,
  RateRideDto,
  SERVICE_TOKENS,
  SOCKET_EVENTS,
  SOCKET_ROOMS,
  UpdateRideDestinationDto,
  UpdateRideStatusDto,
  calculateFairFare,
  calculateHaversineKm,
  throwRpcHttpError,
  validateOfferAgainstFare,
} from '@app/common';
import { PrismaService } from '@app/database';
import { RedisService } from '@app/redis';

const ACTIVE_RIDE_STATUSES: RideStatus[] = [
  RideStatus.SEARCHING,
  RideStatus.APPROACHING_PICKUP,
  RideStatus.ARRIVED_AT_PICKUP,
  RideStatus.IN_TRIP,
];

@Injectable()
export class RidesBiddingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
    @Inject(SERVICE_TOKENS.NOTIFICATIONS) private readonly notificationsClient: ClientProxy,
  ) {}

  async createRide(passengerId: string, dto: CreateRideDto) {
    const passenger = await this.prisma.user.findUnique({ where: { id: passengerId } });
    if (!passenger) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Pasajero no encontrado');
    }

    if (passenger.suspendedUntil && passenger.suspendedUntil > new Date()) {
      throwRpcHttpError(
        HttpStatus.FORBIDDEN,
        `Tu cuenta está suspendida temporalmente hasta ${passenger.suspendedUntil.toISOString()} por cancelaciones reiteradas`,
      );
    }

    const existingActive = await this.prisma.ride.findFirst({
      where: { passengerId, status: { in: ACTIVE_RIDE_STATUSES } },
      select: { id: true, status: true },
    });

    if (existingActive) {
      throwRpcHttpError(
        HttpStatus.CONFLICT,
        'Ya tienes un viaje activo en curso. Recupéralo en GET /rides/active.',
      );
    }

    let suggestedFareMxn = dto.suggestedFareMxn ?? 50;
    let distanceKm: number | null = null;
    if (dto.destLat !== undefined && dto.destLng !== undefined) {
      distanceKm = calculateHaversineKm(dto.pickupLat, dto.pickupLng, dto.destLat, dto.destLng);
      const fare = calculateFairFare(distanceKm);
      suggestedFareMxn = dto.suggestedFareMxn ?? fare.suggestedFareMxn;
    }

    const pinCode = String(randomInt(1000, 9999));

    const ride = await this.prisma.ride.create({
      data: {
        passengerId,
        pickupAddress: dto.pickupAddress,
        pickupReference: dto.pickupReference,
        pickupLat: dto.pickupLat,
        pickupLng: dto.pickupLng,
        destAddress: dto.destAddress,
        destLat: dto.destLat,
        destLng: dto.destLng,
        distanceKm,
        suggestedFareMxn,
        paymentMethod: dto.paymentMethod ?? PaymentMethod.CASH,
        pinCode,
        status: RideStatus.SEARCHING,
      },
      include: {
        passenger: { select: { id: true, name: true } },
      },
    });

    await this.redis.publishRealtime(REALTIME_CHANNEL, {
      room: SOCKET_ROOMS.driversAvailable(),
      event: SOCKET_EVENTS.RIDE_NEW_REQUEST,
      data: {
        rideId: ride.id,
        pickupAddress: ride.pickupAddress,
        pickupReference: ride.pickupReference,
        pickupLat: ride.pickupLat,
        pickupLng: ride.pickupLng,
        destAddress: ride.destAddress,
        destLat: ride.destLat,
        destLng: ride.destLng,
        suggestedFareMxn: Number(ride.suggestedFareMxn),
        paymentMethod: ride.paymentMethod,
        createdAt: ride.createdAt,
      },
    });

    return ride;
  }

  async createOffer(payload: {
    rideId: string;
    userId: string;
    driverId?: string | null;
  } & CreateRideOfferDto) {
    const driver = payload.driverId
      ? await this.prisma.driver.findUnique({
          where: { id: payload.driverId },
          include: { user: { select: { name: true } } },
        })
      : await this.prisma.driver.findUnique({
          where: { userId: payload.userId },
          include: { user: { select: { name: true } } },
        });

    if (!driver) {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'Solo taxistas registrados pueden enviar ofertas');
    }

    if (driver.status !== DriverStatus.AVAILABLE) {
      throwRpcHttpError(
        HttpStatus.BAD_REQUEST,
        'Debes estar en estado AVAILABLE para enviar cotizaciones',
      );
    }

    const ride = await this.prisma.ride.findUnique({ where: { id: payload.rideId } });
    if (!ride) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Solicitud de viaje no encontrada');
    }

    if (ride.status !== RideStatus.SEARCHING) {
      throwRpcHttpError(HttpStatus.CONFLICT, 'Esta solicitud ya no acepta ofertas');
    }

    const fareCheck = validateOfferAgainstFare(
      payload.offeredPriceMxn,
      Number(ride.suggestedFareMxn),
    );
    if (!fareCheck.valid) {
      throwRpcHttpError(
        HttpStatus.BAD_REQUEST,
        `Oferta fuera del rango justo permitido ($${fareCheck.minAllowedMxn} - $${fareCheck.maxAllowedMxn} MXN)`,
      );
    }

    const ttlSeconds = Number(this.config.get<string>('OFFER_TTL_SECONDS', '120'));
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    const offer = await this.prisma.rideOffer.create({
      data: {
        rideId: ride.id,
        driverId: driver.id,
        offeredPriceMxn: payload.offeredPriceMxn,
        etaMinutes: payload.etaMinutes,
        note: payload.note,
        status: OfferStatus.PENDING,
        expiresAt,
      },
      include: {
        driver: {
          include: { user: { select: { name: true } } },
        },
      },
    });

    const offerEventPayload = {
      offerId: offer.id,
      rideId: ride.id,
      offeredPriceMxn: Number(offer.offeredPriceMxn),
      etaMinutes: offer.etaMinutes,
      note: offer.note,
      expiresAt: offer.expiresAt,
      driver: {
        id: driver.id,
        name: driver.user.name,
        taxiNumber: driver.taxiNumber,
        concessionPlate: driver.concessionPlate,
        vehicleModel: driver.vehicleModel,
        driverPhotoUrl: driver.driverPhotoUrl,
        taxiPhotoUrl: driver.taxiPhotoUrl,
        ratingAvg: driver.ratingAvg,
        completedTrips: driver.completedTrips,
      },
    };

    await Promise.all([
      this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.user(ride.passengerId),
        event: SOCKET_EVENTS.RIDE_OFFER_RECEIVED,
        data: offerEventPayload,
      }),
      this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.ride(ride.id),
        event: SOCKET_EVENTS.RIDE_OFFER_RECEIVED,
        data: offerEventPayload,
      }),
    ]);

    this.notificationsClient.emit(NOTIFICATION_EVENTS.OFFER_CREATED, {
      rideId: ride.id,
      passengerId: ride.passengerId,
      driverName: driver.user.name,
      taxiNumber: driver.taxiNumber,
      offeredPriceMxn: Number(offer.offeredPriceMxn),
      etaMinutes: offer.etaMinutes,
    });

    return offer;
  }

  async acceptOffer(rideId: string, offerId: string, passengerId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const ride = await tx.ride.findUnique({ where: { id: rideId } });
      if (!ride || ride.passengerId !== passengerId) {
        throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado');
      }

      if (ride.status !== RideStatus.SEARCHING) {
        throwRpcHttpError(HttpStatus.CONFLICT, 'El viaje ya fue asignado o cancelado');
      }

      const offer = await tx.rideOffer.findUnique({
        where: { id: offerId },
        include: { driver: true },
      });

      if (!offer || offer.rideId !== rideId) {
        throwRpcHttpError(HttpStatus.NOT_FOUND, 'Oferta no encontrada para este viaje');
      }

      if (offer.status !== OfferStatus.PENDING || offer.expiresAt < new Date()) {
        throwRpcHttpError(HttpStatus.CONFLICT, 'La oferta ya expiró o no está disponible');
      }

      // Actualización atómica condicional (optimistic concurrency guard)
      const updatedCount = await tx.ride.updateMany({
        where: { id: rideId, status: RideStatus.SEARCHING },
        data: {
          driverId: offer.driverId,
          agreedFareMxn: offer.offeredPriceMxn,
          status: RideStatus.APPROACHING_PICKUP,
          acceptedAt: new Date(),
        },
      });

      if (updatedCount.count !== 1) {
        throwRpcHttpError(HttpStatus.CONFLICT, 'El viaje ya fue tomado en otra transacción');
      }

      await tx.rideOffer.update({
        where: { id: offer.id },
        data: { status: OfferStatus.ACCEPTED },
      });

      await tx.rideOffer.updateMany({
        where: { rideId, id: { not: offer.id }, status: OfferStatus.PENDING },
        data: { status: OfferStatus.EXPIRED },
      });

      await tx.driver.update({
        where: { id: offer.driverId },
        data: { status: DriverStatus.BUSY },
      });

      return tx.ride.findUniqueOrThrow({
        where: { id: rideId },
        include: {
          driver: { include: { user: { select: { name: true, phone: true } } } },
          passenger: { select: { id: true, name: true, phone: true } },
        },
      });
    });

    await this.broadcastRideStatus(result);
    return result;
  }

  async rejectOffer(rideId: string, offerId: string, passengerId: string) {
    const ride = await this.prisma.ride.findUnique({ where: { id: rideId } });
    if (!ride || ride.passengerId !== passengerId) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado');
    }

    const updated = await this.prisma.rideOffer.updateMany({
      where: { id: offerId, rideId, status: OfferStatus.PENDING },
      data: { status: OfferStatus.REJECTED },
    });

    if (updated.count === 0) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Oferta pendiente no encontrada');
    }

    return { rejected: true, offerId };
  }

  async updateDestination(
    rideId: string,
    passengerId: string,
    dto: UpdateRideDestinationDto,
  ) {
    const ride = await this.prisma.ride.findUnique({ where: { id: rideId } });
    if (!ride || ride.passengerId !== passengerId) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado');
    }

    if (!ACTIVE_RIDE_STATUSES.includes(ride.status)) {
      throwRpcHttpError(HttpStatus.BAD_REQUEST, 'No se puede cambiar destino en un viaje cerrado');
    }

    const distanceKm = calculateHaversineKm(ride.pickupLat, ride.pickupLng, dto.destLat, dto.destLng);

    const updated = await this.prisma.ride.update({
      where: { id: rideId },
      data: {
        destAddress: dto.destAddress,
        destLat: dto.destLat,
        destLng: dto.destLng,
        distanceKm,
      },
    });

    await this.redis.publishRealtime(REALTIME_CHANNEL, {
      room: SOCKET_ROOMS.ride(rideId),
      event: SOCKET_EVENTS.RIDE_STATUS_CHANGED,
      data: {
        rideId: updated.id,
        status: updated.status,
        destAddress: updated.destAddress,
        destLat: updated.destLat,
        destLng: updated.destLng,
      },
    });

    return updated;
  }

  async updateStatus(payload: {
    rideId: string;
    userId: string;
    driverId?: string | null;
  } & UpdateRideStatusDto) {
    const driver = payload.driverId
      ? await this.prisma.driver.findUnique({ where: { id: payload.driverId } })
      : await this.prisma.driver.findUnique({ where: { userId: payload.userId } });

    if (!driver) {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'Solo el taxista asignado puede cambiar el estado');
    }

    const ride = await this.prisma.ride.findUnique({ where: { id: payload.rideId } });
    if (!ride || ride.driverId !== driver.id) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado o no asignado a este taxista');
    }

    const validTransitions: Record<RideStatus, RideStatus[]> = {
      [RideStatus.SEARCHING]: [],
      [RideStatus.APPROACHING_PICKUP]: [RideStatus.ARRIVED_AT_PICKUP],
      [RideStatus.ARRIVED_AT_PICKUP]: [RideStatus.IN_TRIP],
      [RideStatus.IN_TRIP]: [RideStatus.COMPLETED],
      [RideStatus.COMPLETED]: [],
      [RideStatus.CANCELLED]: [],
    };

    if (!validTransitions[ride.status].includes(payload.status)) {
      throwRpcHttpError(
        HttpStatus.BAD_REQUEST,
        `Transición inválida de ${ride.status} a ${payload.status}`,
      );
    }

    if (payload.status === RideStatus.IN_TRIP) {
      if (!payload.pinCode || payload.pinCode !== ride.pinCode) {
        throwRpcHttpError(
          HttpStatus.BAD_REQUEST,
          'PIN de abordaje de 4 dígitos incorrecto',
        );
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextRide = await tx.ride.update({
        where: { id: ride.id },
        data: {
          status: payload.status,
          ...(payload.status === RideStatus.ARRIVED_AT_PICKUP ? { arrivedAt: new Date() } : {}),
          ...(payload.status === RideStatus.IN_TRIP ? { startedAt: new Date() } : {}),
          ...(payload.status === RideStatus.COMPLETED ? { completedAt: new Date() } : {}),
        },
      });

      if (payload.status === RideStatus.COMPLETED) {
        await tx.driver.update({
          where: { id: driver.id },
          data: {
            status: DriverStatus.AVAILABLE,
            completedTrips: { increment: 1 },
          },
        });

        await tx.rideShareLink.updateMany({
          where: { rideId: ride.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      return nextRide;
    });

    await this.broadcastRideStatus(updated);

    if (payload.status === RideStatus.ARRIVED_AT_PICKUP) {
      this.notificationsClient.emit(NOTIFICATION_EVENTS.RIDE_ARRIVED, {
        rideId: updated.id,
        passengerId: updated.passengerId,
        taxiNumber: driver.taxiNumber,
      });
    }

    return updated;
  }

  async cancelRide(payload: {
    rideId: string;
    userId: string;
    driverId?: string | null;
    cancelReason: string;
  }) {
    const ride = await this.prisma.ride.findUnique({ where: { id: payload.rideId } });
    if (!ride) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado');
    }

    const isPassenger = ride.passengerId === payload.userId;
    const isDriver = Boolean(payload.driverId && ride.driverId === payload.driverId);
    if (!isPassenger && !isDriver) {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'No estás autorizado para cancelar este viaje');
    }

    if (ride.status === RideStatus.COMPLETED || ride.status === RideStatus.CANCELLED) {
      throwRpcHttpError(HttpStatus.CONFLICT, 'El viaje ya fue finalizado o cancelado');
    }

    const shouldStrikePassenger =
      isPassenger &&
      (ride.status === RideStatus.APPROACHING_PICKUP ||
        ride.status === RideStatus.ARRIVED_AT_PICKUP);

    const maxStrikes = Number(this.config.get<string>('MAX_CANCELLATION_STRIKES', '3'));
    const suspensionHours = Number(this.config.get<string>('SUSPENSION_HOURS', '24'));

    const { cancelledRide, strikeInfo } = await this.prisma.$transaction(async (tx) => {
      const updatedRide = await tx.ride.update({
        where: { id: ride.id },
        data: {
          status: RideStatus.CANCELLED,
          cancelReason: payload.cancelReason,
          cancelledBy: isPassenger ? 'PASSENGER' : 'DRIVER',
          cancelledAt: new Date(),
        },
      });

      await tx.rideShareLink.updateMany({
        where: { rideId: ride.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await tx.rideOffer.updateMany({
        where: { rideId: ride.id, status: OfferStatus.PENDING },
        data: { status: OfferStatus.EXPIRED },
      });

      if (ride.driverId) {
        await tx.driver.update({
          where: { id: ride.driverId },
          data: { status: DriverStatus.AVAILABLE },
        });
      }

      let strikeSummary: { cancellationStrikes: number; suspendedUntil: Date | null } | null = null;
      if (shouldStrikePassenger) {
        const user = await tx.user.findUniqueOrThrow({ where: { id: ride.passengerId } });
        const nextStrikes = user.cancellationStrikes + 1;
        const suspendedUntil =
          nextStrikes >= maxStrikes
            ? new Date(Date.now() + suspensionHours * 60 * 60 * 1000)
            : user.suspendedUntil;

        strikeSummary = await tx.user.update({
          where: { id: ride.passengerId },
          data: { cancellationStrikes: nextStrikes, suspendedUntil },
          select: { cancellationStrikes: true, suspendedUntil: true },
        });
      }

      return { cancelledRide: updatedRide, strikeInfo: strikeSummary };
    });

    await this.broadcastRideStatus(cancelledRide);

    this.notificationsClient.emit(NOTIFICATION_EVENTS.RIDE_CANCELLED, {
      rideId: cancelledRide.id,
      passengerId: cancelledRide.passengerId,
      driverId: cancelledRide.driverId,
      cancelledBy: payload.userId,
      cancelReason: payload.cancelReason,
    });

    return { ride: cancelledRide, strikeInfo };
  }

  async rateRide(rideId: string, fromUserId: string, dto: RateRideDto) {
    const ride = await this.prisma.ride.findUnique({
      where: { id: rideId },
      include: { driver: true },
    });

    if (!ride) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado');
    }

    if (ride.status !== RideStatus.COMPLETED) {
      throwRpcHttpError(HttpStatus.BAD_REQUEST, 'Solo puedes calificar viajes completados');
    }

    if (!ride.driver) {
      throwRpcHttpError(HttpStatus.BAD_REQUEST, 'El viaje no tiene conductor asignado');
    }

    let toUserId: string;
    const isPassenger = ride.passengerId === fromUserId;
    const isDriver = ride.driver.userId === fromUserId;

    if (isPassenger) {
      toUserId = ride.driver.userId;
    } else if (isDriver) {
      toUserId = ride.passengerId;
    } else {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'No participaste en este viaje');
    }

    return this.prisma.$transaction(async (tx) => {
      const rating = await tx.rideRating.upsert({
        where: { rideId_fromUserId: { rideId, fromUserId } },
        update: {
          stars: dto.stars,
          tags: dto.tags ?? [],
          comment: dto.comment,
        },
        create: {
          rideId,
          fromUserId,
          toUserId,
          stars: dto.stars,
          tags: dto.tags ?? [],
          comment: dto.comment,
        },
      });

      if (isPassenger && ride.driverId) {
        const aggregate = await tx.rideRating.aggregate({
          where: { toUserId: ride.driver!.userId },
          _avg: { stars: true },
        });
        await tx.driver.update({
          where: { id: ride.driverId },
          data: { ratingAvg: Number((aggregate._avg.stars ?? 5).toFixed(2)) },
        });
      }

      return rating;
    });
  }

  async getActiveRide(userId: string, driverId?: string | null) {
    return this.prisma.ride.findFirst({
      where: {
        status: { in: ACTIVE_RIDE_STATUSES },
        OR: [{ passengerId: userId }, ...(driverId ? [{ driverId }] : [])],
      },
      include: {
        driver: {
          include: { user: { select: { name: true, phone: true } } },
        },
        passenger: { select: { id: true, name: true, phone: true } },
        offers: {
          where: { status: OfferStatus.PENDING, expiresAt: { gt: new Date() } },
          include: {
            driver: { include: { user: { select: { name: true } } } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getHistory(userId: string, driverId?: string | null) {
    return this.prisma.ride.findMany({
      where: {
        status: { in: [RideStatus.COMPLETED, RideStatus.CANCELLED] },
        OR: [{ passengerId: userId }, ...(driverId ? [{ driverId }] : [])],
      },
      include: {
        driver: {
          include: { user: { select: { name: true } } },
        },
        ratings: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async getRideById(rideId: string, userId: string, driverId?: string | null) {
    const ride = await this.prisma.ride.findUnique({
      where: { id: rideId },
      include: {
        driver: { include: { user: { select: { name: true, phone: true } } } },
        passenger: { select: { id: true, name: true, phone: true } },
        offers: true,
        ratings: true,
      },
    });

    if (!ride) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado');
    }

    const isAuthorized = ride.passengerId === userId || (driverId && ride.driverId === driverId);
    if (!isAuthorized) {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'No autorizado para consultar este viaje');
    }

    return ride;
  }

  private async broadcastRideStatus(ride: {
    id: string;
    status: RideStatus;
    passengerId: string;
    driverId: string | null;
    agreedFareMxn: unknown;
    cancelReason: string | null;
  }) {
    const payload = {
      rideId: ride.id,
      status: ride.status,
      driverId: ride.driverId,
      agreedFareMxn: ride.agreedFareMxn ? Number(ride.agreedFareMxn) : null,
      cancelReason: ride.cancelReason,
      updatedAt: new Date().toISOString(),
    };

    const rooms = [SOCKET_ROOMS.ride(ride.id), SOCKET_ROOMS.user(ride.passengerId)];
    if (ride.driverId) {
      rooms.push(SOCKET_ROOMS.driver(ride.driverId));
    }

    await Promise.all(
      rooms.map((room) =>
        this.redis.publishRealtime(REALTIME_CHANNEL, {
          room,
          event: SOCKET_EVENTS.RIDE_STATUS_CHANGED,
          data: payload,
        }),
      ),
    );
  }
}
