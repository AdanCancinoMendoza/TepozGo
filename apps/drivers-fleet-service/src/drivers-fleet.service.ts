import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthProvider, DriverStatus, RideStatus, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import {
  DriverTopUpDto,
  DriverUploadUrlDto,
  JwtPayload,
  REALTIME_CHANNEL,
  RegisterDriverAccountDto,
  RegisterDriverDto,
  SOCKET_EVENTS,
  SOCKET_ROOMS,
  UpdateDriverDocumentsDto,
  UpdateDriverOnlineStatusDto,
  UpdateDriverPhotosDto,
  UpdateDriverRatesDto,
  throwRpcHttpError,
} from '@app/common';
import { PrismaService, SupabaseStorageService } from '@app/database';
import { RedisService } from '@app/redis';

@Injectable()
export class DriversFleetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly storage: SupabaseStorageService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async registerDriverAccount(dto: RegisterDriverAccountDto) {
    if (!dto.email && !dto.phone) {
      throwRpcHttpError(HttpStatus.BAD_REQUEST, 'Debes proporcionar email o teléfono');
    }

    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          ...(dto.email ? [{ email: dto.email.toLowerCase() }] : []),
          ...(dto.phone ? [{ phone: dto.phone }] : []),
        ],
      },
    });
    if (existingUser) {
      throwRpcHttpError(HttpStatus.CONFLICT, 'El correo o teléfono ya se encuentra registrado');
    }

    const existingDriver = await this.prisma.driver.findFirst({
      where: {
        OR: [{ taxiNumber: dto.taxiNumber }, { concessionPlate: dto.concessionPlate }],
      },
    });
    if (existingDriver) {
      throwRpcHttpError(
        HttpStatus.CONFLICT,
        'Ya existe un taxista registrado con ese número económico o placa de concesión',
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);

    const { user, driver } = await this.prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          name: dto.name,
          email: dto.email?.toLowerCase(),
          phone: dto.phone,
          passwordHash,
          authProvider: AuthProvider.LOCAL,
          role: UserRole.DRIVER,
          isAdult: dto.isAdult ?? true,
          policyVersion: dto.policyVersion ?? '1.0.0',
          policyAcceptedAt: new Date(),
        },
      });

      const createdDriver = await tx.driver.create({
        data: {
          userId: createdUser.id,
          taxiNumber: dto.taxiNumber,
          concessionPlate: dto.concessionPlate,
          vehicleModel: dto.vehicleModel,
          vehicleColor: dto.vehicleColor,
          licenseNumber: dto.licenseNumber,
          driverPhotoUrl: dto.driverPhotoUrl,
          taxiPhotoUrl: dto.taxiPhotoUrl,
          zoneId: dto.zoneId?.trim() || null,
          homeLocality: dto.homeLocality?.trim() || null,
          status: DriverStatus.OFFLINE,
          isOnline: false,
          isAvailable: true,
          verificationStatus: 'PENDING',
        },
      });

      return { user: createdUser, driver: createdDriver };
    });

    const payload: JwtPayload = {
      sub: user.id,
      role: user.role,
      driverId: driver.id,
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

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: createHash('sha256').update(refreshToken).digest('hex'),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    const { passwordHash: _ignored, ...safeUser } = user;
    return {
      accessToken,
      refreshToken,
      user: safeUser,
      driverId: driver.id,
      driver,
    };
  }

  async registerDriver(userId: string, dto: RegisterDriverDto) {
    const existing = await this.prisma.driver.findFirst({
      where: {
        OR: [
          { userId },
          { taxiNumber: dto.taxiNumber },
          { concessionPlate: dto.concessionPlate },
        ],
      },
    });

    if (existing) {
      throwRpcHttpError(
        HttpStatus.CONFLICT,
        'Ya existe un registro de taxista con este usuario, número económico o placa de concesión',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { role: UserRole.DRIVER },
      });

      return tx.driver.create({
        data: {
          userId,
          taxiNumber: dto.taxiNumber,
          concessionPlate: dto.concessionPlate,
          vehicleModel: dto.vehicleModel,
          vehicleColor: dto.vehicleColor,
          licenseNumber: dto.licenseNumber,
          driverPhotoUrl: dto.driverPhotoUrl,
          taxiPhotoUrl: dto.taxiPhotoUrl,
          zoneId: dto.zoneId?.trim() || null,
          homeLocality: dto.homeLocality?.trim() || null,
          status: DriverStatus.OFFLINE,
          isOnline: false,
          isAvailable: true,
          verificationStatus: 'PENDING',
        },
        include: {
          user: { select: { id: true, name: true, phone: true } },
        },
      });
    });
  }

  async getMyDriverProfile(userId: string) {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      include: {
        zone: {
          select: {
            id: true,
            name: true,
            municipality: true,
            radiusKm: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            role: true,
            isActive: true,
            ratingAvg: true,
            ratingCount: true,
            fiveStarPercent: true,
            compliments: true,
          },
        },
      },
    });

    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    const walletBalanceMxn = Number(driver.walletBalanceMxn ?? 0);
    const creditLimitMxn = this.resolveEffectiveCreditLimit(driver.creditLimitMxn);
    const isFrozen = this.isWalletFrozen(walletBalanceMxn, driver.billingStatus, creditLimitMxn);
    let isOnline = driver.isOnline;
    let isAvailable = driver.isAvailable;
    let status = driver.status;
    let billingStatus = driver.billingStatus;

    if (isFrozen) {
      if (isOnline || isAvailable || status !== DriverStatus.OFFLINE || billingStatus.toUpperCase() !== 'FROZEN') {
        await this.enforceFrozenOffline(driver.id);
      }
      isOnline = false;
      isAvailable = false;
      status = DriverStatus.OFFLINE;
      billingStatus = 'FROZEN';
    }

    return {
      id: driver.id,
      userId: driver.userId,
      name: driver.user.name,
      email: driver.user.email,
      phone: driver.user.phone,
      role: driver.user.role,
      taxiNumber: driver.taxiNumber,
      concessionPlate: driver.concessionPlate,
      vehicleModel: driver.vehicleModel,
      vehicleColor: driver.vehicleColor,
      licenseNumber: driver.licenseNumber,
      zoneId: driver.zoneId ?? null,
      zoneName: driver.zone?.name ?? null,
      homeLocality: driver.homeLocality ?? driver.zone?.name ?? null,
      driverPhotoUrl: driver.driverPhotoUrl,
      taxiPhotoUrl: driver.taxiPhotoUrl,
      baseFareMxn: Number(driver.baseFareMxn ?? 35),
      rateUnit: (driver.rateUnit === 'BLOCKS' ? 'BLOCKS' : 'KM') as 'KM' | 'BLOCKS',
      pricePerUnitMxn: Number(driver.pricePerUnitMxn ?? 12),
      extraPassengerFeeMxn: Number(driver.extraPassengerFeeMxn ?? 0),
      isOnline,
      isAvailable,
      isActive: driver.user.isActive,
      status,
      verificationStatus: driver.verificationStatus,
      verificationNotes: driver.verificationNotes,
      isVerified: driver.isVerified,
      verifiedAt: driver.verifiedAt,
      walletBalanceMxn,
      billingStatus,
      creditLimitMxn,
      ratingAvg: driver.ratingAvg || driver.user.ratingAvg,
      ratingCount: driver.user.ratingCount,
      fiveStarPercent: driver.user.fiveStarPercent,
      compliments: Array.isArray(driver.user.compliments) ? driver.user.compliments : [],
      completedTrips: driver.completedTrips,
      currentLat: driver.currentLat,
      currentLng: driver.currentLng,
      currentBearing: driver.currentBearing,
      locationUpdatedAt: driver.locationUpdatedAt,
      joinedAt: driver.createdAt,
      user: driver.user,
    };
  }

  async updateOnlineStatus(userId: string, dto: UpdateDriverOnlineStatusDto) {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      include: { user: { select: { isActive: true, suspendedUntil: true } } },
    });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    if (
      !driver.user.isActive ||
      (driver.user.suspendedUntil && driver.user.suspendedUntil > new Date()) ||
      driver.status === DriverStatus.SUSPENDED ||
      driver.verificationStatus.toUpperCase() === 'SUSPENDED'
    ) {
      throwRpcHttpError(
        HttpStatus.FORBIDDEN,
        'Tu cuenta de conductor se encuentra suspendida o desactivada',
      );
    }

    if (dto.isOnline) {
      if (!driver.isVerified || driver.verificationStatus.toUpperCase() !== 'APPROVED') {
        throwRpcHttpError(
          HttpStatus.FORBIDDEN,
          'Tu cuenta aún no está aprobada para conectarte y recibir viajes',
        );
      }

      const walletBalanceMxn = Number(driver.walletBalanceMxn ?? 0);
      if (this.isWalletFrozen(walletBalanceMxn, driver.billingStatus, driver.creditLimitMxn)) {
        await this.enforceFrozenOffline(driver.id);
        throwRpcHttpError(
          HttpStatus.PAYMENT_REQUIRED,
          'Tu cuenta llegó al límite de -5 monedas. Recarga saldo para volver a conectarte y aparecer a los pasajeros.',
        );
      }
    }

    const activeRide = await this.prisma.ride.findFirst({
      where: {
        driverId: driver.id,
        status: {
          in: [RideStatus.APPROACHING_PICKUP, RideStatus.ARRIVED_AT_PICKUP, RideStatus.IN_TRIP],
        },
      },
      select: { id: true },
    });

    const hasActiveRide = Boolean(activeRide);
    const nextIsAvailable = dto.isOnline ? !hasActiveRide : false;
    const nextStatus = !dto.isOnline
      ? DriverStatus.OFFLINE
      : hasActiveRide
        ? DriverStatus.BUSY
        : DriverStatus.AVAILABLE;

    const now = new Date();
    const hasCoords = dto.lat !== undefined && dto.lng !== undefined;

    const updated = await this.prisma.driver.update({
      where: { id: driver.id },
      data: {
        isOnline: dto.isOnline,
        isAvailable: nextIsAvailable,
        status: nextStatus,
        ...(hasCoords
          ? {
              currentLat: dto.lat,
              currentLng: dto.lng,
              currentBearing: dto.bearing ?? driver.currentBearing ?? 0,
              locationUpdatedAt: now,
            }
          : {}),
      },
    });

    if (dto.isOnline && nextIsAvailable) {
      if (hasCoords) {
        await this.redis.setDriverLocation(
          {
            driverId: driver.id,
            lat: dto.lat!,
            lng: dto.lng!,
            bearing: dto.bearing ?? 0,
            speed: 0,
            updatedAt: now.getTime(),
            rideId: null,
          },
          150,
        );
      }

      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        action: 'join_room',
        targetRoom: SOCKET_ROOMS.driver(driver.id),
        room: SOCKET_ROOMS.driversOnline(),
      });
    } else {
      if (!dto.isOnline) {
        await this.redis.removeDriverLocation(driver.id);
      }
      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        action: 'leave_room',
        targetRoom: SOCKET_ROOMS.driver(driver.id),
        room: SOCKET_ROOMS.driversOnline(),
      });
      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.driversOnline(),
        event: SOCKET_EVENTS.GEO_DRIVER_UNAVAILABLE,
        data: { driverId: driver.id, status: nextStatus },
      });
    }

    return updated;
  }

  async updateStatus(userId: string, status: DriverStatus) {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      include: { user: { select: { isActive: true, suspendedUntil: true } } },
    });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    if (
      !driver.user.isActive ||
      (driver.user.suspendedUntil && driver.user.suspendedUntil > new Date()) ||
      driver.status === DriverStatus.SUSPENDED ||
      driver.verificationStatus.toUpperCase() === 'SUSPENDED'
    ) {
      throwRpcHttpError(
        HttpStatus.FORBIDDEN,
        'Tu cuenta de conductor se encuentra suspendida temporalmente',
      );
    }

    const isOnline = status === DriverStatus.AVAILABLE || status === DriverStatus.BUSY;
    if (isOnline) {
      if (!driver.isVerified || driver.verificationStatus.toUpperCase() !== 'APPROVED') {
        throwRpcHttpError(
          HttpStatus.FORBIDDEN,
          'Tu cuenta aún no está aprobada para conectarte y recibir viajes',
        );
      }
      const walletBalanceMxn = Number(driver.walletBalanceMxn ?? 0);
      if (this.isWalletFrozen(walletBalanceMxn, driver.billingStatus, driver.creditLimitMxn)) {
        await this.enforceFrozenOffline(driver.id);
        throwRpcHttpError(
          HttpStatus.PAYMENT_REQUIRED,
          'Tu cuenta llegó al límite de -5 monedas. Recarga saldo para volver a conectarte y aparecer a los pasajeros.',
        );
      }
    }

    if (status === DriverStatus.AVAILABLE) {
      const activeRide = await this.prisma.ride.findFirst({
        where: {
          driverId: driver.id,
          status: {
            in: [RideStatus.APPROACHING_PICKUP, RideStatus.ARRIVED_AT_PICKUP, RideStatus.IN_TRIP],
          },
        },
        select: { id: true },
      });
      if (activeRide) {
        throwRpcHttpError(
          HttpStatus.CONFLICT,
          'No puedes marcarte como disponible mientras tienes un viaje activo',
        );
      }
    }
    const isAvailable = status === DriverStatus.AVAILABLE;

    const updated = await this.prisma.driver.update({
      where: { id: driver.id },
      data: { status, isOnline, isAvailable },
    });

    if (isOnline && isAvailable) {
      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        action: 'join_room',
        targetRoom: SOCKET_ROOMS.driver(driver.id),
        room: SOCKET_ROOMS.driversOnline(),
      });
    } else {
      if (status === DriverStatus.OFFLINE || status === DriverStatus.SUSPENDED) {
        await this.redis.removeDriverLocation(driver.id);
      }
      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        action: 'leave_room',
        targetRoom: SOCKET_ROOMS.driver(driver.id),
        room: SOCKET_ROOMS.driversOnline(),
      });
      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.driversOnline(),
        event: SOCKET_EVENTS.GEO_DRIVER_UNAVAILABLE,
        data: { driverId: driver.id, status },
      });
    }

    return updated;
  }

  async verifyDriver(driverId: string, adminRole: UserRole) {
    if (adminRole !== UserRole.ADMIN) {
      throwRpcHttpError(HttpStatus.FORBIDDEN, 'Solo un administrador puede verificar unidades');
    }

    const driver = await this.prisma.driver.findUnique({ where: { id: driverId } });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Conductor no encontrado');
    }

    return this.prisma.driver.update({
      where: { id: driverId },
      data: { isVerified: true, verificationStatus: 'APPROVED', verifiedAt: new Date() },
    });
  }

  async getPublicProfile(driverId: string, requesterUserId: string) {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      include: {
        zone: {
          select: {
            id: true,
            name: true,
            municipality: true,
            radiusKm: true,
          },
        },
        user: { select: { name: true, phone: true } },
      },
    });

    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Conductor no encontrado');
    }

    const activeRide = await this.prisma.ride.findFirst({
      where: {
        passengerId: requesterUserId,
        driverId: driver.id,
        status: {
          in: [RideStatus.APPROACHING_PICKUP, RideStatus.ARRIVED_AT_PICKUP, RideStatus.IN_TRIP],
        },
      },
      select: { id: true },
    });

    const phone = driver.user.phone
      ? activeRide
        ? driver.user.phone
        : `${driver.user.phone.slice(0, 4)}****${driver.user.phone.slice(-2)}`
      : null;

    return {
      id: driver.id,
      name: driver.user.name,
      taxiNumber: driver.taxiNumber,
      concessionPlate: driver.concessionPlate,
      vehicleModel: driver.vehicleModel,
      vehicleColor: driver.vehicleColor,
      driverPhotoUrl: driver.driverPhotoUrl,
      taxiPhotoUrl: driver.taxiPhotoUrl,
      ratingAvg: driver.ratingAvg,
      completedTrips: driver.completedTrips,
      status: driver.status,
      isOnline: driver.isOnline,
      isAvailable: driver.isAvailable,
      verificationStatus: driver.verificationStatus,
      isVerified: driver.isVerified,
      joinedAt: driver.createdAt,
      createdAt: driver.createdAt,
      phone,
    };
  }

  async getUploadUrl(userId: string, dto: DriverUploadUrlDto) {
    const safeFileName = dto.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const objectPath = `${userId}/${Date.now()}-${safeFileName}`;
    const signed = await this.storage.createSignedUploadUrl(dto.bucket, objectPath);

    return {
      bucket: dto.bucket,
      objectPath,
      signedUploadUrl: signed.signedUrl,
      token: signed.token,
      publicUrl:
        dto.bucket !== 'driver-documents'
          ? this.storage.getPublicUrl(dto.bucket, objectPath)
          : null,
    };
  }

  // ============================================================================
  // Cartera Prepago ($1 MXN / viaje), Ganancias, Calificaciones y Reenvío Docs
  // ============================================================================

  async getWalletSummary(userId: string) {
    const driver = await this.prisma.driver.findUnique({ where: { userId } });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    const walletBalanceMxn = Number(driver.walletBalanceMxn ?? 0);
    const creditLimitMxn = this.resolveEffectiveCreditLimit(driver.creditLimitMxn);
    const isFrozen = this.isWalletFrozen(walletBalanceMxn, driver.billingStatus, creditLimitMxn);
    const billingStatus = isFrozen ? 'FROZEN' : driver.billingStatus;
    if (
      isFrozen &&
      (driver.isOnline ||
        driver.isAvailable ||
        driver.status !== DriverStatus.OFFLINE ||
        driver.billingStatus.toUpperCase() !== 'FROZEN')
    ) {
      await this.enforceFrozenOffline(driver.id);
    }

    const parsedFee = Number(this.config.get<string>('PLATFORM_FEE_MXN', '2'));
    const feePerRideMxn = Number.isFinite(parsedFee) && parsedFee > 0 ? parsedFee : 2.0;
    const availableRides = Math.max(0, Math.floor((walletBalanceMxn + creditLimitMxn) / feePerRideMxn));
    const speiClabe = this.config.get<string>('TEPOZGO_SPEI_CLABE', '646180110400000001');
    const unitRef = driver.taxiNumber.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12);

    return {
      walletBalanceMxn,
      billingStatus,
      feePerRideMxn,
      availableRides,
      creditLimitMxn,
      speiClabe,
      speiReference: `TEPOZ-${unitRef || driver.id.slice(0, 6).toUpperCase()}`,
    };
  }

  private resolveEffectiveCreditLimit(rawCreditLimit: unknown): number {
    const parsed = Number(rawCreditLimit ?? 5);
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 5) : 5;
  }

  private isWalletFrozen(balanceMxn: number, billingStatus: string, rawCreditLimit: unknown): boolean {
    const limit = this.resolveEffectiveCreditLimit(rawCreditLimit);
    return billingStatus.toUpperCase() === 'FROZEN' || balanceMxn <= -limit;
  }

  private async enforceFrozenOffline(driverId: string): Promise<void> {
    await this.prisma.driver.update({
      where: { id: driverId },
      data: {
        isOnline: false,
        isAvailable: false,
        status: DriverStatus.OFFLINE,
        billingStatus: 'FROZEN',
      },
    });
    await this.redis.removeDriverLocation(driverId);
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
  }

  async getWalletLedger(userId: string, limit = 50, offset = 0) {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    const entries = await this.prisma.driverWalletLedger.findMany({
      where: { driverId: driver.id },
      orderBy: { createdAt: 'desc' },
      take: Math.min(100, Math.max(1, limit)),
      skip: Math.max(0, offset),
    });

    return entries.map((e) => ({
      id: e.id,
      type: e.type,
      amountMxn: Number(e.amountMxn),
      description: e.description,
      balanceAfterMxn: Number(e.balanceAfterMxn),
      createdAt: e.createdAt.toISOString(),
    }));
  }

  async getEarningsSummary(userId: string) {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    // Inicio de hoy en America/Mexico_City (UTC-6 estándar) y ventana de 7 días
    const now = new Date();
    const mxDateParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const startOfToday = new Date(`${mxDateParts}T00:00:00-06:00`);
    const startOfWeek = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);

    const rides = await this.prisma.ride.findMany({
      where: {
        driverId: driver.id,
        status: RideStatus.COMPLETED,
        completedAt: { gte: startOfWeek },
      },
      select: {
        agreedFareMxn: true,
        suggestedFareMxn: true,
        completedAt: true,
      },
    });

    let todayCashMxn = 0;
    let todayRides = 0;
    let weekCashMxn = 0;
    let weekRides = 0;

    for (const r of rides) {
      const fare = Number(r.agreedFareMxn ?? r.suggestedFareMxn ?? 0);
      weekCashMxn += fare;
      weekRides += 1;
      if (r.completedAt && r.completedAt >= startOfToday) {
        todayCashMxn += fare;
        todayRides += 1;
      }
    }

    return {
      todayCashMxn,
      todayRides,
      todayFeesMxn: todayRides * 1.0,
      weekCashMxn,
      weekRides,
      weekFeesMxn: weekRides * 1.0,
    };
  }

  async requestWalletTopUp(userId: string, dto: DriverTopUpDto) {
    const driver = await this.prisma.driver.findUnique({ where: { userId } });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    const amountMxn = Math.round(dto.amountMxn);
    const method = dto.method ?? 'SPEI';
    const speiClabe = this.config.get<string>('TEPOZGO_SPEI_CLABE', '646180110400000001');
    const unitRef = driver.taxiNumber.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
    const speiReference = `SPEI-${unitRef || driver.id.slice(0, 6).toUpperCase()}-${Date.now().toString().slice(-4)}`;

    const payment = await this.prisma.driverPayment.create({
      data: {
        driverId: driver.id,
        amountMxn,
        coinsCredited: amountMxn,
        method,
        status: 'PENDING',
        reference: speiReference,
        notes: `Solicitud de recarga desde App Taxista (${method})`,
      },
    });

    return {
      id: payment.id,
      amountMxn,
      status: payment.status,
      paymentUrl: null,
      speiClabe,
      speiReference,
      message:
        'Solicitud registrada. En cuanto administración valide tu pago, tus monedas se acreditarán automáticamente.',
    };
  }

  async getDriverRatings(userId: string, limit = 20, offset = 0) {
    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      include: {
        zone: {
          select: {
            id: true,
            name: true,
            municipality: true,
            radiusKm: true,
          },
        },
        user: { select: { id: true, ratingAvg: true, ratingCount: true } },
      },
    });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    const [allStarsAndTags, recent] = await Promise.all([
      this.prisma.rideRating.findMany({
        where: { toUserId: driver.userId },
        select: { stars: true, tags: true },
      }),
      this.prisma.rideRating.findMany({
        where: { toUserId: driver.userId },
        orderBy: { createdAt: 'desc' },
        take: Math.min(100, Math.max(1, limit)),
        skip: Math.max(0, offset),
        include: {
          fromUser: { select: { name: true } },
        },
      }),
    ]);

    const breakdown: Record<'5' | '4' | '3' | '2' | '1', number> = {
      '5': 0,
      '4': 0,
      '3': 0,
      '2': 0,
      '1': 0,
    };
    const tagCounts: Record<string, number> = {};

    for (const r of allStarsAndTags) {
      const key = String(Math.min(5, Math.max(1, r.stars))) as '5' | '4' | '3' | '2' | '1';
      breakdown[key] += 1;
      for (const tag of r.tags) {
        tagCounts[tag] = (tagCounts[tag] ?? 0) + 1;
      }
    }

    const topTags = Object.entries(tagCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag, count]) => ({ tag, count }));

    return {
      averageRating: driver.ratingAvg || driver.user.ratingAvg || 0,
      ratingCount: allStarsAndTags.length,
      breakdown,
      topTags,
      recentReviews: recent.map((r) => ({
        id: r.id,
        rideId: r.rideId,
        stars: r.stars,
        tags: r.tags,
        comment: r.comment,
        passengerName: r.fromUser?.name ?? 'Pasajero TepozGo',
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  private async resolveStoredPhotoUrl(
    bucket: 'driver-avatars' | 'taxi-photos',
    userId: string,
    incomingUrl: string,
  ): Promise<string> {
    const trimmed = incomingUrl.trim();
    if (!trimmed) {
      throwRpcHttpError(HttpStatus.BAD_REQUEST, 'La fotografía proporcionada no es válida');
    }

    const dataUriMatch = trimmed.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (dataUriMatch && this.storage.isConfigured()) {
      const rawSubtype = dataUriMatch[1].toLowerCase();
      const ext = rawSubtype === 'png' ? 'png' : rawSubtype === 'webp' ? 'webp' : 'jpg';
      const contentType = `image/${rawSubtype === 'jpg' ? 'jpeg' : rawSubtype}`;
      const buffer = Buffer.from(dataUriMatch[2].replace(/\s+/g, ''), 'base64');
      const prefix = bucket === 'driver-avatars' ? 'avatar' : 'taxi';
      const objectPath = `${userId}/${prefix}-${Date.now()}.${ext}`;
      try {
        return await this.storage.uploadBuffer(bucket, objectPath, buffer, contentType, true);
      } catch {
        // Si el bucket aún no existe o Storage falla, conservar la Data-URI compacta en BD
        return trimmed;
      }
    }

    return trimmed;
  }

  private async cleanupReplacedPhoto(
    previousUrl: string | null | undefined,
    newUrl: string | null | undefined,
  ): Promise<void> {
    if (!previousUrl || previousUrl === newUrl) {
      return;
    }
    await this.storage.deleteByUrl(previousUrl).catch(() => false);
  }

  /**
   * Actualiza la foto del operador y/o la foto de la unidad SIN perder verificación
   * ni desconectar al taxista, reemplazando y eliminando la fotografía anterior.
   */
  async updateDriverPhotos(userId: string, dto: UpdateDriverPhotosDto) {
    const hasDriverPhoto = Boolean(dto.driverPhotoUrl?.trim());
    const hasTaxiPhoto = Boolean(dto.taxiPhotoUrl?.trim());
    if (!hasDriverPhoto && !hasTaxiPhoto) {
      throwRpcHttpError(
        HttpStatus.BAD_REQUEST,
        'Debes enviar al menos una fotografía nueva (driverPhotoUrl o taxiPhotoUrl)',
      );
    }

    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      include: { user: { select: { id: true, avatarUrl: true } } },
    });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    const previousDriverPhoto = driver.driverPhotoUrl;
    const previousUserAvatar = driver.user?.avatarUrl;
    const previousTaxiPhoto = driver.taxiPhotoUrl;

    const nextDriverPhoto = hasDriverPhoto
      ? await this.resolveStoredPhotoUrl('driver-avatars', userId, dto.driverPhotoUrl!)
      : undefined;
    const nextTaxiPhoto = hasTaxiPhoto
      ? await this.resolveStoredPhotoUrl('taxi-photos', userId, dto.taxiPhotoUrl!)
      : undefined;

    await this.prisma.$transaction(async (tx) => {
      await tx.driver.update({
        where: { id: driver.id },
        data: {
          ...(nextDriverPhoto ? { driverPhotoUrl: nextDriverPhoto } : {}),
          ...(nextTaxiPhoto ? { taxiPhotoUrl: nextTaxiPhoto } : {}),
        },
      });
      if (nextDriverPhoto) {
        await tx.user.update({
          where: { id: userId },
          data: { avatarUrl: nextDriverPhoto },
        });
      }
    });

    // Eliminar de Supabase Storage las fotografías anteriores para no acumular memoria/almacenamiento
    if (nextDriverPhoto) {
      await this.cleanupReplacedPhoto(previousDriverPhoto, nextDriverPhoto);
      if (previousUserAvatar && previousUserAvatar !== previousDriverPhoto) {
        await this.cleanupReplacedPhoto(previousUserAvatar, nextDriverPhoto);
      }
    }
    if (nextTaxiPhoto) {
      await this.cleanupReplacedPhoto(previousTaxiPhoto, nextTaxiPhoto);
    }

    return this.getMyDriverProfile(userId);
  }

  async updateDriverDocuments(userId: string, dto: UpdateDriverDocumentsDto) {
    const driver = await this.prisma.driver.findUnique({ where: { userId } });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    const previousDriverPhoto = driver.driverPhotoUrl;
    const previousTaxiPhoto = driver.taxiPhotoUrl;

    const nextDriverPhoto = dto.driverPhotoUrl?.trim()
      ? await this.resolveStoredPhotoUrl('driver-avatars', userId, dto.driverPhotoUrl)
      : undefined;
    const nextTaxiPhoto = dto.taxiPhotoUrl?.trim()
      ? await this.resolveStoredPhotoUrl('taxi-photos', userId, dto.taxiPhotoUrl)
      : undefined;

    const updated = await this.prisma.driver.update({
      where: { id: driver.id },
      data: {
        ...(dto.taxiNumber?.trim() ? { taxiNumber: dto.taxiNumber.trim() } : {}),
        ...(dto.concessionPlate?.trim()
          ? { concessionPlate: dto.concessionPlate.trim().toUpperCase() }
          : {}),
        ...(dto.vehicleModel?.trim() ? { vehicleModel: dto.vehicleModel.trim() } : {}),
        ...(dto.vehicleColor?.trim() ? { vehicleColor: dto.vehicleColor.trim() } : {}),
        ...(dto.licenseNumber?.trim()
          ? { licenseNumber: dto.licenseNumber.trim().toUpperCase() }
          : {}),
        ...(nextDriverPhoto ? { driverPhotoUrl: nextDriverPhoto } : {}),
        ...(nextTaxiPhoto ? { taxiPhotoUrl: nextTaxiPhoto } : {}),
        verificationStatus: 'PENDING',
        verificationNotes: null,
        isVerified: false,
        isOnline: false,
        status: DriverStatus.OFFLINE,
      },
    });

    if (nextDriverPhoto) {
      await this.cleanupReplacedPhoto(previousDriverPhoto, nextDriverPhoto);
    }
    if (nextTaxiPhoto) {
      await this.cleanupReplacedPhoto(previousTaxiPhoto, nextTaxiPhoto);
    }

    return this.getMyDriverProfile(updated.userId);
  }

  async updateDriverRates(userId: string, dto: UpdateDriverRatesDto) {
    const driver = await this.prisma.driver.findUnique({ where: { userId } });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    const rateUnit = dto.rateUnit === 'BLOCKS' ? 'BLOCKS' : 'KM';
    const baseFareMxn = Math.round(Number(dto.baseFareMxn) * 100) / 100;
    const pricePerUnitMxn = Math.round(Number(dto.pricePerUnitMxn) * 100) / 100;
    const extraPassengerFeeMxn = Math.max(
      0,
      Math.min(100, Math.round(Number(dto.extraPassengerFeeMxn ?? 0) * 100) / 100),
    );

    await this.prisma.driver.update({
      where: { id: driver.id },
      data: {
        baseFareMxn,
        rateUnit,
        pricePerUnitMxn,
        extraPassengerFeeMxn,
      },
    });

    return this.getMyDriverProfile(userId);
  }

  async getHistoryInsights(userId: string, rawPeriod = 'week') {
    const period: 'day' | 'week' | 'month' =
      rawPeriod === 'day' || rawPeriod === 'month' ? rawPeriod : 'week';

    const driver = await this.prisma.driver.findUnique({
      where: { userId },
      include: {
        zone: { select: { id: true, name: true } },
        user: { select: { name: true, ratingAvg: true, ratingCount: true } },
      },
    });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    // Calcular ventana de tiempo en hora de México (UTC-6 aproximado estable)
    const now = new Date();
    const mxOffsetMs = -6 * 60 * 60 * 1000;
    const mxNow = new Date(now.getTime() + mxOffsetMs);
    const mxStartOfTodayUtc = new Date(
      Date.UTC(mxNow.getUTCFullYear(), mxNow.getUTCMonth(), mxNow.getUTCDate()) - mxOffsetMs,
    );

    const periodStart =
      period === 'day'
        ? mxStartOfTodayUtc
        : period === 'week'
          ? new Date(mxStartOfTodayUtc.getTime() - 6 * 24 * 60 * 60 * 1000)
          : new Date(
              Date.UTC(mxNow.getUTCFullYear(), mxNow.getUTCMonth(), 1) - mxOffsetMs,
            );

    // Determinar grupo de compañeros: misma zona si hay >= 2 taxistas en la zona; si no, toda la flotilla
    let peerDrivers = driver.zoneId
      ? await this.prisma.driver.findMany({
          where: { zoneId: driver.zoneId, verificationStatus: 'APPROVED' },
          select: { id: true },
        })
      : [];

    let scopeLabel = driver.zone?.name ? `Zona ${driver.zone.name}` : 'Flotilla TepozGo';
    if (peerDrivers.length < 2) {
      peerDrivers = await this.prisma.driver.findMany({
        where: { verificationStatus: 'APPROVED' },
        select: { id: true },
      });
      scopeLabel = 'Flotilla TepozGo';
    }
    const peerIds = Array.from(new Set([...peerDrivers.map((d) => d.id), driver.id]));

    const periodRides = await this.prisma.ride.findMany({
      where: {
        driverId: { in: peerIds },
        status: RideStatus.COMPLETED,
        createdAt: { gte: periodStart },
      },
      include: {
        passenger: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Agregar métricas por cada compañero
    const statsByDriver = new Map<string, { trips: number; salesMxn: number }>();
    for (const id of peerIds) {
      statsByDriver.set(id, { trips: 0, salesMxn: 0 });
    }

    const myRides: typeof periodRides = [];
    for (const r of periodRides) {
      if (!r.driverId) continue;
      const fare = Number(r.agreedFareMxn ?? r.suggestedFareMxn ?? 0);
      const entry = statsByDriver.get(r.driverId) ?? { trips: 0, salesMxn: 0 };
      entry.trips += 1;
      entry.salesMxn += fare;
      statsByDriver.set(r.driverId, entry);
      if (r.driverId === driver.id) {
        myRides.push(r);
      }
    }

    const myStats = statsByDriver.get(driver.id) ?? { trips: 0, salesMxn: 0 };
    const allPeersStats = Array.from(statsByDriver.entries()).map(([id, s]) => ({
      driverId: id,
      trips: s.trips,
      salesMxn: Math.round(s.salesMxn * 100) / 100,
    }));

    const totalPeers = Math.max(1, allPeersStats.length);
    const peerAvgTrips =
      Math.round(
        (allPeersStats.reduce((acc, s) => acc + s.trips, 0) / totalPeers) * 10,
      ) / 10;
    const peerAvgSalesMxn =
      Math.round(
        (allPeersStats.reduce((acc, s) => acc + s.salesMxn, 0) / totalPeers) * 100,
      ) / 100;

    const sortedBySales = [...allPeersStats].sort(
      (a, b) => b.salesMxn - a.salesMxn || b.trips - a.trips,
    );
    const sortedByTrips = [...allPeersStats].sort(
      (a, b) => b.trips - a.trips || b.salesMxn - a.salesMxn,
    );

    const rankBySales = sortedBySales.findIndex((s) => s.driverId === driver.id) + 1;
    const rankByTrips = sortedByTrips.findIndex((s) => s.driverId === driver.id) + 1;
    const topPeerTrips = sortedByTrips[0]?.trips ?? 0;
    const topPeerSalesMxn = sortedBySales[0]?.salesMxn ?? 0;

    const percentAboveAvgSales =
      peerAvgSalesMxn > 0
        ? Math.round(((myStats.salesMxn - peerAvgSalesMxn) / peerAvgSalesMxn) * 100)
        : myStats.salesMxn > 0
          ? 100
          : 0;
    const percentAboveAvgTrips =
      peerAvgTrips > 0
        ? Math.round(((myStats.trips - peerAvgTrips) / peerAvgTrips) * 100)
        : myStats.trips > 0
          ? 100
          : 0;

    const isAboveAverage =
      myStats.trips > 0 &&
      (myStats.salesMxn >= peerAvgSalesMxn || myStats.trips >= peerAvgTrips);

    let celebrationTitle = '¡Sigue sumando viajes!';
    let celebrationMessage =
      myStats.trips === 0
        ? `Aún no registras viajes en este periodo. Conéctate para subir en el ranking de ${scopeLabel}.`
        : `Vas a buen ritmo en ${scopeLabel}. Con unos viajes más superarás el promedio de tus compañeros.`;

    if (isAboveAverage && rankBySales === 1 && myStats.trips > 0) {
      celebrationTitle = '¡Felicidades, eres el #1!';
      celebrationMessage =
        totalPeers > 1
          ? `Lideras ${scopeLabel} superando a tus compañeros en ventas y viajes. ¡Excelente trabajo!`
          : `Llevas una racha increíble en ${scopeLabel}. ¡Sigue así!`;
    } else if (isAboveAverage) {
      celebrationTitle = '¡Felicidades, estás arriba del promedio!';
      celebrationMessage = `Ocupas el puesto #${rankBySales} de ${totalPeers} en ${scopeLabel}, superando el rango promedio de tus compañeros.`;
    }

    // Construir barras animadas según periodo
    const bars: Array<{ label: string; trips: number; salesMxn: number }> = [];
    if (period === 'day') {
      const blocks = [
        { label: '00-04h', start: 0, end: 4 },
        { label: '04-08h', start: 4, end: 8 },
        { label: '08-12h', start: 8, end: 12 },
        { label: '12-16h', start: 12, end: 16 },
        { label: '16-20h', start: 16, end: 20 },
        { label: '20-24h', start: 20, end: 24 },
      ];
      for (const b of blocks) {
        const matched = myRides.filter((r) => {
          const h = new Date(r.createdAt.getTime() + mxOffsetMs).getUTCHours();
          return h >= b.start && h < b.end;
        });
        bars.push({
          label: b.label,
          trips: matched.length,
          salesMxn: Math.round(
            matched.reduce(
              (acc, r) => acc + Number(r.agreedFareMxn ?? r.suggestedFareMxn ?? 0),
              0,
            ),
          ),
        });
      }
    } else if (period === 'week') {
      const weekdays = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
      for (let i = 6; i >= 0; i--) {
        const dayStart = new Date(mxStartOfTodayUtc.getTime() - i * 24 * 60 * 60 * 1000);
        const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
        const matched = myRides.filter(
          (r) => r.createdAt >= dayStart && r.createdAt < dayEnd,
        );
        const mxDay = new Date(dayStart.getTime() + mxOffsetMs);
        bars.push({
          label: i === 0 ? 'Hoy' : weekdays[mxDay.getUTCDay()],
          trips: matched.length,
          salesMxn: Math.round(
            matched.reduce(
              (acc, r) => acc + Number(r.agreedFareMxn ?? r.suggestedFareMxn ?? 0),
              0,
            ),
          ),
        });
      }
    } else {
      for (let w = 0; w < 4; w++) {
        const startDay = w * 7 + 1;
        const endDay = w === 3 ? 32 : (w + 1) * 7 + 1;
        const matched = myRides.filter((r) => {
          const d = new Date(r.createdAt.getTime() + mxOffsetMs).getUTCDate();
          return d >= startDay && d < endDay;
        });
        bars.push({
          label: `Sem ${w + 1}`,
          trips: matched.length,
          salesMxn: Math.round(
            matched.reduce(
              (acc, r) => acc + Number(r.agreedFareMxn ?? r.suggestedFareMxn ?? 0),
              0,
            ),
          ),
        });
      }
    }

    // Calcular kilómetros recorridos y tiempo promedio de viaje del operador en el periodo
    const haversineKm = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
      const toRad = (deg: number) => (deg * Math.PI) / 180;
      const dLat = toRad(lat2 - lat1);
      const dLng = toRad(lng2 - lng1);
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
      return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    const computeRideDistanceKm = (r: (typeof myRides)[number]): number => {
      const stored = Number(r.distanceKm ?? 0);
      if (Number.isFinite(stored) && stored > 0) return stored;
      if (
        r.destLat != null &&
        r.destLng != null &&
        Number.isFinite(r.pickupLat) &&
        Number.isFinite(r.pickupLng)
      ) {
        return haversineKm(r.pickupLat, r.pickupLng, r.destLat, r.destLng);
      }
      return 0;
    };

    const computeRideDurationMin = (r: (typeof myRides)[number], distKm: number): number => {
      const endMs = r.completedAt?.getTime();
      const startMs = r.startedAt?.getTime() ?? r.acceptedAt?.getTime();
      if (endMs && startMs && endMs > startMs) {
        const mins = (endMs - startMs) / 60000;
        if (mins >= 1 && mins <= 240) return mins;
      }
      if (distKm > 0) {
        return Math.max(2, (distKm / 24) * 60);
      }
      return 0;
    };

    let totalDistanceKmRaw = 0;
    let totalDurationMinRaw = 0;
    let durationCount = 0;
    const rideMeta = new Map<string, { distanceKm: number; durationMin: number }>();

    for (const r of myRides) {
      const distKm = computeRideDistanceKm(r);
      const durMin = computeRideDurationMin(r, distKm);
      totalDistanceKmRaw += distKm;
      if (durMin > 0) {
        totalDurationMinRaw += durMin;
        durationCount += 1;
      }
      rideMeta.set(r.id, {
        distanceKm: Math.round(distKm * 10) / 10,
        durationMin: Math.round(durMin),
      });
    }

    const totalDistanceKm = Math.round(totalDistanceKmRaw * 10) / 10;
    const avgDurationMin =
      durationCount > 0 ? Math.round((totalDurationMinRaw / durationCount) * 10) / 10 : 0;

    // Obtener comentarios y calificaciones reales dejadas por pasajeros
    const receivedRatings = await this.prisma.rideRating.findMany({
      where: { toUserId: driver.userId },
      include: {
        fromUser: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 15,
    });

    const computedRatingAvg =
      driver.ratingAvg ||
      driver.user.ratingAvg ||
      (receivedRatings.length > 0
        ? Math.round(
            (receivedRatings.reduce((acc, item) => acc + item.stars, 0) /
              receivedRatings.length) *
              10,
          ) / 10
        : 0);
    const totalRatingsCount = Math.max(
      Number(driver.user.ratingCount || 0),
      receivedRatings.length,
    );

    return {
      period,
      scopeLabel,
      myTrips: myStats.trips,
      mySalesMxn: Math.round(myStats.salesMxn * 100) / 100,
      myAvgFareMxn:
        myStats.trips > 0
          ? Math.round((myStats.salesMxn / myStats.trips) * 100) / 100
          : 0,
      totalDistanceKm,
      avgDurationMin,
      myRatingAvg: computedRatingAvg,
      myRatingCount: totalRatingsCount,
      totalPeers,
      rankBySales,
      rankByTrips,
      peerAvgTrips,
      peerAvgSalesMxn,
      topPeerTrips,
      topPeerSalesMxn,
      percentAboveAvgTrips,
      percentAboveAvgSales,
      isAboveAverage,
      celebrationTitle,
      celebrationMessage,
      bars,
      recentComments: receivedRatings.map((rt) => ({
        id: rt.id,
        stars: rt.stars,
        comment: rt.comment ?? '',
        tags: Array.isArray(rt.tags) ? rt.tags : [],
        passengerName: rt.fromUser?.name ?? 'Pasajero',
        createdAt: rt.createdAt.toISOString(),
      })),
      recentTrips: myRides.slice(0, 15).map((r) => {
        const meta = rideMeta.get(r.id);
        return {
          id: r.id,
          pickupAddress: r.pickupAddress,
          destAddress: r.destAddress || 'Destino acordado',
          fareMxn: Math.round(Number(r.agreedFareMxn ?? r.suggestedFareMxn ?? 0) * 100) / 100,
          distanceKm: meta?.distanceKm ?? 0,
          durationMin: meta?.durationMin ?? 0,
          completedAt: (r.completedAt ?? r.createdAt).toISOString(),
          passengerName: r.passenger?.name ?? 'Pasajero',
        };
      }),
    };
  }
}
