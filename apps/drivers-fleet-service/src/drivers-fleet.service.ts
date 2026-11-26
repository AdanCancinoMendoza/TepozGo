import { HttpStatus, Injectable } from '@nestjs/common';
import { DriverStatus, RideStatus, UserRole } from '@prisma/client';
import {
  DriverUploadUrlDto,
  REALTIME_CHANNEL,
  RegisterDriverDto,
  SOCKET_EVENTS,
  SOCKET_ROOMS,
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
  ) { }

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
          driverPhotoUrl: dto.driverPhotoUrl,
          taxiPhotoUrl: dto.taxiPhotoUrl,
          status: DriverStatus.OFFLINE,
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

    return driver;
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

    const updated = await this.prisma.driver.update({
      where: { id: driver.id },
      data: { status },
    });

    if (status === DriverStatus.OFFLINE || status === DriverStatus.SUSPENDED) {
      await this.redis.removeDriverLocation(driver.id);
      await this.redis.publishRealtime(REALTIME_CHANNEL, {
        room: SOCKET_ROOMS.driversAvailable(),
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
      data: { isVerified: true, verifiedAt: new Date() },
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

    // Mostrar teléfono directo solo si el pasajero tiene un viaje activo con este chofer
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
      driverPhotoUrl: driver.driverPhotoUrl,
      taxiPhotoUrl: driver.taxiPhotoUrl,
      ratingAvg: driver.ratingAvg,
      completedTrips: driver.completedTrips,
      status: driver.status,
      isVerified: driver.isVerified,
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
