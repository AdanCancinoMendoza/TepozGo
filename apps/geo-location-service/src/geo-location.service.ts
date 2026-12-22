import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { DriverStatus, RideStatus } from '@prisma/client';
import {
  EstimateFareQueryDto,
  LocalityPlacesQueryDto,
  NOTIFICATION_EVENTS,
  NearbyDriversQueryDto,
  REALTIME_CHANNEL,
  SERVICE_TOKENS,
  SOCKET_EVENTS,
  SOCKET_ROOMS,
  calculateFairFare,
  calculateHaversineKm,
  estimateEtaMinutes,
  throwRpcHttpError,
} from '@app/common';
import { PrismaService } from '@app/database';
import { RedisService } from '@app/redis';

const DEFAULT_TEPOZTLAN_PLACES = [
  { name: 'Zócalo de Tepoztlán', category: 'Centro', lat: 18.9854, lng: -99.0933 },
  { name: 'Ex Convento de la Natividad', category: 'Turismo', lat: 18.9859, lng: -99.0928 },
  { name: 'Mercado de Artesanías', category: 'Comercio', lat: 18.9866, lng: -99.0938 },
  { name: 'Entrada al Tepozteco', category: 'Turismo', lat: 18.9936, lng: -99.0981 },
  { name: 'Amatlán de Quetzalcóatl', category: 'Localidad', lat: 18.9725, lng: -99.0355 },
  { name: 'San Juan Tlacotenco', category: 'Localidad', lat: 19.0172, lng: -99.0914 },
  { name: 'Santo Domingo Ocotitlán', category: 'Localidad', lat: 19.0074, lng: -99.0598 },
  { name: 'Estación de Autobuses Tepoztlán', category: 'Transporte', lat: 18.9819, lng: -99.0972 },
];

const FRESH_LOCATION_WINDOW_MS = 2 * 60 * 1000;
const DB_SYNC_INTERVAL_SEC = 25;
const ACTIVE_RIDE_CACHE_TTL_SEC = 12;

type CachedActiveRide = {
  id: string;
  passengerId: string;
  driverId: string | null;
  status: RideStatus;
  pickupLat: number;
  pickupLng: number;
  destLat: number | null;
  destLng: number | null;
};

@Injectable()
export class GeoLocationService {
  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    @Inject(SERVICE_TOKENS.NOTIFICATIONS) private readonly notificationsClient: ClientProxy,
  ) {}

  async updateDriverLocation(payload: {
    userId?: string;
    driverId?: string | null;
    lat: number;
    lng: number;
    bearing?: number;
    speed?: number;
    rideId?: string | null;
  }) {
    let driverId = payload.driverId ?? null;
    if (!driverId && payload.userId) {
      const userDriverKey = `user:driver_id:${payload.userId}`;
      const cachedDriverId = await this.redis.client.get(userDriverKey).catch(() => null);
      if (cachedDriverId) {
        driverId = cachedDriverId;
      } else {
        const driver = await this.prisma.driver.findUnique({
          where: { userId: payload.userId },
          select: { id: true },
        });
        driverId = driver?.id ?? null;
        if (driverId) {
          void this.redis.client.set(userDriverKey, driverId, 'EX', 600).catch(() => undefined);
        }
      }
    }

    if (!driverId) {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'Perfil de conductor no encontrado');
    }

    const now = Date.now();
    if (!payload.rideId) {
      const driverBilling = await this.prisma.driver.findUnique({
        where: { id: driverId },
        select: { billingStatus: true, walletBalanceMxn: true, isOnline: true, status: true },
      });
      const walletBalanceMxn = Number(driverBilling?.walletBalanceMxn ?? 0);
      const isFrozen =
        driverBilling != null &&
        (driverBilling.billingStatus.toUpperCase() === 'FROZEN' || walletBalanceMxn <= -5);
      if (isFrozen) {
        await this.redis.removeDriverLocation(driverId);
        if (
          driverBilling.isOnline ||
          driverBilling.status !== DriverStatus.OFFLINE ||
          driverBilling.billingStatus.toUpperCase() !== 'FROZEN'
        ) {
          await this.prisma.driver.update({
            where: { id: driverId },
            data: {
              isOnline: false,
              isAvailable: false,
              status: DriverStatus.OFFLINE,
              billingStatus: 'FROZEN',
            },
          });
        }
        await this.redis.publishRealtime(REALTIME_CHANNEL, {
          action: 'leave_room',
          targetRoom: SOCKET_ROOMS.driver(driverId),
          room: SOCKET_ROOMS.driversOnline(),
        });
        await this.redis.publishRealtime(REALTIME_CHANNEL, {
          room: SOCKET_ROOMS.driversOnline(),
          event: SOCKET_EVENTS.GEO_DRIVER_UNAVAILABLE,
          data: { driverId, status: DriverStatus.OFFLINE },
        });
        return { ok: false, frozen: true, updatedAt: now };
      }
    }

    const bearing = payload.bearing ?? 0;
    const speed = payload.speed ?? 0;

    await this.redis.setDriverLocation(
      {
        driverId,
        lat: payload.lat,
        lng: payload.lng,
        bearing,
        speed,
        updatedAt: now,
        rideId: payload.rideId ?? null,
      },
      150,
    );

    // Sincronizar posición y last_location_at en Postgres (máx. cada 25 s para mantener freshness <2 min sin saturar DB)
    const dbSyncKey = `driver:db_sync:${driverId}`;
    const shouldSyncDb = await this.redis.client.set(dbSyncKey, '1', 'EX', DB_SYNC_INTERVAL_SEC, 'NX');
    if (shouldSyncDb === 'OK') {
      void this.prisma.driver
        .update({
          where: { id: driverId },
          data: {
            currentLat: payload.lat,
            currentLng: payload.lng,
            currentBearing: bearing,
            locationUpdatedAt: new Date(now),
          },
        })
        .catch(() => undefined);
    }

    const activeRideKey = payload.rideId
      ? `driver:active_ride:${driverId}:${payload.rideId}`
      : `driver:active_ride:${driverId}`;

    let activeRide: CachedActiveRide | null = null;
    const cachedRideRaw = await this.redis.client.get(activeRideKey).catch(() => null);

    if (cachedRideRaw === 'NONE') {
      activeRide = null;
    } else if (cachedRideRaw) {
      try {
        activeRide = JSON.parse(cachedRideRaw) as CachedActiveRide;
      } catch {
        activeRide = null;
      }
    } else {
      activeRide = payload.rideId
        ? await this.prisma.ride.findUnique({
            where: { id: payload.rideId },
            select: {
              id: true,
              passengerId: true,
              driverId: true,
              status: true,
              pickupLat: true,
              pickupLng: true,
              destLat: true,
              destLng: true,
            },
          })
        : await this.prisma.ride.findFirst({
            where: {
              driverId,
              status: {
                in: [RideStatus.APPROACHING_PICKUP, RideStatus.ARRIVED_AT_PICKUP, RideStatus.IN_TRIP],
              },
            },
            select: {
              id: true,
              passengerId: true,
              driverId: true,
              status: true,
              pickupLat: true,
              pickupLng: true,
              destLat: true,
              destLng: true,
            },
          });

      void this.redis.client
        .set(
          activeRideKey,
          activeRide ? JSON.stringify(activeRide) : 'NONE',
          'EX',
          ACTIVE_RIDE_CACHE_TTL_SEC,
        )
        .catch(() => undefined);
    }

    if (
      activeRide &&
      activeRide.driverId === driverId &&
      (activeRide.status === RideStatus.APPROACHING_PICKUP ||
        activeRide.status === RideStatus.ARRIVED_AT_PICKUP ||
        activeRide.status === RideStatus.IN_TRIP)
    ) {
      let targetLat: number | null = activeRide.pickupLat;
      let targetLng: number | null = activeRide.pickupLng;

      if (activeRide.status === RideStatus.IN_TRIP) {
        targetLat = activeRide.destLat;
        targetLng = activeRide.destLng;
      }

      const remainingKm =
        targetLat !== null && targetLng !== null
          ? calculateHaversineKm(payload.lat, payload.lng, targetLat, targetLng)
          : 0;
      const etaMinutes = remainingKm > 0 ? estimateEtaMinutes(remainingKm) : 0;

      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.ride(activeRide.id),
        event: SOCKET_EVENTS.RIDE_DRIVER_LOCATION,
        data: {
          rideId: activeRide.id,
          driverId,
          lat: payload.lat,
          lng: payload.lng,
          bearing,
          etaMinutes,
          remainingKm,
        },
      });

      if (activeRide.status === RideStatus.APPROACHING_PICKUP) {
        const distToPickupKm = calculateHaversineKm(
          payload.lat,
          payload.lng,
          activeRide.pickupLat,
          activeRide.pickupLng,
        );
        if (distToPickupKm <= 0.1) {
          const notifiedKey = `ride:approaching_100m:${activeRide.id}`;
          const firstTime = await this.redis.client.set(notifiedKey, '1', 'EX', 1800, 'NX');
          if (firstTime === 'OK') {
            this.notificationsClient.emit(NOTIFICATION_EVENTS.RIDE_APPROACHING_100M, {
              rideId: activeRide.id,
              passengerId: activeRide.passengerId,
              driverId,
            });
          }
        }
      }
    }

    return { ok: true, updatedAt: now };
  }

  async getNearbyDrivers(query: NearbyDriversQueryDto) {
    const radiusKm = query.radiusKm ?? 4;
    const freshCutoff = new Date(Date.now() - FRESH_LOCATION_WINDOW_MS);

    // 0. Detectar si el pasajero está dentro de alguna Zona / Pueblo de cobertura activa
    const activeZones = await this.prisma.serviceZone.findMany({
      where: { isActive: true },
    });
    let matchedZone: (typeof activeZones)[number] | null = null;
    let bestZoneDist = Number.POSITIVE_INFINITY;
    for (const z of activeZones) {
      const d = calculateHaversineKm(query.lat, query.lng, z.centerLat, z.centerLng);
      if (d <= z.radiusKm && d < bestZoneDist) {
        bestZoneDist = d;
        matchedZone = z;
      }
    }

    // 1. Buscar choferes online + disponibles con ubicación reciente (< 2 min) y saldo válido (> -5) en Postgres
    const freshDrivers = await this.prisma.driver.findMany({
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
      include: {
        user: { select: { name: true, phone: true } },
        zone: { select: { id: true, name: true, municipality: true } },
      },
    });

    if (freshDrivers.length === 0) {
      return [];
    }

    // 2. Enriquecer con coordenadas exactas en vivo de Redis (si existen) y filtrar por zona / cobertura
    const enriched = await Promise.all(
      freshDrivers.map(async (driver) => {
        const meta = await this.redis.getDriverLocation(driver.id);
        const lat = meta?.lat ?? driver.currentLat!;
        const lng = meta?.lng ?? driver.currentLng!;
        const bearing = meta?.bearing ?? driver.currentBearing ?? 0;

        // Validar frescura combinada (< 2 min)
        const lastSeenMs = Math.max(meta?.updatedAt ?? 0, driver.locationUpdatedAt?.getTime() ?? 0);
        if (Date.now() - lastSeenMs > FRESH_LOCATION_WINDOW_MS) {
          return null;
        }

        const distanceKm = calculateHaversineKm(query.lat, query.lng, lat, lng);

        if (matchedZone) {
          // Si el taxista está asignado a OTRA zona distinta, no debe mostrarse en esta zona
          if (driver.zoneId && driver.zoneId !== matchedZone.id) {
            return null;
          }
          // Taxistas asignados a esta zona se muestran en toda su cobertura; sin zona usan el radio de la zona
          const maxVisibleKm =
            driver.zoneId === matchedZone.id
              ? Math.max(radiusKm, matchedZone.radiusKm * 1.5)
              : Math.max(radiusKm, matchedZone.radiusKm);
          if (distanceKm > maxVisibleKm) {
            return null;
          }
        } else if (distanceKm > radiusKm) {
          return null;
        }

        return {
          driverId: driver.id,
          name: driver.user.name,
          taxiNumber: driver.taxiNumber,
          concessionPlate: driver.concessionPlate,
          vehicleModel: driver.vehicleModel,
          vehicleColor: driver.vehicleColor,
          phone: driver.user.phone,
          zoneId: driver.zoneId ?? null,
          zoneName: driver.zone?.name ?? null,
          homeLocality: driver.homeLocality ?? driver.zone?.name ?? null,
          driverPhotoUrl: driver.driverPhotoUrl,
          taxiPhotoUrl: driver.taxiPhotoUrl,
          ratingAvg: driver.ratingAvg,
          completedTrips: driver.completedTrips,
          joinedAt: driver.createdAt,
          lat,
          lng,
          bearing,
          distanceKm,
          etaMin: estimateEtaMinutes(distanceKm),
        };
      }),
    );

    return enriched
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }

  estimateFare(query: EstimateFareQueryDto) {
    const distanceKm = calculateHaversineKm(
      query.pickupLat,
      query.pickupLng,
      query.destLat,
      query.destLng,
    );
    return calculateFairFare(distanceKm);
  }

  async getLocalityPlaces(query: LocalityPlacesQueryDto) {
    const cellKey = `geo:locality_places:${query.lat.toFixed(2)}:${query.lng.toFixed(2)}`;
    const cached = await this.redis.client.get(cellKey);
    if (cached) {
      return JSON.parse(cached);
    }

    const places = DEFAULT_TEPOZTLAN_PLACES.map((p) => ({
      ...p,
      distanceKm: calculateHaversineKm(query.lat, query.lng, p.lat, p.lng),
    })).sort((a, b) => a.distanceKm - b.distanceKm);

    await this.redis.client.set(cellKey, JSON.stringify(places), 'EX', 3600);
    return places;
  }
}
