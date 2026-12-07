import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ClientProxy } from '@nestjs/microservices';
import { AuthProvider, User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomInt } from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import {
  GoogleLoginDto,
  JwtPayload,
  LoginUserDto,
  NOTIFICATION_EVENTS,
  RegisterUserDto,
  SERVICE_TOKENS,
  SavedPlaceItemDto,
  SendOtpDto,
  UpdateProfileDto,
  VerifyOtpDto,
  throwRpcHttpError,
} from '@app/common';
import { PrismaService } from '@app/database';
import { RedisService } from '@app/redis';

@Injectable()
export class AuthUsersService {
  private readonly logger = new Logger(AuthUsersService.name);
  private readonly googleClient: OAuth2Client;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    @Inject(SERVICE_TOKENS.NOTIFICATIONS) private readonly notificationsClient: ClientProxy,
  ) {
    this.googleClient = new OAuth2Client(this.config.get<string>('GOOGLE_CLIENT_ID'));
  }

  async googleLogin(dto: GoogleLoginDto) {
    const audiences = [
      this.config.get<string>('GOOGLE_CLIENT_ID'),
      this.config.get<string>('GOOGLE_ANDROID_CLIENT_ID'),
    ].filter((value): value is string => Boolean(value && value.trim()));

    if (audiences.length === 0) {
      throwRpcHttpError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'GOOGLE_CLIENT_ID no está configurado en el servidor',
      );
    }

    let payload;
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken: dto.idToken,
        audience: audiences,
      });
      payload = ticket.getPayload();
    } catch {
      throwRpcHttpError(HttpStatus.UNAUTHORIZED, 'Google idToken inválido o expirado');
    }

    if (!payload?.email || payload.email_verified === false) {
      throwRpcHttpError(
        HttpStatus.UNAUTHORIZED,
        'El token de Google no contiene un correo verificado',
      );
    }

    const emailLower = payload.email.toLowerCase();

    let user = await this.prisma.user.findFirst({
      where: {
        OR: [
          ...(payload.sub ? [{ googleSub: payload.sub }] : []),
          { email: emailLower },
        ],
      },
    });
    if (!user) {
      user = await this.prisma.user.create({
        data: {
          name: payload.name || emailLower.split('@')[0],
          email: emailLower,
          googleSub: payload.sub,
          avatarUrl: payload.picture,
          authProvider: AuthProvider.GOOGLE,
          isAdult: true,
          policyVersion: this.config.get<string>('CURRENT_POLICY_VERSION', '1.0.0'),
          policyAcceptedAt: new Date(),
        },
      });
    } else if (!user.googleSub && payload.sub) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleSub: payload.sub,
          avatarUrl: user.avatarUrl ?? payload.picture,
        },
      });
    }

    this.assertUserAccountActive(user);
    return this.issueTokenPair(user);
  }

  private assertUserAccountActive(user: { isActive: boolean; suspendedUntil: Date | null }) {
    if (!user.isActive || (user.suspendedUntil && user.suspendedUntil > new Date())) {
      throwRpcHttpError(
        HttpStatus.FORBIDDEN,
        'Tu cuenta se encuentra desactivada o suspendida. Comunícate con soporte TepozGo.',
      );
    }
  }

  async sendOtp(dto: SendOtpDto) {
    const otp = String(randomInt(100000, 999999));
    const ttlSeconds = Number(this.config.get<string>('OTP_TTL_SECONDS', '300'));
    const otpKey = `otp:phone:${dto.phone}`;

    await this.redis.client.set(otpKey, this.sha256(otp), 'EX', ttlSeconds);

    this.notificationsClient.emit(NOTIFICATION_EVENTS.SEND_OTP_SMS, {
      phone: dto.phone,
      code: otp,
      ttlSeconds,
    });

    const isMock = this.config.get<string>('OTP_PROVIDER', 'mock') === 'mock';
    this.logger.log(`OTP generado para ${dto.phone} (TTL=${ttlSeconds}s)`);

    return {
      sent: true,
      ttlSeconds,
      ...(isMock && process.env.NODE_ENV !== 'production' ? { devOtp: otp } : {}),
    };
  }

  async verifyOtp(dto: VerifyOtpDto) {
    const otpKey = `otp:phone:${dto.phone}`;
    const storedHash = await this.redis.client.get(otpKey);
    if (!storedHash || storedHash !== this.sha256(dto.code)) {
      throwRpcHttpError(HttpStatus.UNAUTHORIZED, 'Código OTP inválido o expirado');
    }

    await this.redis.client.del(otpKey);

    let user = await this.prisma.user.findUnique({ where: { phone: dto.phone } });
    if (!user) {
      user = await this.prisma.user.create({
        data: {
          name: `Pasajero ${dto.phone.slice(-4)}`,
          phone: dto.phone,
          authProvider: AuthProvider.PHONE,
          isAdult: true,
          policyVersion: this.config.get<string>('CURRENT_POLICY_VERSION', '1.0.0'),
          policyAcceptedAt: new Date(),
        },
      });
    }

    this.assertUserAccountActive(user);
    return this.issueTokenPair(user);
  }

  async register(dto: RegisterUserDto) {
    if (!dto.isAdult) {
      throwRpcHttpError(
        HttpStatus.BAD_REQUEST,
        'Debes confirmar ser mayor de 18 años para registrarte en TepozGo',
      );
    }

    if (!dto.email && !dto.phone) {
      throwRpcHttpError(HttpStatus.BAD_REQUEST, 'Debes proporcionar email o teléfono');
    }

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          ...(dto.email ? [{ email: dto.email.toLowerCase() }] : []),
          ...(dto.phone ? [{ phone: dto.phone }] : []),
        ],
      },
    });

    if (existing) {
      throwRpcHttpError(HttpStatus.CONFLICT, 'El correo o teléfono ya se encuentra registrado');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = await this.prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email?.toLowerCase(),
        phone: dto.phone,
        passwordHash,
        authProvider: AuthProvider.LOCAL,
        isAdult: true,
        residency: dto.residency,
        emergencyContact: dto.emergencyContact,
        policyVersion: dto.policyVersion,
        policyAcceptedAt: new Date(),
      },
    });

    return this.issueTokenPair(user);
  }

  async login(dto: LoginUserDto) {
    const identifier = dto.identifier.trim();
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: identifier.toLowerCase() }, { phone: identifier }],
      },
    });

    if (!user || !user.passwordHash) {
      throwRpcHttpError(HttpStatus.UNAUTHORIZED, 'Credenciales inválidas');
    }

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) {
      throwRpcHttpError(HttpStatus.UNAUTHORIZED, 'Credenciales inválidas');
    }

    this.assertUserAccountActive(user);
    return this.issueTokenPair(user);
  }

  async refresh(refreshToken: string) {
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
        secret: this.config.get<string>('JWT_REFRESH_SECRET', 'dev-refresh-secret'),
      });
    } catch {
      throwRpcHttpError(HttpStatus.UNAUTHORIZED, 'Refresh token inválido o expirado');
    }

    const tokenHash = this.sha256(refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
      throwRpcHttpError(HttpStatus.UNAUTHORIZED, 'Refresh token revocado o expirado');
    }

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) {
      throwRpcHttpError(HttpStatus.UNAUTHORIZED, 'Usuario no encontrado');
    }

    this.assertUserAccountActive(user);

    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    return this.issueTokenPair(user);
  }

  async logout(userId: string, refreshToken: string) {
    const tokenHash = this.sha256(refreshToken);
    await this.prisma.refreshToken.updateMany({
      where: { userId, tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { loggedOut: true };
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        driver: true,
        savedPlaces: { orderBy: { key: 'asc' } },
      },
    });

    if (!user) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Usuario no encontrado');
    }

    const { passwordHash: _ignored, ...safeUser } = user;
    return {
      ...safeUser,
      compliments: this.normalizeCompliments(safeUser.compliments),
    };
  }

  async updateMe(userId: string, dto: UpdateProfileDto) {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.residency !== undefined ? { residency: dto.residency } : {}),
        ...(dto.emergencyContact !== undefined ? { emergencyContact: dto.emergencyContact } : {}),
        ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
      },
    });

    const { passwordHash: _ignored, ...safeUser } = updated;
    return {
      ...safeUser,
      compliments: this.normalizeCompliments(safeUser.compliments),
    };
  }

  async getPlaces(userId: string) {
    return this.prisma.savedPlace.findMany({
      where: { userId },
      orderBy: { key: 'asc' },
    });
  }

  async upsertPlaces(userId: string, places: SavedPlaceItemDto[]) {
    await this.prisma.$transaction(
      places.map((place) =>
        this.prisma.savedPlace.upsert({
          where: { userId_key: { userId, key: place.key } },
          update: {
            title: place.title,
            address: place.address,
            lat: place.lat,
            lng: place.lng,
          },
          create: {
            userId,
            key: place.key,
            title: place.title,
            address: place.address,
            lat: place.lat,
            lng: place.lng,
          },
        }),
      ),
    );

    return this.getPlaces(userId);
  }

  async saveFcmToken(userId: string, fcmToken: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { fcmToken },
    });
    return { saved: true };
  }

  async recordCancellationStrike(userId: string) {
    const maxStrikes = Number(this.config.get<string>('MAX_CANCELLATION_STRIKES', '3'));
    const suspensionHours = Number(this.config.get<string>('SUSPENSION_HOURS', '24'));

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return null;

    const nextStrikes = user.cancellationStrikes + 1;
    const shouldSuspend = nextStrikes >= maxStrikes;
    const suspendedUntil = shouldSuspend
      ? new Date(Date.now() + suspensionHours * 60 * 60 * 1000)
      : user.suspendedUntil;

    return this.prisma.user.update({
      where: { id: userId },
      data: {
        cancellationStrikes: nextStrikes,
        suspendedUntil,
      },
      select: {
        id: true,
        cancellationStrikes: true,
        suspendedUntil: true,
      },
    });
  }

  private async issueTokenPair(user: User) {
    const driver = await this.prisma.driver.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });

    const payload: JwtPayload = {
      sub: user.id,
      role: user.role,
      driverId: driver?.id ?? null,
      email: user.email,
      phone: user.phone,
    };

    const accessSecret = this.config.get<string>('JWT_ACCESS_SECRET', 'dev-access-secret');
    const refreshSecret = this.config.get<string>('JWT_REFRESH_SECRET', 'dev-refresh-secret');
    const accessExpiresIn = this.config.get<string>('JWT_ACCESS_EXPIRES_IN', '15m');
    const refreshExpiresIn = this.config.get<string>('JWT_REFRESH_EXPIRES_IN', '30d');

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, { secret: accessSecret, expiresIn: accessExpiresIn as any }),
      this.jwtService.signAsync(payload, { secret: refreshSecret, expiresIn: refreshExpiresIn as any }),
    ]);

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: this.sha256(refreshToken),
        expiresAt,
      },
    });

    const { passwordHash: _ignored, ...safeUser } = user;
    return {
      accessToken,
      refreshToken,
      user: {
        ...safeUser,
        compliments: this.normalizeCompliments(safeUser.compliments),
      },
      driverId: driver?.id ?? null,
    };
  }

  private normalizeCompliments(value: unknown): string[] {
    if (Array.isArray(value)) {
      return value.map((item) => String(item));
    }
    if (value && typeof value === 'object') {
      return Object.entries(value as Record<string, number>)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .map(([tag]) => tag);
    }
    return [];
  }

  private sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
}
