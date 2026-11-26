import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  EstimateFareQueryDto,
  GEO_PATTERNS,
  LocalityPlacesQueryDto,
  NearbyDriversQueryDto,
  SERVICE_TOKENS,
  sendRpc,
} from '@app/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@ApiTags('Geo & Fare Reference')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('geo')
export class GeoController {
  constructor(
    @Inject(SERVICE_TOKENS.GEO_LOCATION) private readonly geoClient: ClientProxy,
  ) {}

  @Get('nearby-drivers')
  getNearbyDrivers(@Query() query: NearbyDriversQueryDto) {
    return sendRpc(this.geoClient, GEO_PATTERNS.NEARBY_DRIVERS, query);
  }

  @Get('estimate-fare')
  estimateFare(@Query() query: EstimateFareQueryDto) {
    return sendRpc(this.geoClient, GEO_PATTERNS.ESTIMATE_FARE, query);
  }

  @Get('locality-places')
  getLocalityPlaces(@Query() query: LocalityPlacesQueryDto) {
    return sendRpc(this.geoClient, GEO_PATTERNS.LOCALITY_PLACES, query);
  }
}
