import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import { DriverStatus, OfferStatus, PaymentMethod, RideStatus } from '@prisma/client';
import { randomInt } from 'crypto';
import {
  CreateRideDto,
  CreateRideOfferDto,
  NOTIFICATION_EVENTS,
  NearbyRidesQueryDto,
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
    const passengerCount = Math.max(1, Math.min(4, Math.round(Number(dto.passengerCount ?? 1))));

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
        passengerCount,
        paymentMethod: dto.paymentMethod ?? PaymentMethod.CASH,
        pinCode,
        status: RideStatus.SEARCHING,
      },
      include: {
        passenger: { select: { id: true, name: true, phone: true, ratingAvg: true } },
      },
    });

    // Unir automáticamente los sockets del pasajero a la sala del viaje
    await this.redis.publishRealtime(REALTIME_CHANNEL, {
      action: 'join_room',
      targetRoom: SOCKET_ROOMS.user(passengerId),
      room: SOCKET_ROOMS.ride(ride.id),
    });

    const matchedZone = await this.findMatchingServiceZone(dto.pickupLat, dto.pickupLng);

    const newRequestPayload = {
      rideId: ride.id,
      passengerName: ride.passenger.name,
      passengerRatingAvg: ride.passenger.ratingAvg,
      pickupAddress: ride.pickupAddress,
      pickupReference: ride.pickupReference,
      pickupLat: ride.pickupLat,
      pickupLng: ride.pickupLng,
      destAddress: ride.destAddress,
      destLat: ride.destLat,
      destLng: ride.destLng,
      suggestedFareMxn: Number(ride.suggestedFareMxn),
      passengerCount: ride.passengerCount ?? 1,
      distanceKm: ride.distanceKm !== null ? Number(ride.distanceKm) : 0,
      zoneId: matchedZone?.id ?? null,
      zoneName: matchedZone?.name ?? null,
      pickupSurchargeEnabled: matchedZone?.pickupSurchargeEnabled ?? false,
      freePickupKm: matchedZone?.freePickupKm ?? 1,
      pickupSurchargePerKmMxn: matchedZone ? Number(matchedZone.pickupSurchargePerKmMxn) : 6,
    };

    // Emitir a choferes online y disponibles de la zona de cobertura o dentro del radio
    const dispatchRadiusKm = matchedZone ? Math.max(6, matchedZone.radiusKm) : 6;
    const nearbyDriverIds = await this.findNearbyOnlineDriverIds(
      dto.pickupLat,
      dto.pickupLng,
      dispatchRadiusKm,
      matchedZone?.id ?? null,
    );
    if (nearbyDriverIds.length > 0) {
      await Promise.all(
        nearbyDriverIds.map((driverId) =>
          this.redis.publishRealtime(REALTIME_CHANNEL, {
            room: SOCKET_ROOMS.driver(driverId),
            event: SOCKET_EVENTS.RIDE_NEW_REQUEST,
            data: newRequestPayload,
          }),
        ),
      );
    } else if (!matchedZone) {
      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.driversOnline(),
        event: SOCKET_EVENTS.RIDE_NEW_REQUEST,
        data: newRequestPayload,
      });
    }

    // Enviar notificación Push FCM a los taxistas disponibles (para viajes normales y Taxi Exprés)
    const lowerDest = `${ride.destAddress ?? ''} ${ride.pickupReference ?? ''}`.toLowerCase();
    const isExpress = lowerDest.includes('exprés') || lowerDest.includes('expres');
    this.notificationsClient.emit(NOTIFICATION_EVENTS.RIDE_REQUESTED, {
      rideId: ride.id,
      passengerName: ride.passenger.name,
      pickupAddress: ride.pickupAddress,
      destAddress: ride.destAddress ?? '',
      suggestedFareMxn: Number(ride.suggestedFareMxn),
      passengerCount: ride.passengerCount ?? 1,
      isExpress,
      driverIds: nearbyDriverIds,
    });

    return this.formatRideResponse(ride);
  }

  async getNearbyRides(
    query: NearbyRidesQueryDto & { userId?: string; driverId?: string | null },
  ) {
    const radiusKm = query.radiusKm ?? 5;
    const recentCutoff = new Date(Date.now() - 30 * 60 * 1000);

    // Obtener la zona asignada del taxista que consulta (si tiene una)
    let driverZoneId: string | null = null;
    if (query.driverId || query.userId) {
      const driver = query.driverId
        ? await this.prisma.driver.findUnique({
            where: { id: query.driverId },
            select: { zoneId: true },
          })
        : await this.prisma.driver.findUnique({
            where: { userId: query.userId! },
            select: { zoneId: true },
          });
      driverZoneId = driver?.zoneId ?? null;
    }

    const searchingRides = await this.prisma.ride.findMany({
      where: {
        status: RideStatus.SEARCHING,
        createdAt: { gt: recentCutoff },
      },
      include: {
        passenger: { select: { id: true, name: true, ratingAvg: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const activeZones = await this.prisma.serviceZone.findMany({
      where: { isActive: true },
    });

    return searchingRides
      .map((ride) => {
        const pickupDistanceKm = calculateHaversineKm(
          query.lat,
          query.lng,
          ride.pickupLat,
          ride.pickupLng,
        );
        const zone = this.matchZoneFromList(activeZones, ride.pickupLat, ride.pickupLng);

        // Si el viaje cayó en una zona y el taxista pertenece a OTRA zona distinta, no mostrarlo
        if (zone && driverZoneId && driverZoneId !== zone.id) {
          return null;
        }

        const effectiveRadius = zone
          ? driverZoneId === zone.id
            ? Math.max(radiusKm, zone.radiusKm * 1.5)
            : Math.max(radiusKm, zone.radiusKm)
          : radiusKm;
        if (pickupDistanceKm > effectiveRadius) return null;

        const pickupSurchargeMxn = this.computePickupSurchargeMxn(pickupDistanceKm, zone);
        const baseSuggested = Number(ride.suggestedFareMxn);

        return {
          rideId: ride.id,
          passengerName: ride.passenger.name,
          passengerRatingAvg: ride.passenger.ratingAvg,
          pickupAddress: ride.pickupAddress,
          pickupReference: ride.pickupReference,
          pickupLat: ride.pickupLat,
          pickupLng: ride.pickupLng,
          destAddress: ride.destAddress,
          destLat: ride.destLat,
          destLng: ride.destLng,
          suggestedFareMxn: baseSuggested + pickupSurchargeMxn,
          pickupSurchargeMxn,
          passengerCount: ride.passengerCount ?? 1,
          zoneId: zone?.id ?? null,
          zoneName: zone?.name ?? null,
          pickupSurchargeEnabled: zone?.pickupSurchargeEnabled ?? false,
          freePickupKm: zone?.freePickupKm ?? 1,
          pickupSurchargePerKmMxn: zone ? Number(zone.pickupSurchargePerKmMxn) : 6,
          distanceKm: ride.distanceKm !== null ? Number(ride.distanceKm) : 0,
          pickupDistanceKm,
          createdAt: ride.createdAt,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => a.pickupDistanceKm - b.pickupDistanceKm);
  }

  async createOffer(payload: {
    rideId: string;
    userId: string;
    driverId?: string | null;
  } & CreateRideOfferDto) {
    const driver = payload.driverId
      ? await this.prisma.driver.findUnique({
          where: { id: payload.driverId },
          include: { user: { select: { name: true, phone: true, isActive: true, suspendedUntil: true } } },
        })
      : await this.prisma.driver.findUnique({
          where: { userId: payload.userId },
          include: { user: { select: { name: true, phone: true, isActive: true, suspendedUntil: true } } },
        });

    if (!driver) {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'Solo taxistas registrados pueden enviar ofertas');
    }

    if (
      !driver.user.isActive ||
      (driver.user.suspendedUntil && driver.user.suspendedUntil > new Date()) ||
      driver.status === DriverStatus.SUSPENDED ||
      driver.verificationStatus.toUpperCase() === 'SUSPENDED'
    ) {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'Tu cuenta de conductor está suspendida o desactivada');
    }

    if (!driver.isVerified || driver.verificationStatus.toUpperCase() !== 'APPROVED') {
      throwRpcHttpError(
        HttpStatus.FORBIDDEN,
        'Tu cuenta de conductor aún no está aprobada para enviar ofertas',
      );
    }

    const walletBalanceMxn = Number(driver.walletBalanceMxn ?? 0);
    const rawCreditLimit = Number(driver.creditLimitMxn ?? 5);
    const effectiveCreditLimit =
      Number.isFinite(rawCreditLimit) && rawCreditLimit > 0 ? Math.min(rawCreditLimit, 5) : 5;
    if (
      driver.billingStatus.toUpperCase() === 'FROZEN' ||
      walletBalanceMxn <= -effectiveCreditLimit
    ) {
      throwRpcHttpError(
        HttpStatus.PAYMENT_REQUIRED,
        'Tu cuenta llegó al límite de -5 monedas. Recarga saldo para enviar ofertas',
      );
    }

    if (!driver.isAvailable && driver.status !== DriverStatus.AVAILABLE) {
      throwRpcHttpError(
        HttpStatus.BAD_REQUEST,
        'Debes estar en línea y disponible para enviar cotizaciones',
      );
    }

    const ride = await this.prisma.ride.findUnique({ where: { id: payload.rideId } });
    if (!ride) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Solicitud de viaje no encontrada');
    }

    if (ride.status !== RideStatus.SEARCHING) {
      throwRpcHttpError(HttpStatus.CONFLICT, 'Esta solicitud ya no acepta ofertas');
    }

    const isExpressWithoutDest = ride.destLat === null || ride.destLng === null;

    const existingPendingOffer = await this.prisma.rideOffer.findFirst({
      where: {
        rideId: payload.rideId,
        driverId: driver.id,
        status: OfferStatus.PENDING,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, offeredPriceMxn: true },
    });
    if (existingPendingOffer) {
      // Si antes solo atendió un Taxi Exprés ($0) y el pasajero ya definió destino en el mapa, expirar la señal $0 y permitir cotizar
      if (!isExpressWithoutDest && Number(existingPendingOffer.offeredPriceMxn) <= 0 && payload.offeredPriceMxn >= 1) {
        await this.prisma.rideOffer.update({
          where: { id: existingPendingOffer.id },
          data: { status: OfferStatus.EXPIRED },
        });
      } else {
        throwRpcHttpError(
          HttpStatus.CONFLICT,
          'Ya tienes una oferta pendiente activa para esta solicitud',
        );
      }
    }

    if (!Number.isFinite(payload.offeredPriceMxn)) {
      throwRpcHttpError(HttpStatus.BAD_REQUEST, 'Ingresa una oferta válida');
    }
    if (isExpressWithoutDest) {
      if (payload.offeredPriceMxn < 0) {
        throwRpcHttpError(HttpStatus.BAD_REQUEST, 'La oferta no puede ser negativa');
      }
    } else if (payload.offeredPriceMxn < 1) {
      throwRpcHttpError(HttpStatus.BAD_REQUEST, 'Ingresa una oferta válida mayor a $0 MXN');
    }

    const ttlSeconds = Number(this.config.get<string>('OFFER_TTL_SECONDS', '120'));
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    const offer = await this.prisma.rideOffer.create({
      data: {
        rideId: ride.id,
        driverId: driver.id,
        offeredPriceMxn: payload.offeredPriceMxn,
        etaMinutes: payload.etaMinutes,
        note:
          payload.note ||
          (payload.offeredPriceMxn <= 0 ? 'Atiendo tu llamado de Taxi Exprés' : undefined),
        status: OfferStatus.PENDING,
        expiresAt,
      },
    });

    const liveLocation = await this.redis.getDriverLocation(driver.id);

    const offerEventPayload = {
      id: offer.id,
      rideId: ride.id,
      driverId: driver.id,
      driverName: driver.user.name,
      taxiNumber: driver.taxiNumber,
      concessionPlate: driver.concessionPlate,
      vehicleModel: driver.vehicleModel,
      ratingAvg: driver.ratingAvg,
      completedTrips: driver.completedTrips,
      driverPhotoUrl: driver.driverPhotoUrl,
      phone: driver.user.phone
        ? `${driver.user.phone.slice(0, 4)}****${driver.user.phone.slice(-2)}`
        : null,
      offeredPriceMxn: Number(offer.offeredPriceMxn),
      etaMinutes: offer.etaMinutes,
      note: offer.note,
      lat: liveLocation?.lat ?? driver.currentLat ?? null,
      lng: liveLocation?.lng ?? driver.currentLng ?? null,
    };

    await Promise.all([
      this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.ride(ride.id),
        event: SOCKET_EVENTS.RIDE_OFFER_RECEIVED,
        data: offerEventPayload,
      }),
      this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.user(ride.passengerId),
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

    return {
      ...offerEventPayload,
      status: offer.status,
      expiresAt: offer.expiresAt,
      createdAt: offer.createdAt,
    };
  }

  async acceptOffer(rideId: string, offerId: string, passengerId: string) {
    const { ride, offer } = await this.prisma.$transaction(async (tx) => {
      const existingRide = await tx.ride.findUnique({ where: { id: rideId } });
      if (!existingRide || existingRide.passengerId !== passengerId) {
        throwRpcHttpError(HttpStatus.NOT_FOUND, 'Viaje no encontrado');
      }

      if (existingRide.status !== RideStatus.SEARCHING) {
        throwRpcHttpError(HttpStatus.CONFLICT, 'El viaje ya fue asignado o cancelado');
      }

      const existingOffer = await tx.rideOffer.findUnique({
        where: { id: offerId },
        include: { driver: true },
      });

      if (!existingOffer || existingOffer.rideId !== rideId) {
        throwRpcHttpError(HttpStatus.NOT_FOUND, 'Oferta no encontrada para este viaje');
      }

      if (existingOffer.status !== OfferStatus.PENDING || existingOffer.expiresAt < new Date()) {
        throwRpcHttpError(HttpStatus.CONFLICT, 'La oferta ya expiró o no está disponible');
      }

      const updatedCount = await tx.ride.updateMany({
        where: { id: rideId, status: RideStatus.SEARCHING },
        data: {
          driverId: existingOffer.driverId,
          agreedFareMxn: existingOffer.offeredPriceMxn,
          status: RideStatus.APPROACHING_PICKUP,
          acceptedAt: new Date(),
        },
      });

      if (updatedCount.count !== 1) {
        throwRpcHttpError(HttpStatus.CONFLICT, 'El viaje ya fue tomado en otra transacción');
      }

      await tx.rideOffer.update({
        where: { id: existingOffer.id },
        data: { status: OfferStatus.ACCEPTED },
      });

      await tx.rideOffer.updateMany({
        where: { rideId, id: { not: existingOffer.id }, status: OfferStatus.PENDING },
        data: { status: OfferStatus.EXPIRED },
      });

      await tx.driver.update({
        where: { id: existingOffer.driverId },
        data: { status: DriverStatus.BUSY, isAvailable: false },
      });

      const fullRide = await tx.ride.findUniqueOrThrow({
        where: { id: rideId },
        include: {
          driver: { include: { user: { select: { name: true, phone: true } } } },
          passenger: { select: { id: true, name: true, phone: true, ratingAvg: true } },
        },
      });

      return { ride: fullRide, offer: existingOffer };
    });

    const chosenDriverId = offer.driverId;

    // 1. Gestión de salas: sacar al chofer elegido de drivers:online y unir a ambos a ride:{rideId}
    await Promise.all([
      this.redis.publishRealtime(REALTIME_CHANNEL, {
        action: 'leave_room',
        targetRoom: SOCKET_ROOMS.driver(chosenDriverId),
        room: SOCKET_ROOMS.driversOnline(),
      }),
      this.redis.publishRealtime(REALTIME_CHANNEL, {
        action: 'join_room',
        targetRoom: SOCKET_ROOMS.driver(chosenDriverId),
        room: SOCKET_ROOMS.ride(ride.id),
      }),
      this.redis.publishRealtime(REALTIME_CHANNEL, {
        action: 'join_room',
        targetRoom: SOCKET_ROOMS.user(ride.passengerId),
        room: SOCKET_ROOMS.ride(ride.id),
      }),
    ]);

    // 2. Emitir ride:offer_accepted al chofer elegido
    await this.redis.publishRealtime(REALTIME_CHANNEL, {
      room: SOCKET_ROOMS.driver(chosenDriverId),
      event: SOCKET_EVENTS.RIDE_OFFER_ACCEPTED,
      data: {
        rideId: ride.id,
        offerId: offer.id,
        agreedFareMxn: Number(ride.agreedFareMxn),
        passenger: {
          id: ride.passenger.id,
          name: ride.passenger.name,
          phone: ride.passenger.phone,
          ratingAvg: ride.passenger.ratingAvg,
        },
        pickupAddress: ride.pickupAddress,
        pickupReference: ride.pickupReference,
        pickupLat: ride.pickupLat,
        pickupLng: ride.pickupLng,
        destAddress: ride.destAddress,
        destLat: ride.destLat,
        destLng: ride.destLng,
      },
    });

    // 3. Emitir ride:offer_closed a los demás taxistas conectados
    await this.redis.publishRealtime(REALTIME_CHANNEL, {
      room: SOCKET_ROOMS.driversOnline(),
      exceptRoom: SOCKET_ROOMS.driver(chosenDriverId),
      event: SOCKET_EVENTS.RIDE_OFFER_CLOSED,
      data: { rideId: ride.id },
    });

    // 4. Emitir ride:status_changed a ride:{rideId}
    await this.broadcastRideStatus(ride);

    // 5. Notificación Push FCM al taxista elegido
    this.notificationsClient.emit(NOTIFICATION_EVENTS.OFFER_ACCEPTED, {
      rideId: ride.id,
      driverId: chosenDriverId,
      passengerName: ride.passenger.name,
      pickupAddress: ride.pickupAddress,
      agreedFareMxn: Number(ride.agreedFareMxn),
    });

    return this.formatActiveRide(ride);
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
    const fareRef = calculateFairFare(distanceKm);

    const updated = await this.prisma.ride.update({
      where: { id: rideId },
      data: {
        destAddress: dto.destAddress,
        destLat: dto.destLat,
        destLng: dto.destLng,
        distanceKm,
        ...(ride.status === RideStatus.SEARCHING
          ? { suggestedFareMxn: fareRef.suggestedFareMxn }
          : {}),
      },
      include: {
        passenger: { select: { name: true, phone: true, ratingAvg: true } },
      },
    });

    // Si estaba en SEARCHING (flujo Taxi Exprés donde el pasajero ahora marcó destino en el mapa),
    // expirar las señales de atención sin precio ($0) y notificar a los taxistas para que envíen su cotización real.
    if (ride.status === RideStatus.SEARCHING) {
      const expressAttends = await this.prisma.rideOffer.findMany({
        where: {
          rideId,
          status: OfferStatus.PENDING,
          offeredPriceMxn: { lte: 0 },
        },
        select: { id: true, driverId: true },
      });

      if (expressAttends.length > 0) {
        await this.prisma.rideOffer.updateMany({
          where: { id: { in: expressAttends.map((o) => o.id) } },
          data: { status: OfferStatus.EXPIRED },
        });
      }

      const updatedRequestPayload = {
        rideId: updated.id,
        id: updated.id,
        passengerId: updated.passengerId,
        passengerName: updated.passenger.name,
        passengerPhone: updated.passenger.phone,
        passengerRatingAvg: updated.passenger.ratingAvg,
        pickupAddress: updated.pickupAddress,
        pickupReference: updated.pickupReference,
        pickupLat: updated.pickupLat,
        pickupLng: updated.pickupLng,
        destAddress: updated.destAddress,
        destLat: updated.destLat,
        destLng: updated.destLng,
        distanceKm: updated.distanceKm,
        suggestedFareMxn: Number(updated.suggestedFareMxn),
        passengerCount: updated.passengerCount ?? 1,
        paymentMethod: updated.paymentMethod,
        createdAt: updated.createdAt,
        destinationUpdated: true,
      };

      const targetRooms = new Set<string>([SOCKET_ROOMS.driversOnline()]);
      expressAttends.forEach((o) => targetRooms.add(SOCKET_ROOMS.driver(o.driverId)));

      await Promise.all(
        Array.from(targetRooms).map((room) =>
          this.redis.publishRealtime(REALTIME_CHANNEL, {
            room,
            event: SOCKET_EVENTS.RIDE_NEW_REQUEST,
            data: updatedRequestPayload,
          }),
        ),
      );
    }

    await this.redis.publishRealtime(REALTIME_CHANNEL, {
      room: SOCKET_ROOMS.ride(rideId),
      event: SOCKET_EVENTS.RIDE_STATUS_CHANGED,
      data: {
        rideId: updated.id,
        status: updated.status,
        agreedFareMxn: updated.agreedFareMxn ? Number(updated.agreedFareMxn) : null,
        pinCode: updated.pinCode,
        driverId: updated.driverId,
        destAddress: updated.destAddress,
        destLat: updated.destLat,
        destLng: updated.destLng,
      },
    });

    return this.formatRideResponse(updated);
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
        throwRpcHttpError(HttpStatus.BAD_REQUEST, 'PIN de abordaje de 4 dígitos incorrecto');
      }
    }

    const { nextRide: updated, completionFeeInfo } = await this.prisma.$transaction(async (tx) => {
      const nextRide = await tx.ride.update({
        where: { id: ride.id },
        data: {
          status: payload.status,
          ...(payload.status === RideStatus.ARRIVED_AT_PICKUP ? { arrivedAt: new Date() } : {}),
          ...(payload.status === RideStatus.IN_TRIP ? { startedAt: new Date() } : {}),
          ...(payload.status === RideStatus.COMPLETED ? { completedAt: new Date() } : {}),
        },
      });

      let feeInfo: {
        cashCollectedMxn: number;
        platformFeeMxn: number;
        remainingWalletBalanceMxn: number;
        billingStatus: string;
      } | null = null;

      if (payload.status === RideStatus.COMPLETED) {
        const parsedFee = Number(this.config.get<string>('PLATFORM_FEE_MXN', '2'));
        const feePerRideMxn = Number.isFinite(parsedFee) && parsedFee > 0 ? parsedFee : 2.0;
        const coinsPerRide = Math.max(1, Math.round(feePerRideMxn));
        const currentBalance = Number(driver.walletBalanceMxn ?? 0);
        const rawCreditLimit = Number(driver.creditLimitMxn ?? 5);
        const creditLimit =
          Number.isFinite(rawCreditLimit) && rawCreditLimit > 0 ? Math.min(rawCreditLimit, 5) : 5;
        const nextBalance = Number((currentBalance - feePerRideMxn).toFixed(2));
        const nextBillingStatus =
          nextBalance <= -creditLimit
            ? 'FROZEN'
            : nextBalance <= 5
              ? 'LOW_BALANCE'
              : 'ACTIVE';
        const willBeOnline = driver.isOnline && nextBillingStatus !== 'FROZEN';

        await tx.driver.update({
          where: { id: driver.id },
          data: {
            status: willBeOnline ? DriverStatus.AVAILABLE : DriverStatus.OFFLINE,
            isOnline: willBeOnline,
            isAvailable: willBeOnline,
            completedTrips: { increment: 1 },
            walletBalanceMxn: nextBalance,
            billingStatus: nextBillingStatus,
          },
        });

        await tx.user.update({
          where: { id: driver.userId },
          data: { coinsBalance: Math.max(0, Math.floor(nextBalance)) },
        });

        await tx.driverWalletLedger.create({
          data: {
            driverId: driver.id,
            type: 'RIDE_FEE',
            amountMxn: -feePerRideMxn,
            coinsDelta: -coinsPerRide,
            balanceAfterMxn: nextBalance,
            description: `Cuota de servicio viaje #${ride.id.slice(0, 8)} ($${feePerRideMxn.toFixed(2)} MXN / ${coinsPerRide} monedas)`,
          },
        });

        await tx.rideShareLink.updateMany({
          where: { rideId: ride.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });

        const cashCollectedMxn = Math.round(
          Number(nextRide.agreedFareMxn ?? nextRide.suggestedFareMxn ?? 0),
        );
        feeInfo = {
          cashCollectedMxn,
          platformFeeMxn: feePerRideMxn,
          remainingWalletBalanceMxn: nextBalance,
          billingStatus: nextBillingStatus,
        };
      }

      return { nextRide, completionFeeInfo: feeInfo };
    });

    if (payload.status === RideStatus.COMPLETED) {
      if (driver.isOnline && completionFeeInfo?.billingStatus !== 'FROZEN') {
        await this.redis.publishRealtime(REALTIME_CHANNEL, {
          action: 'join_room',
          targetRoom: SOCKET_ROOMS.driver(driver.id),
          room: SOCKET_ROOMS.driversOnline(),
        });
      } else if (completionFeeInfo?.billingStatus === 'FROZEN') {
        await this.redis.removeDriverLocation(driver.id);
        await this.redis.publishRealtime(REALTIME_CHANNEL, {
          action: 'leave_room',
          targetRoom: SOCKET_ROOMS.driver(driver.id),
          room: SOCKET_ROOMS.driversOnline(),
        });
        await this.redis.publishRealtime(REALTIME_CHANNEL, {
          room: SOCKET_ROOMS.driversOnline(),
          event: SOCKET_EVENTS.GEO_DRIVER_UNAVAILABLE,
          data: { driverId: driver.id, status: DriverStatus.OFFLINE },
        });
      }
    }

    await this.broadcastRideStatus(updated);

    if (payload.status === RideStatus.ARRIVED_AT_PICKUP) {
      this.notificationsClient.emit(NOTIFICATION_EVENTS.RIDE_ARRIVED, {
        rideId: updated.id,
        passengerId: updated.passengerId,
        taxiNumber: driver.taxiNumber,
      });
    }

    const baseResponse = this.formatRideResponse(updated);
    if (completionFeeInfo) {
      return {
        ...baseResponse,
        rideId: updated.id,
        ...completionFeeInfo,
      };
    }

    return baseResponse;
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

    let resolvedDriverId = payload.driverId ?? null;
    if (!resolvedDriverId && ride.driverId) {
      const driver = await this.prisma.driver.findUnique({
        where: { userId: payload.userId },
        select: { id: true },
      });
      resolvedDriverId = driver?.id ?? null;
    }

    const isPassenger = ride.passengerId === payload.userId;
    const isDriver = Boolean(resolvedDriverId && ride.driverId === resolvedDriverId);
    if (!isPassenger && !isDriver) {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'No estás autorizado para cancelar este viaje');
    }

    if (ride.status === RideStatus.COMPLETED || ride.status === RideStatus.CANCELLED) {
      throwRpcHttpError(HttpStatus.CONFLICT, 'El viaje ya fue finalizado o cancelado');
    }

    const wasSearching = ride.status === RideStatus.SEARCHING;
    const shouldStrikePassenger =
      isPassenger &&
      (ride.status === RideStatus.APPROACHING_PICKUP ||
        ride.status === RideStatus.ARRIVED_AT_PICKUP);

    const maxStrikes = Number(this.config.get<string>('MAX_CANCELLATION_STRIKES', '3'));
    const suspensionHours = Number(this.config.get<string>('SUSPENSION_HOURS', '24'));

    const { cancelledRide, strikeInfo, freedDriverOnline } = await this.prisma.$transaction(
      async (tx) => {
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

        let driverOnline = false;
        if (ride.driverId) {
          const drv = await tx.driver.findUnique({ where: { id: ride.driverId } });
          driverOnline = Boolean(drv?.isOnline);
          await tx.driver.update({
            where: { id: ride.driverId },
            data: {
              status: driverOnline ? DriverStatus.AVAILABLE : DriverStatus.OFFLINE,
              isAvailable: true,
            },
          });
        }

        let strikeSummary: { cancellationStrikes: number; suspendedUntil: Date | null } | null =
          null;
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

        return {
          cancelledRide: updatedRide,
          strikeInfo: strikeSummary,
          freedDriverOnline: driverOnline,
        };
      },
    );

    if (ride.driverId && freedDriverOnline) {
      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        action: 'join_room',
        targetRoom: SOCKET_ROOMS.driver(ride.driverId),
        room: SOCKET_ROOMS.driversOnline(),
      });
    }

    if (wasSearching) {
      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.driversOnline(),
        event: SOCKET_EVENTS.RIDE_OFFER_CLOSED,
        data: { rideId: cancelledRide.id },
      });
    }

    await this.broadcastRideStatus(cancelledRide);

    this.notificationsClient.emit(NOTIFICATION_EVENTS.RIDE_CANCELLED, {
      rideId: cancelledRide.id,
      passengerId: cancelledRide.passengerId,
      driverId: cancelledRide.driverId,
      cancelledBy: payload.userId,
      cancelReason: payload.cancelReason,
    });

    return { ride: this.formatRideResponse(cancelledRide), strikeInfo };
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

    const txResult = await this.prisma.$transaction(async (tx) => {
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

      // Recalcular métricas del receptor (tanto chofer como pasajero)
      const allRatings = await tx.rideRating.findMany({
        where: { toUserId },
        select: { stars: true, tags: true },
      });

      const ratingCount = allRatings.length;
      const totalStars = allRatings.reduce((acc, r) => acc + r.stars, 0);
      const ratingAvg = ratingCount > 0 ? Number((totalStars / ratingCount).toFixed(2)) : 0;
      const fiveStars = allRatings.filter((r) => r.stars === 5).length;
      const fiveStarPercent =
        ratingCount > 0 ? Number(((fiveStars / ratingCount) * 100).toFixed(1)) : 0;

      const complimentCounts: Record<string, number> = {};
      for (const r of allRatings) {
        for (const tag of r.tags) {
          complimentCounts[tag] = (complimentCounts[tag] ?? 0) + 1;
        }
      }
      const compliments = Object.entries(complimentCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([tag]) => tag);

      await tx.user.update({
        where: { id: toUserId },
        data: {
          ratingAvg,
          ratingCount,
          fiveStarPercent,
          compliments,
        },
      });

      if (isPassenger && ride.driverId) {
        await tx.driver.update({
          where: { id: ride.driverId },
          data: { ratingAvg },
        });
      }

      const passengerUser = isPassenger
        ? await tx.user.findUnique({ where: { id: fromUserId }, select: { name: true } })
        : null;

      return {
        rating,
        passengerName: passengerUser?.name ?? null,
        summary: { ratingAvg, ratingCount, fiveStarPercent, compliments },
      };
    });

    if (isPassenger && ride.driverId) {
      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.driver(ride.driverId),
        event: SOCKET_EVENTS.DRIVER_RATING_UPDATED,
        data: {
          rideId,
          newRating: dto.stars,
          averageRating: txResult.summary.ratingAvg,
          ratingCount: txResult.summary.ratingCount,
          comment: dto.comment ?? null,
          tags: dto.tags ?? [],
          passengerName: txResult.passengerName,
        },
      });
    }

    return {
      rating: txResult.rating,
      summary: txResult.summary,
    };
  }

  async getActiveRide(userId: string, driverId?: string | null) {
    let resolvedDriverId = driverId ?? null;
    if (!resolvedDriverId) {
      const driver = await this.prisma.driver.findUnique({
        where: { userId },
        select: { id: true },
      });
      resolvedDriverId = driver?.id ?? null;
    }

    const ride = await this.prisma.ride.findFirst({
      where: {
        status: { in: ACTIVE_RIDE_STATUSES },
        OR: [{ passengerId: userId }, ...(resolvedDriverId ? [{ driverId: resolvedDriverId }] : [])],
      },
      include: {
        driver: {
          include: { user: { select: { name: true, phone: true } } },
        },
        passenger: { select: { id: true, name: true, phone: true, ratingAvg: true } },
        offers: {
          where: { status: OfferStatus.PENDING, expiresAt: { gt: new Date() } },
          include: {
            driver: { include: { user: { select: { name: true, phone: true } } } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!ride) return null;
    return this.formatActiveRide(ride);
  }

  async getHistory(userId: string, driverId?: string | null) {
    let resolvedDriverId = driverId ?? null;
    if (!resolvedDriverId) {
      const driver = await this.prisma.driver.findUnique({
        where: { userId },
        select: { id: true },
      });
      resolvedDriverId = driver?.id ?? null;
    }

    const rides = await this.prisma.ride.findMany({
      where: {
        status: { in: [RideStatus.COMPLETED, RideStatus.CANCELLED] },
        OR: [{ passengerId: userId }, ...(resolvedDriverId ? [{ driverId: resolvedDriverId }] : [])],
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

    return rides.map((ride) => this.formatRideResponse(ride));
  }

  async getRideById(rideId: string, userId: string, driverId?: string | null) {
    const ride = await this.prisma.ride.findUnique({
      where: { id: rideId },
      include: {
        driver: { include: { user: { select: { name: true, phone: true } } } },
        passenger: { select: { id: true, name: true, phone: true, ratingAvg: true } },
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

    return this.formatActiveRide(ride);
  }

  private matchZoneFromList<
    T extends {
      centerLat: number;
      centerLng: number;
      radiusKm: number;
    },
  >(zones: T[], lat: number, lng: number): T | null {
    let best: T | null = null;
    let bestDist = Infinity;
    for (const z of zones) {
      const dist = calculateHaversineKm(lat, lng, z.centerLat, z.centerLng);
      if (dist <= z.radiusKm && dist < bestDist) {
        bestDist = dist;
        best = z;
      }
    }
    return best;
  }

  private async findMatchingServiceZone(lat: number, lng: number) {
    const activeZones = await this.prisma.serviceZone.findMany({
      where: { isActive: true },
    });
    return this.matchZoneFromList(activeZones, lat, lng);
  }

  private computePickupSurchargeMxn(
    pickupDistanceKm: number,
    zone: {
      pickupSurchargeEnabled: boolean;
      freePickupKm: number;
      pickupSurchargePerKmMxn: unknown;
    } | null,
  ): number {
    if (!zone || !zone.pickupSurchargeEnabled) return 0;
    const freeKm = Math.max(0, Number(zone.freePickupKm ?? 1));
    if (pickupDistanceKm <= freeKm) return 0;
    const extraKm = pickupDistanceKm - freeKm;
    const ratePerKm = Math.max(0, Number(zone.pickupSurchargePerKmMxn ?? 6));
    const raw = extraKm * ratePerKm;
    return Math.max(5, Math.round(raw / 5) * 5);
  }

  private async findNearbyOnlineDriverIds(
    lat: number,
    lng: number,
    radiusKm: number,
    preferredZoneId: string | null = null,
  ): Promise<string[]> {
    const freshCutoff = new Date(Date.now() - 2 * 60 * 1000);
    const candidates = await this.prisma.driver.findMany({
      where: {
        isOnline: true,
        isAvailable: true,
        isVerified: true,
        status: DriverStatus.AVAILABLE,
        billingStatus: { not: 'FROZEN' },
        walletBalanceMxn: { gt: -5 },
        locationUpdatedAt: { gt: freshCutoff },
        currentLat: { not: null },
        currentLng: { not: null },
      },
      select: { id: true, zoneId: true, currentLat: true, currentLng: true },
    });

    const ids: string[] = [];
    for (const driver of candidates) {
      const meta = await this.redis.getDriverLocation(driver.id);
      const dLat = meta?.lat ?? driver.currentLat!;
      const dLng = meta?.lng ?? driver.currentLng!;
      const distKm = calculateHaversineKm(lat, lng, dLat, dLng);

      if (preferredZoneId) {
        // Respetar estrictamente la asignación por zona:
        // - Taxistas asignados a esta zona siempre reciben el viaje (dentro de su cobertura ampliada)
        // - Taxistas sin zona asignada reciben si están dentro del radio
        // - Taxistas asignados a OTRA zona NO reciben viajes fuera de su zona
        if (driver.zoneId === preferredZoneId) {
          if (distKm <= Math.max(radiusKm * 1.5, 15)) {
            ids.push(driver.id);
          }
        } else if (!driver.zoneId && distKm <= radiusKm) {
          ids.push(driver.id);
        }
      } else if (distKm <= radiusKm) {
        ids.push(driver.id);
      }
    }
    return ids;
  }

  private async formatActiveRide(ride: any) {
    const liveLocation = ride.driverId ? await this.redis.getDriverLocation(ride.driverId) : null;

    return {
      ...this.formatRideResponse(ride),
      driver: ride.driver
        ? {
            id: ride.driver.id,
            name: ride.driver.user?.name ?? null,
            taxiNumber: ride.driver.taxiNumber,
            concessionPlate: ride.driver.concessionPlate,
            vehicleModel: ride.driver.vehicleModel,
            vehicleColor: ride.driver.vehicleColor ?? null,
            phone: ride.driver.user?.phone ?? null,
            driverPhotoUrl: ride.driver.driverPhotoUrl,
            taxiPhotoUrl: ride.driver.taxiPhotoUrl,
            ratingAvg: ride.driver.ratingAvg,
            completedTrips: ride.driver.completedTrips,
            lat: liveLocation?.lat ?? ride.driver.currentLat ?? null,
            lng: liveLocation?.lng ?? ride.driver.currentLng ?? null,
            bearing: liveLocation?.bearing ?? ride.driver.currentBearing ?? 0,
          }
        : null,
      passenger: ride.passenger
        ? {
            id: ride.passenger.id,
            name: ride.passenger.name,
            phone: ride.passenger.phone ?? null,
            ratingAvg: ride.passenger.ratingAvg ?? 0,
          }
        : null,
      ...(ride.offers
        ? {
            offers: ride.offers.map((o: any) => ({
              id: o.id,
              rideId: o.rideId,
              driverId: o.driverId,
              driverName: o.driver?.user?.name ?? null,
              taxiNumber: o.driver?.taxiNumber ?? null,
              concessionPlate: o.driver?.concessionPlate ?? null,
              vehicleModel: o.driver?.vehicleModel ?? null,
              ratingAvg: o.driver?.ratingAvg ?? 0,
              completedTrips: o.driver?.completedTrips ?? 0,
              driverPhotoUrl: o.driver?.driverPhotoUrl ?? null,
              phone: o.driver?.user?.phone ?? null,
              offeredPriceMxn: Number(o.offeredPriceMxn),
              etaMinutes: o.etaMinutes,
              note: o.note,
              status: o.status,
              expiresAt: o.expiresAt,
              lat: o.driver?.currentLat ?? null,
              lng: o.driver?.currentLng ?? null,
            })),
          }
        : {}),
    };
  }

  private formatRideResponse(ride: any) {
    return {
      ...ride,
      distanceKm: ride.distanceKm !== null && ride.distanceKm !== undefined ? Number(ride.distanceKm) : null,
      suggestedFareMxn: Number(ride.suggestedFareMxn),
      agreedFareMxn:
        ride.agreedFareMxn !== null && ride.agreedFareMxn !== undefined
          ? Number(ride.agreedFareMxn)
          : null,
    };
  }

  private async broadcastRideStatus(ride: {
    id: string;
    status: RideStatus;
    passengerId: string;
    driverId: string | null;
    agreedFareMxn: unknown;
    pinCode: string;
    cancelReason: string | null;
  }) {
    const payload = {
      rideId: ride.id,
      status: ride.status,
      agreedFareMxn: ride.agreedFareMxn ? Number(ride.agreedFareMxn) : null,
      pinCode: ride.pinCode,
      driverId: ride.driverId,
      cancelReason: ride.cancelReason,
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
