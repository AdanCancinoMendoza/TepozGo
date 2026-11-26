import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class KeepAliveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KeepAliveService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    const enabled = this.config.get<string>('KEEP_ALIVE_ENABLED', 'false') === 'true';
    if (!enabled) {
      return;
    }

    const rawUrl =
      this.config.get<string>('KEEP_ALIVE_URL') ||
      this.config.get<string>('RENDER_EXTERNAL_URL');

    if (!rawUrl) {
      this.logger.warn(
        'KEEP_ALIVE_ENABLED=true pero no se encontró KEEP_ALIVE_URL ni RENDER_EXTERNAL_URL; keep-alive desactivado.',
      );
      return;
    }

    const baseUrl = rawUrl.replace(/\/+$/, '');
    const targetUrl = `${baseUrl}/health/ping`;
    const intervalMin = Math.max(
      1,
      Number(this.config.get<string>('KEEP_ALIVE_INTERVAL_MINUTES', '10')),
    );
    const intervalMs = intervalMin * 60 * 1000;

    this.logger.log(
      `Keep-Alive activo: ping automático cada ${intervalMin} min hacia ${targetUrl}`,
    );

    this.timer = setInterval(() => {
      void this.sendPing(targetUrl);
    }, intervalMs);

    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async sendPing(url: string): Promise<void> {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'User-Agent': 'TepozGo-KeepAlive/1.0' },
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        this.logger.warn(`Keep-Alive ping respondió HTTP ${res.status} en ${url}`);
      } else {
        this.logger.debug(`Keep-Alive ping OK (${res.status}) -> ${url}`);
      }
    } catch (err) {
      this.logger.warn(`Keep-Alive ping falló hacia ${url}: ${(err as Error).message}`);
    }
  }
}
