import { INestApplicationContext, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { ServerOptions } from 'socket.io';
import { buildIoRedisOptions } from '@app/redis';

export class RedisIoAdapter extends IoAdapter {
  private readonly adapterLogger = new Logger(RedisIoAdapter.name);
  private adapterConstructor?: ReturnType<typeof createAdapter>;
  private pubClient?: Redis;
  private subClient?: Redis;

  constructor(app: INestApplicationContext) {
    super(app);
  }

  async connectToRedis(): Promise<void> {
    const options = buildIoRedisOptions();
    this.pubClient = new Redis(options);
    this.subClient = this.pubClient.duplicate();
    this.adapterConstructor = createAdapter(this.pubClient, this.subClient);
    this.adapterLogger.log('Socket.IO Redis Adapter inicializado.');
  }

  createIOServer(port: number, options?: ServerOptions) {
    const corsOrigins = (process.env.CORS_ORIGINS || '*')
      .split(',')
      .map((origin) => origin.trim());

    const server = super.createIOServer(port, {
      ...options,
      cors: {
        origin: corsOrigins.includes('*') ? true : corsOrigins,
        credentials: true,
      },
      transports: ['websocket', 'polling'],
    });

    if (this.adapterConstructor) {
      server.adapter(this.adapterConstructor);
    }

    return server;
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.pubClient?.quit(), this.subClient?.quit()]);
  }
}
