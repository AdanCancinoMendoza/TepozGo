import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { buildIoRedisOptions } from './redis.config';

export const REDIS_GEO_DRIVERS_KEY = 'drivers:online';
export const REDIS_DRIVER_META_PREFIX = 'driver:meta:';

export interface DriverLocationMeta {
  driverId: string;
  lat: number;
  lng: number;
  bearing: number;
  speed: number;
  updatedAt: number;
  rideId?: string | null;
}

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  public readonly client: Redis;
  public readonly pubClient: Redis;
  public readonly subClient: Redis;

  constructor() {
    const options = buildIoRedisOptions();
    this.client = new Redis(options);
    this.pubClient = new Redis(options);
    this.subClient = new Redis(options);

    this.client.on('error', (err) => this.logger.error(`Redis client error: ${err.message}`));
    this.pubClient.on('error', (err) => this.logger.error(`Redis pub error: ${err.message}`));
    this.subClient.on('error', (err) => this.logger.error(`Redis sub error: ${err.message}`));
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([
      this.client.quit(),
      this.pubClient.quit(),
      this.subClient.quit(),
    ]);
  }

  async isHealthy(): Promise<boolean> {
    try {
      const pong = await this.client.ping();
      return pong === 'PONG';
    } catch {
      return false;
    }
  }

  async publishRealtime(channel: string, payload: Record<string, unknown>): Promise<void> {
    await this.pubClient.publish(channel, JSON.stringify(payload));
  }

  async setDriverLocation(meta: DriverLocationMeta, ttlSeconds = 60): Promise<void> {
    const pipeline = this.client.pipeline();
    pipeline.geoadd(REDIS_GEO_DRIVERS_KEY, meta.lng, meta.lat, meta.driverId);
    pipeline.set(
      `${REDIS_DRIVER_META_PREFIX}${meta.driverId}`,
      JSON.stringify(meta),
      'EX',
      ttlSeconds,
    );
    await pipeline.exec();
  }

  async removeDriverLocation(driverId: string): Promise<void> {
    const pipeline = this.client.pipeline();
    pipeline.zrem(REDIS_GEO_DRIVERS_KEY, driverId);
    pipeline.del(`${REDIS_DRIVER_META_PREFIX}${driverId}`);
    await pipeline.exec();
  }

  async getDriverLocation(driverId: string): Promise<DriverLocationMeta | null> {
    const raw = await this.client.get(`${REDIS_DRIVER_META_PREFIX}${driverId}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as DriverLocationMeta;
    } catch {
      return null;
    }
  }

  async findNearbyDriverIds(
    lat: number,
    lng: number,
    radiusKm: number,
    count = 30,
  ): Promise<Array<{ driverId: string; distanceKm: number; lat: number; lng: number }>> {
    const results = (await this.client.geosearch(
      REDIS_GEO_DRIVERS_KEY,
      'FROMLONLAT',
      lng,
      lat,
      'BYRADIUS',
      radiusKm,
      'km',
      'WITHDIST',
      'WITHCOORD',
      'ASC',
      'COUNT',
      count,
    )) as Array<[string, string, [string, string]]>;

    return results.map(([driverId, distStr, [resLng, resLat]]) => ({
      driverId,
      distanceKm: Number(parseFloat(distStr).toFixed(2)),
      lng: parseFloat(resLng),
      lat: parseFloat(resLat),
    }));
  }
}
