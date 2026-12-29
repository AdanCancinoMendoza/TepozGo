import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '@app/database';

interface CachedSystemConfig {
  loadedAt: number;
  data: {
    updateModalEnabled: boolean;
    updateTargetApp: string;
    updateTitle: string;
    updateMessage: string;
    updateVersionName: string;
    updateMinVersionCode: number;
    updateShowToAll: boolean;
    updateIsMandatory: boolean;
    updatePassengerStoreUrl: string;
    updateDriverStoreUrl: string;
    maintenanceEnabled: boolean;
    maintenanceTargetApp: string;
    maintenanceTitle: string;
    maintenanceMessage: string;
    maintenanceEtaLabel: string;
    updatedAt: string;
  };
}

const DEFAULT_CONFIG: CachedSystemConfig['data'] = {
  updateModalEnabled: false,
  updateTargetApp: 'ALL',
  updateTitle: '¡Nueva actualización disponible!',
  updateMessage:
    'Mejoramos el rendimiento y la seguridad de TepozGo. Actualiza ahora para disfrutar la mejor experiencia.',
  updateVersionName: '1.1.0',
  updateMinVersionCode: 2,
  updateShowToAll: true,
  updateIsMandatory: false,
  updatePassengerStoreUrl:
    'https://play.google.com/store/apps/details?id=mx.tepozgo.passenger',
  updateDriverStoreUrl:
    'https://play.google.com/store/apps/details?id=mx.tepozgo.driver',
  maintenanceEnabled: false,
  maintenanceTargetApp: 'ALL',
  maintenanceTitle: 'Estamos mejorando TepozGo',
  maintenanceMessage:
    'Realizamos mantenimiento temporal en nuestros servidores para ofrecerte un servicio más estable. Volvemos en unos minutos.',
  maintenanceEtaLabel: 'Regresamos en unos minutos',
  updatedAt: new Date(0).toISOString(),
};

@ApiTags('System')
@Controller('system')
export class SystemController {
  private cache: CachedSystemConfig | null = null;
  private readonly CACHE_TTL_MS = 15_000;

  constructor(private readonly prisma: PrismaService) {}

  private async loadConfig(): Promise<CachedSystemConfig['data']> {
    const now = Date.now();
    if (this.cache && now - this.cache.loadedAt < this.CACHE_TTL_MS) {
      return this.cache.data;
    }

    try {
      const row = await this.prisma.systemAppConfig.findUnique({
        where: { id: 'default' },
      });

      const resolved: CachedSystemConfig['data'] = row
        ? {
            updateModalEnabled: row.updateModalEnabled,
            updateTargetApp: row.updateTargetApp,
            updateTitle: row.updateTitle,
            updateMessage: row.updateMessage,
            updateVersionName: row.updateVersionName,
            updateMinVersionCode: row.updateMinVersionCode,
            updateShowToAll: row.updateShowToAll,
            updateIsMandatory: row.updateIsMandatory,
            updatePassengerStoreUrl: row.updatePassengerStoreUrl,
            updateDriverStoreUrl: row.updateDriverStoreUrl,
            maintenanceEnabled: row.maintenanceEnabled,
            maintenanceTargetApp: row.maintenanceTargetApp,
            maintenanceTitle: row.maintenanceTitle,
            maintenanceMessage: row.maintenanceMessage,
            maintenanceEtaLabel: row.maintenanceEtaLabel,
            updatedAt: row.updatedAt.toISOString(),
          }
        : DEFAULT_CONFIG;

      this.cache = { loadedAt: now, data: resolved };
      return resolved;
    } catch {
      // Tolerancia a fallos: si Supabase falla temporalmente, usar el último caché válido o valor seguro
      return this.cache?.data ?? DEFAULT_CONFIG;
    }
  }

  private matchesTarget(targetApp: string, currentApp: 'PASSENGER' | 'DRIVER'): boolean {
    const normalized = (targetApp || 'ALL').toUpperCase();
    return normalized === 'ALL' || normalized === currentApp;
  }

  @Get('app-status')
  @ApiOperation({
    summary: 'Estado remoto de actualización y mantenimiento para apps móviles TepozGo',
  })
  @ApiQuery({ name: 'app', required: false, enum: ['PASSENGER', 'DRIVER'] })
  @ApiQuery({ name: 'versionCode', required: false, type: Number })
  async getAppStatus(
    @Query('app') appParam?: string,
    @Query('versionCode') versionCodeParam?: string,
  ) {
    const currentApp: 'PASSENGER' | 'DRIVER' =
      (appParam || '').toUpperCase() === 'DRIVER' ? 'DRIVER' : 'PASSENGER';
    const currentVersionCode = Number.isFinite(Number(versionCodeParam))
      ? Number(versionCodeParam)
      : 1;

    // Respaldo de emergencia por variable de entorno en Render (funciona incluso si Supabase está caído)
    if (process.env.EMERGENCY_MAINTENANCE_MODE === 'true') {
      return {
        checkedAt: new Date().toISOString(),
        app: currentApp,
        maintenance: {
          enabled: true,
          title:
            process.env.EMERGENCY_MAINTENANCE_TITLE ||
            'Mantenimiento de emergencia',
          message:
            process.env.EMERGENCY_MAINTENANCE_MESSAGE ||
            'Estamos restableciendo el servicio lo más rápido posible. Gracias por tu paciencia.',
          etaLabel: process.env.EMERGENCY_MAINTENANCE_ETA || 'En breve',
        },
        update: {
          enabled: false,
          mandatory: false,
          title: '',
          message: '',
          versionName: '',
          minVersionCode: 1,
          storeUrl: '',
        },
      };
    }

    const cfg = await this.loadConfig();

    const showMaintenance =
      cfg.maintenanceEnabled && this.matchesTarget(cfg.maintenanceTargetApp, currentApp);

    const versionNeedsUpdate =
      cfg.updateShowToAll || currentVersionCode < cfg.updateMinVersionCode;
    const showUpdate =
      !showMaintenance &&
      cfg.updateModalEnabled &&
      this.matchesTarget(cfg.updateTargetApp, currentApp) &&
      versionNeedsUpdate;

    const storeUrl =
      currentApp === 'DRIVER'
        ? cfg.updateDriverStoreUrl
        : cfg.updatePassengerStoreUrl;

    return {
      checkedAt: new Date().toISOString(),
      updatedAt: cfg.updatedAt,
      app: currentApp,
      maintenance: {
        enabled: showMaintenance,
        title: cfg.maintenanceTitle,
        message: cfg.maintenanceMessage,
        etaLabel: cfg.maintenanceEtaLabel,
      },
      update: {
        enabled: showUpdate,
        mandatory: cfg.updateIsMandatory,
        title: cfg.updateTitle,
        message: cfg.updateMessage,
        versionName: cfg.updateVersionName,
        minVersionCode: cfg.updateMinVersionCode,
        storeUrl,
      },
    };
  }
}
