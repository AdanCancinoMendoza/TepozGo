import { Inject, Injectable } from '@nestjs/common';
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

@Injectable()
export class GeoLocationService {
  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    @Inject(SERVICE_TOKENS.NOTIFICATIONS) private readonly notificationsClient: ClientProxy,
  ) {}

  async updateDriverLocation(payload: {
    driverId: string;
    lat: number;
    lng: number;
    bearing?: number;
    speed?: number;
    rideId?: string | null;
  }) {
    const now = Date.now();
    await this.redis.setDriverLocation({
      driverId: payload.driverId,
      lat: payload.lat,
      lng: payload.lng,
      bearing: payload.bearing ?? 0,
      speed: payload.speed ?? 0,
      updatedAt: now,
      rideId: payload.rideId ?? null,
    });

    // Sincronizar última posición en PostGIS (máx. cada 15 s por chofer para no saturar Postgres)
    const dbSyncKey = `driver:db_sync:${payload.driverId}`;
    const shouldSyncDb = await this.redis.client.set(dbSyncKey, '1', 'EX', 15, 'NX');
    if (shouldSyncDb === 'OK') {
      void this.prisma.driver
        .update({
          where: { id: payload.driverId },
          data: {
            currentLat: payload.lat,
            currentLng: payload.lng,
            currentBearing: payload.bearing ?? 0,
            locationUpdatedAt: new Date(now),
          },
        })
        .catch(() => undefined);
    }

    // Buscar viaje activo si no vino explícito para emitir movimiento fluido en mapa 3D
    const activeRide = payload.rideId
      ? await this.prisma.ride.findUnique({
          where: { id: payload.rideId },
          select: {
            id: true,
            passengerId: true,
            status: true,
            pickupLat: true,
            pickupLng: true,
          },
        })
      : await this.prisma.ride.findFirst({
          where: {
            driverId: payload.driverId,
            status: {
              in: [RideStatus.APPROACHING_PICKUP, RideStatus.ARRIVED_AT_PICKUP, RideStatus.IN_TRIP],
            },
          },
          select: {
            id: true,
            passengerId: true,
            status: true,
            pickupLat: true,
            pickupLng: true,
          },
        });

    if (activeRide) {
      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.ride(activeRide.id),
        event: SOCKET_EVENTS.RIDE_DRIVER_LOCATION,
        data: {
          rideId: activeRide.id,
          driverId: payload.driverId,
          lat: payload.lat,
          lng: payload.lng,
          bearing: payload.bearing ?? 0,
          speed: payload.speed ?? 0,
          timestamp: now,
        },
      });

      // Notificación push cuando el taxi está a <= 100m del punto de recogida (solo 1 vez por viaje)
      if (activeRide.status === RideStatus.APPROACHING_PICKUP) {
        const distKm = calculateHaversineKm(
          payload.lat,
          payload.lng,
          activeRide.pickupLat,
          activeRide.pickupLng,
        );
        if (distKm <= 0.1) {
          const notifiedKey = `ride:approaching_100m:${activeRide.id}`;
          const firstTime = await this.redis.client.set(notifiedKey, '1', 'EX', 1800, 'NX');
          if (firstTime === 'OK') {
            this.notificationsClient.emit(NOTIFICATION_EVENTS.RIDE_APPROACHING_100M, {
              rideId: activeRide.id,
              passengerId: activeRide.passengerId,
              driverId: payload.driverId,
            });
          }
        }
      }
    }

    return { ok: true, updatedAt: now };
  }

  async getNearbyDrivers(query: NearbyDriversQueryDto) {
    const radiusKm = query.radiusKm ?? 4;
    const nearbyGeo = await this.redis.findNearbyDriverIds(query.lat, query.lng, radiusKm);
    if (nearbyGeo.length === 0) {
      return [];
    }

    const driverIds = nearbyGeo.map((d) => d.driverId);
    const availableDrivers = await this.prisma.driver.findMany({
      where: {
        id: { in: driverIds },
        status: DriverStatus.AVAILABLE,
      },
      include: {
        user: { select: { name: true } },
      },
    });

    const driverMap = new Map(availableDrivers.map((d) => [d.id, d]));

    const enriched = await Promise.all(
      nearbyGeo.map(async (geo) => {
        const driver = driverMap.get(geo.driverId);
        if (!driver) return null;
        const meta = await this.redis.getDriverLocation(geo.driverId);
        return {
          driverId: driver.id,
          name: driver.user.name,
          taxiNumber: driver.taxiNumber,
          vehicleModel: driver.vehicleModel,
          ratingAvg: driver.ratingAvg,
          completedTrips: driver.completedTrips,
          driverPhotoUrl: driver.driverPhotoUrl,
          lat: geo.lat,
          lng: geo.lng,
          bearing: meta?.bearing ?? 0,
          distanceKm: geo.distanceKm,
          etaMin: estimateEtaMinutes(geo.distanceKm),
        };
      }),
    );

    return enriched.filter((item): item is NonNullable<typeof item> => item !== null);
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
