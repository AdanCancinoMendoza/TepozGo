import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import {
  CreateFeaturedSpotDto,
  NearbySpotsQueryDto,
  RateSpotDto,
  ReviewFeaturedSpotDto,
  calculateHaversineKm,
  throwRpcHttpError,
} from '@app/common';
import { PrismaService } from '@app/database';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class FeaturedSpotsService {
  constructor(private readonly prisma: PrismaService) {}

  async getNearbySpots(userId: string, query: NearbySpotsQueryDto) {
    const radiusKm = query.radiusKm ?? 4.5;

    const [allApproved, groupedRatings, userRatings] = await Promise.all([
      this.prisma.featuredSpot.findMany({
        where: { status: 'APPROVED' },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.featuredSpotRating.groupBy({
        by: ['spotKey'],
        _avg: { stars: true },
        _count: { _all: true },
      }),
      this.prisma.featuredSpotRating.findMany({
        where: { userId },
        select: { spotKey: true, stars: true },
      }),
    ]);

    const userRatingByKey = new Map<string, number>(
      userRatings.map((r) => [r.spotKey, r.stars]),
    );

    const ratingsByKey: Record<
      string,
      { ratingAvg: number; ratingCount: number; userRating: number | null }
    > = {};

    for (const row of groupedRatings) {
      ratingsByKey[row.spotKey] = {
        ratingAvg: Number((row._avg.stars ?? 0).toFixed(2)),
        ratingCount: row._count._all,
        userRating: userRatingByKey.get(row.spotKey) ?? null,
      };
    }

    const approvedSpots = allApproved
      .filter(
        (spot) => calculateHaversineKm(query.lat, query.lng, spot.lat, spot.lng) <= radiusKm,
      )
      .map((spot) => {
        const keyStats =
          ratingsByKey[spot.id] ?? (spot.externalKey ? ratingsByKey[spot.externalKey] : undefined);
        const userRating =
          userRatingByKey.get(spot.id) ??
          (spot.externalKey ? userRatingByKey.get(spot.externalKey) ?? null : null);

        return {
          id: spot.id,
          externalKey: spot.externalKey,
          name: spot.name,
          municipality: spot.municipality,
          category: spot.category,
          description: spot.description,
          address: spot.address,
          lat: spot.lat,
          lng: spot.lng,
          status: spot.status,
          rejectionReason: spot.rejectionReason,
          ratingAvg: keyStats ? keyStats.ratingAvg : spot.ratingAvg,
          ratingCount: keyStats ? keyStats.ratingCount : spot.ratingCount,
          userRating,
          createdAt: spot.createdAt,
        };
      });

    return {
      approvedSpots,
      ratingsByKey,
    };
  }

  async rateSpot(userId: string, dto: RateSpotDto) {
    const spotKey = dto.spotKey.trim();

    const existing = await this.prisma.featuredSpotRating.findUnique({
      where: {
        spotKey_userId: { spotKey, userId },
      },
      select: { id: true },
    });

    if (existing) {
      throwRpcHttpError(HttpStatus.CONFLICT, 'Ya calificaste este punto destacado.');
    }

    try {
      await this.prisma.featuredSpotRating.create({
        data: {
          spotKey,
          userId,
          stars: dto.stars,
          comment: dto.comment?.trim() || null,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throwRpcHttpError(HttpStatus.CONFLICT, 'Ya calificaste este punto destacado.');
      }
      throw err;
    }

    const stats = await this.prisma.featuredSpotRating.aggregate({
      where: { spotKey },
      _avg: { stars: true },
      _count: { _all: true },
    });

    const ratingAvg = Number((stats._avg.stars ?? 0).toFixed(2));
    const ratingCount = stats._count._all;

    await this.prisma.featuredSpot.updateMany({
      where: UUID_REGEX.test(spotKey)
        ? { OR: [{ id: spotKey }, { externalKey: spotKey }] }
        : { externalKey: spotKey },
      data: { ratingAvg, ratingCount },
    });

    return {
      spotKey,
      ratingAvg,
      ratingCount,
      userRating: dto.stars,
    };
  }

  async createSpot(userId: string, dto: CreateFeaturedSpotDto) {
    const spot = await this.prisma.featuredSpot.create({
      data: {
        name: dto.name.trim(),
        municipality: dto.municipality.trim(),
        category: dto.category?.trim() || 'Destacado',
        description: dto.description?.trim() || null,
        address: dto.address?.trim() || null,
        lat: dto.lat,
        lng: dto.lng,
        status: 'PENDING_REVIEW',
        createdBy: userId,
      },
    });

    return {
      id: spot.id,
      externalKey: spot.externalKey,
      name: spot.name,
      municipality: spot.municipality,
      category: spot.category,
      description: spot.description,
      address: spot.address,
      lat: spot.lat,
      lng: spot.lng,
      status: spot.status,
      rejectionReason: spot.rejectionReason,
      ratingAvg: spot.ratingAvg,
      ratingCount: spot.ratingCount,
      userRating: null,
      createdAt: spot.createdAt,
    };
  }

  async getMySpots(userId: string) {
    const [spots, userRatings] = await Promise.all([
      this.prisma.featuredSpot.findMany({
        where: { createdBy: userId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.featuredSpotRating.findMany({
        where: { userId },
        select: { spotKey: true, stars: true },
      }),
    ]);

    const userRatingByKey = new Map<string, number>(
      userRatings.map((r) => [r.spotKey, r.stars]),
    );

    return spots.map((spot) => ({
      id: spot.id,
      externalKey: spot.externalKey,
      name: spot.name,
      municipality: spot.municipality,
      category: spot.category,
      description: spot.description,
      address: spot.address,
      lat: spot.lat,
      lng: spot.lng,
      status: spot.status,
      rejectionReason: spot.rejectionReason,
      ratingAvg: spot.ratingAvg,
      ratingCount: spot.ratingCount,
      userRating:
        userRatingByKey.get(spot.id) ??
        (spot.externalKey ? userRatingByKey.get(spot.externalKey) ?? null : null),
      createdAt: spot.createdAt,
    }));
  }

  async adminListSpots(adminRole: UserRole, status?: string) {
    if (adminRole !== UserRole.ADMIN) {
      throwRpcHttpError(
        HttpStatus.FORBIDDEN,
        'Solo un administrador puede consultar la cola de moderación',
      );
    }

    return this.prisma.featuredSpot.findMany({
      where: status ? { status } : undefined,
      include: {
        createdByUser: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async adminReviewSpot(
    adminId: string,
    adminRole: UserRole,
    spotId: string,
    dto: ReviewFeaturedSpotDto,
  ) {
    if (adminRole !== UserRole.ADMIN) {
      throwRpcHttpError(
        HttpStatus.FORBIDDEN,
        'Solo un administrador puede aprobar o rechazar puntos destacados',
      );
    }

    const existing = await this.prisma.featuredSpot.findUnique({ where: { id: spotId } });
    if (!existing) {
      throwRpcHttpError(HttpStatus.NOT_FOUND, 'Punto destacado no encontrado');
    }

    return this.prisma.featuredSpot.update({
      where: { id: spotId },
      data: {
        status: dto.status,
        rejectionReason: dto.status === 'REJECTED' ? dto.rejectionReason?.trim() || null : null,
        reviewedBy: adminId,
        reviewedAt: new Date(),
      },
    });
  }
}
