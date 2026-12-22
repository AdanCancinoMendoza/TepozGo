import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { calculateHaversineKm } from '@app/common';
import { PrismaService } from '@app/database';

@ApiTags('Zones & Stands')
@Controller('zones')
export class ZonesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('map-config')
  async getMapConfig(
    @Query('lat') latParam?: string,
    @Query('lng') lngParam?: string,
  ) {
    const [zonesRaw, standsRaw] = await Promise.all([
      this.prisma.serviceZone.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.taxiStand.findMany({
        where: { isActive: true },
        include: {
          zone: { select: { id: true, name: true, municipality: true } },
        },
        orderBy: { name: 'asc' },
      }),
    ]);

    const zones = zonesRaw.map((z) => ({
      id: z.id,
      name: z.name,
      municipality: z.municipality,
      centerLat: z.centerLat,
      centerLng: z.centerLng,
      radiusKm: z.radiusKm,
      pickupSurchargeEnabled: z.pickupSurchargeEnabled,
      freePickupKm: z.freePickupKm,
      pickupSurchargePerKmMxn: Number(z.pickupSurchargePerKmMxn),
      isActive: z.isActive,
    }));

    const stands = standsRaw.map((s) => ({
      id: s.id,
      zoneId: s.zoneId,
      zoneName: s.zone?.name ?? null,
      municipality: s.zone?.municipality ?? null,
      name: s.name,
      description: s.description ?? '',
      lat: s.lat,
      lng: s.lng,
      isActive: s.isActive,
    }));

    const lat = latParam !== undefined ? Number(latParam) : NaN;
    const lng = lngParam !== undefined ? Number(lngParam) : NaN;

    let matchedZone: (typeof zones)[number] | null = null;
    if (Number.isFinite(lat) && Number.isFinite(lng) && zones.length > 0) {
      let bestDist = Infinity;
      for (const zone of zones) {
        const dist = calculateHaversineKm(lat, lng, zone.centerLat, zone.centerLng);
        if (dist <= zone.radiusKm && dist < bestDist) {
          bestDist = dist;
          matchedZone = zone;
        }
      }
    }

    return {
      syncedAt: new Date().toISOString(),
      zones,
      stands,
      matchedZone,
    };
  }
}
