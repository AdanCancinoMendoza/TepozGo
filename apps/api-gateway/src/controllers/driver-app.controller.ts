import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RideStatus } from '@prisma/client';
import {
  AuthenticatedUser,
  CreateRideOfferDto,
  CurrentUser,
  DRIVERS_PATTERNS,
  DriverRestLocationDto,
  GEO_PATTERNS,
  NearbyRidesQueryDto,
  RIDES_PATTERNS,
  RateRideDto,
  RegisterDriverAccountDto,
  SERVICE_TOKENS,
  StartRideDto,
  UpdateDriverOnlineStatusDto,
  sendRpc,
} from '@app/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@ApiTags('Driver App')
@Controller('driver')
export class DriverAppController {
  constructor(
    @Inject(SERVICE_TOKENS.DRIVERS_FLEET) private readonly driversClient: ClientProxy,
    @Inject(SERVICE_TOKENS.GEO_LOCATION) private readonly geoClient: ClientProxy,
    @Inject(SERVICE_TOKENS.RIDES_BIDDING) private readonly ridesClient: ClientProxy,
  ) {}

  @Post('register')
  registerDriverAccount(@Body() dto: RegisterDriverAccountDto) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.REGISTER_DRIVER_ACCOUNT, dto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.GET_MY_DRIVER_PROFILE, {
      userId: user.userId,
    });
  }

  @Patch('status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  updateOnlineStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateDriverOnlineStatusDto,
  ) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.UPDATE_ONLINE_STATUS, {
      userId: user.userId,
      driverId: user.driverId,
      ...dto,
    });
  }

  @Patch('location')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  updateLocation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DriverRestLocationDto,
  ) {
    return sendRpc(this.geoClient, GEO_PATTERNS.UPDATE_DRIVER_LOCATION, {
      userId: user.userId,
      driverId: user.driverId,
      ...dto,
    });
  }

  @Get('rides/nearby')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  getNearbyRides(@Query() query: NearbyRidesQueryDto) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.GET_NEARBY_RIDES, query);
  }

  @Post('rides/:id/offers')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  createOffer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rideId: string,
    @Body() dto: CreateRideOfferDto,
  ) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.CREATE_OFFER, {
      rideId,
      userId: user.userId,
      driverId: user.driverId,
      ...dto,
    });
  }

  @Patch('rides/:id/arrived')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  markArrived(@CurrentUser() user: AuthenticatedUser, @Param('id') rideId: string) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.UPDATE_STATUS, {
      rideId,
      userId: user.userId,
      driverId: user.driverId,
      status: RideStatus.ARRIVED_AT_PICKUP,
    });
  }

  @Patch('rides/:id/start')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  startRide(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rideId: string,
    @Body() dto: StartRideDto,
  ) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.UPDATE_STATUS, {
      rideId,
      userId: user.userId,
      driverId: user.driverId,
      status: RideStatus.IN_TRIP,
      pinCode: dto.pinCode,
    });
  }

  @Patch('rides/:id/complete')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  completeRide(@CurrentUser() user: AuthenticatedUser, @Param('id') rideId: string) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.UPDATE_STATUS, {
      rideId,
      userId: user.userId,
      driverId: user.driverId,
      status: RideStatus.COMPLETED,
    });
  }

  @Post('rides/:id/rate-passenger')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  ratePassenger(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rideId: string,
    @Body() dto: RateRideDto,
  ) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.RATE_PASSENGER, {
      rideId,
      fromUserId: user.userId,
      ...dto,
    });
  }
}
