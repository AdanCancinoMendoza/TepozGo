import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as admin from 'firebase-admin';
import { PrismaService } from '@app/database';

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsService.name);
  private fcmReady = false;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    const projectId = this.config.get<string>('FIREBASE_PROJECT_ID');
    const clientEmail = this.config.get<string>('FIREBASE_CLIENT_EMAIL');
    const privateKey = this.config.get<string>('FIREBASE_PRIVATE_KEY')?.replace(/\\n/g, '\n');

    if (projectId && clientEmail && privateKey) {
      if (admin.apps.length === 0) {
        admin.initializeApp({
          credential: admin.credential.cert({ projectId, clientEmail, privateKey }),
        });
      }
      this.fcmReady = true;
      this.logger.log('Firebase Admin SDK (FCM) inicializado correctamente.');
    } else {
      this.logger.warn(
        'Credenciales FIREBASE_* no configuradas; notificaciones push en modo log local.',
      );
    }
  }

  async sendPushToUser(
    userId: string,
    title: string,
    body: string,
    data: Record<string, string> = {},
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fcmToken: true },
    });

    if (!user?.fcmToken) {
      this.logger.debug(`Usuario ${userId} sin fcmToken registrado; se omite push.`);
      return;
    }

    if (!this.fcmReady) {
      this.logger.log(`[FCM MOCK] -> user=${userId} | "${title}": ${body}`);
      return;
    }

    try {
      await admin.messaging().send({
        token: user.fcmToken,
        notification: { title, body },
        data,
        android: {
          priority: 'high',
          notification: { channelId: 'tepozgo_rides' },
        },
      });
    } catch (err) {
      this.logger.error(`Error enviando push FCM a ${userId}: ${(err as Error).message}`);
    }
  }

  async sendPushToDriver(
    driverId: string,
    title: string,
    body: string,
    data: Record<string, string> = {},
  ): Promise<void> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { userId: true },
    });
    if (!driver?.userId) return;
    await this.sendPushToUser(driver.userId, title, body, data);
  }

  async sendPushToOnlineDrivers(
    driverIds: string[],
    title: string,
    body: string,
    data: Record<string, string> = {},
  ): Promise<void> {
    const drivers = await this.prisma.driver.findMany({
      where:
        driverIds.length > 0
          ? { id: { in: driverIds } }
          : {
              isOnline: true,
              isAvailable: true,
              isVerified: true,
              verificationStatus: 'APPROVED',
            },
      select: { userId: true },
      take: 40,
    });

    if (drivers.length === 0) return;
    await Promise.allSettled(
      drivers.map((d) => this.sendPushToUser(d.userId, title, body, data)),
    );
  }

  async sendOtpSms(phone: string, code: string, ttlSeconds: number): Promise<void> {
    const provider = this.config.get<string>('OTP_PROVIDER', 'mock');
    if (provider === 'mock') {
      this.logger.log(
        `[OTP MOCK] Código para ${phone}: ${code} (expira en ${ttlSeconds}s)`,
      );
      return;
    }

    // Punto de integración listo para Twilio / WhatsApp Cloud API / Vonage
    this.logger.log(`Enviando OTP vía proveedor=${provider} a ${phone}`);
  }

  async sendAdminTelegramAlert(message: string): Promise<void> {
    const botToken = this.config.get<string>('TELEGRAM_BOT_TOKEN')?.trim();
    const chatId = this.config.get<string>('TELEGRAM_ADMIN_CHAT_ID')?.trim();
    if (!botToken || !chatId) {
      this.logger.warn(
        'TELEGRAM_BOT_TOKEN o TELEGRAM_ADMIN_CHAT_ID no configurados; alerta SOS solo en logs y TepozAdmin.',
      );
      return;
    }

    try {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: message,
          disable_web_page_preview: false,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        this.logger.error(`Error Telegram SOS HTTP ${res.status}: ${await res.text()}`);
      } else {
        this.logger.log('Alerta SOS enviada al administrador por Telegram.');
      }
    } catch (err) {
      this.logger.error(`Error enviando Telegram SOS: ${(err as Error).message}`);
    }
  }
}
