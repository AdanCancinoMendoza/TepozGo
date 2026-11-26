import { RedisOptions, Transport } from '@nestjs/microservices';
import { RedisOptions as IoRedisOptions } from 'ioredis';

export interface ParsedRedisConfig {
  host: string;
  port: number;
  password?: string;
  username?: string;
  tls: boolean;
}

export function parseRedisConfig(env: NodeJS.ProcessEnv = process.env): ParsedRedisConfig {
  if (env.REDIS_URL) {
    const parsed = new URL(env.REDIS_URL);
    return {
      host: parsed.hostname || 'localhost',
      port: parsed.port ? Number(parsed.port) : 6379,
      username: parsed.username || undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      tls: parsed.protocol === 'rediss:' || env.REDIS_TLS === 'true',
    };
  }

  return {
    host: env.REDIS_HOST || 'localhost',
    port: env.REDIS_PORT ? Number(env.REDIS_PORT) : 6379,
    password: env.REDIS_PASSWORD || undefined,
    tls: env.REDIS_TLS === 'true',
  };
}

export function buildIoRedisOptions(env: NodeJS.ProcessEnv = process.env): IoRedisOptions {
  const cfg = parseRedisConfig(env);
  return {
    host: cfg.host,
    port: cfg.port,
    username: cfg.username,
    password: cfg.password,
    tls: cfg.tls ? {} : undefined,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}

export function buildNestRedisMicroserviceOptions(
  env: NodeJS.ProcessEnv = process.env,
): RedisOptions {
  const cfg = parseRedisConfig(env);
  return {
    transport: Transport.REDIS,
    options: {
      host: cfg.host,
      port: cfg.port,
      username: cfg.username,
      password: cfg.password,
      tls: cfg.tls ? {} : undefined,
      retryAttempts: 10,
      retryDelay: 2000,
    },
  };
}
