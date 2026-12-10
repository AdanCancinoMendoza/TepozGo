import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class KeepAliveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KeepAliveService.name);
  private timer: NodeJS.Timeout | null = null;
  private bootTimer: NodeJS.Timeout | null = null;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    const rawEnabled = this.config.get<string>('KEEP_ALIVE_ENABLED');
    const renderUrl = this.config.get<string>('RENDER_EXTERNAL_URL');
    const customUrl = this.config.get<string>('KEEP_ALIVE_URL');
    const rawUrl = customUrl || renderUrl;

    // Activo automáticamente en Render (si existe RENDER_EXTERNAL_URL), salvo que KEEP_ALIVE_ENABLED='false'
    const enabled =
      rawEnabled === 'true' ||
      (rawEnabled !== 'false' && Boolean(renderUrl));

    if (!enabled) {
      return;
    }

    if (!rawUrl) {
      this.logger.warn(
        'KEEP_ALIVE_ENABLED=true pero no se encontró KEEP_ALIVE_URL ni RENDER_EXTERNAL_URL; keep-alive desactivado.',
      );
      return;
    }

    const baseUrl = rawUrl.replace(/\/+$/, '');
    const targetUrl = `${baseUrl}/health/ping`;
    // Máximo 13 min (default 10 min) para evitar el sleep de 15 min de Render Free
    const configuredMin = Number(this.config.get<string>('KEEP_ALIVE_INTERVAL_MINUTES', '10'));
    const intervalMin = Math.min(13, Math.max(1, Number.isFinite(configuredMin) ? configuredMin : 10));
    const intervalMs = intervalMin * 60 * 1000;

    this.logger.log(
      `Keep-Alive activo: ping automático cada ${intervalMin} min hacia ${targetUrl}`,
    );

    this.bootTimer = setTimeout(() => {
      void this.sendPing(targetUrl);
    }, 60 * 1000);
    this.bootTimer.unref();

    this.timer = setInterval(() => {
      void this.sendPing(targetUrl);
    }, intervalMs);

    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.bootTimer) {
      clearTimeout(this.bootTimer);
      this.bootTimer = null;
    }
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
