import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { UserRole } from '@prisma/client';
import {
  CreateFeaturedSpotDto,
  EstimateFareQueryDto,
  GEO_PATTERNS,
  LocalityPlacesQueryDto,
  NearbyDriversQueryDto,
  NearbySpotsQueryDto,
  RateSpotDto,
  ReviewFeaturedSpotDto,
  SPOTS_PATTERNS,
} from '@app/common';
import { FeaturedSpotsService } from './featured-spots.service';
import { GeoLocationService } from './geo-location.service';

@Controller()
export class GeoLocationController {
  constructor(
    private readonly service: GeoLocationService,
    private readonly spotsService: FeaturedSpotsService,
  ) {}

  @MessagePattern(GEO_PATTERNS.UPDATE_DRIVER_LOCATION)
  updateDriverLocation(
    @Payload()
    payload: {
      userId?: string;
      driverId?: string | null;
      lat: number;
      lng: number;
      bearing?: number;
      speed?: number;
      rideId?: string | null;
    },
  ) {
    return this.service.updateDriverLocation(payload);
  }

  @MessagePattern(GEO_PATTERNS.NEARBY_DRIVERS)
  getNearbyDrivers(@Payload() query: NearbyDriversQueryDto) {
    return this.service.getNearbyDrivers(query);
  }

  @MessagePattern(GEO_PATTERNS.ESTIMATE_FARE)
  estimateFare(@Payload() query: EstimateFareQueryDto) {
    return this.service.estimateFare(query);
  }

  @MessagePattern(GEO_PATTERNS.LOCALITY_PLACES)
  getLocalityPlaces(@Payload() query: LocalityPlacesQueryDto) {
    return this.service.getLocalityPlaces(query);
  }

  // --- Puntos Destacados de Localidad ---
  @MessagePattern(SPOTS_PATTERNS.NEARBY)
  getNearbySpots(@Payload() data: { userId: string } & NearbySpotsQueryDto) {
    const { userId, ...query } = data;
    return this.spotsService.getNearbySpots(userId, query);
  }

  @MessagePattern(SPOTS_PATTERNS.RATE)
  rateSpot(@Payload() data: { userId: string } & RateSpotDto) {
    const { userId, ...dto } = data;
    return this.spotsService.rateSpot(userId, dto);
  }

  @MessagePattern(SPOTS_PATTERNS.CREATE)
  createSpot(@Payload() data: { userId: string } & CreateFeaturedSpotDto) {
    const { userId, ...dto } = data;
    return this.spotsService.createSpot(userId, dto);
  }

  @MessagePattern(SPOTS_PATTERNS.MINE)
  getMySpots(@Payload() data: { userId: string }) {
    return this.spotsService.getMySpots(data.userId);
  }

  @MessagePattern(SPOTS_PATTERNS.ADMIN_LIST)
  adminListSpots(@Payload() data: { adminRole: UserRole; status?: string }) {
    return this.spotsService.adminListSpots(data.adminRole, data.status);
  }

  @MessagePattern(SPOTS_PATTERNS.ADMIN_REVIEW)
  adminReviewSpot(
    @Payload() data: { adminId: string; adminRole: UserRole; spotId: string } & ReviewFeaturedSpotDto,
  ) {
    const { adminId, adminRole, spotId, ...dto } = data;
    return this.spotsService.adminReviewSpot(adminId, adminRole, spotId, dto);
  }
}
