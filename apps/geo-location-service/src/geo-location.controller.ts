import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  EstimateFareQueryDto,
  GEO_PATTERNS,
  LocalityPlacesQueryDto,
  NearbyDriversQueryDto,
} from '@app/common';
import { GeoLocationService } from './geo-location.service';

@Controller()
export class GeoLocationController {
  constructor(private readonly service: GeoLocationService) {}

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
}
