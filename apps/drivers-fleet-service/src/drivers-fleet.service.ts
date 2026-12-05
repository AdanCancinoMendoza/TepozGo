import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthProvider, DriverStatus, RideStatus, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import {
  DriverUploadUrlDto,
  JwtPayload,
  REALTIME_CHANNEL,
  RegisterDriverAccountDto,
  RegisterDriverDto,
  SOCKET_EVENTS,
  SOCKET_ROOMS,
  UpdateDriverOnlineStatusDto,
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
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
    });

    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    return {
      id: driver.id,
      userId: driver.userId,
      name: driver.user.name,
      email: driver.user.email,
      phone: driver.user.phone,
      taxiNumber: driver.taxiNumber,
      concessionPlate: driver.concessionPlate,
      vehicleModel: driver.vehicleModel,
      vehicleColor: driver.vehicleColor,
      licenseNumber: driver.licenseNumber,
      driverPhotoUrl: driver.driverPhotoUrl,
      taxiPhotoUrl: driver.taxiPhotoUrl,
      isOnline: driver.isOnline,
      isAvailable: driver.isAvailable,
      status: driver.status,
      verificationStatus: driver.verificationStatus,
      isVerified: driver.isVerified,
      ratingAvg: driver.ratingAvg,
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
    const driver = await this.prisma.driver.findUnique({ where: { userId } });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    if (driver.status === DriverStatus.SUSPENDED) {
      throwRpcHttpError(
        HttpStatus.FORBIDDEN,
        'Tu cuenta de conductor se encuentra suspendida temporalmente',
      );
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
    const driver = await this.prisma.driver.findUnique({ where: { userId } });
    if (!driver) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Perfil de conductor no encontrado');
    }

    if (driver.status === DriverStatus.SUSPENDED) {
      throwRpcHttpError(
        HttpStatus.FORBIDDEN,
        'Tu cuenta de conductor se encuentra suspendida temporalmente',
      );
    }

    const isOnline = status === DriverStatus.AVAILABLE || status === DriverStatus.BUSY;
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
}
