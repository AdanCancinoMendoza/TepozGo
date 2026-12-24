import {
  Body,
  Controller,
  ForbiddenException,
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
import { Throttle } from '@nestjs/throttler';
import { RideStatus, UserRole } from '@prisma/client';
import {
  AuthenticatedUser,
  CreateRideOfferDto,
  CurrentUser,
  DRIVERS_PATTERNS,
  DriverPaginationQueryDto,
  DriverRestLocationDto,
  DriverTopUpDto,
  GEO_PATTERNS,
  NearbyRidesQueryDto,
  RIDES_PATTERNS,
  RateRideDto,
  RegisterDriverAccountDto,
  SERVICE_TOKENS,
  StartRideDto,
  UpdateDriverDocumentsDto,
  UpdateDriverOnlineStatusDto,
  UpdateDriverPhotosDto,
  UpdateDriverRatesDto,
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
  @Throttle({ default: { limit: 5, ttl: 60000 } })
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

  @Patch('me/rates')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  updateMyRates(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateDriverRatesDto,
  ) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.UPDATE_RATES, {
      userId: user.userId,
      ...dto,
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
  getNearbyRides(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: NearbyRidesQueryDto,
  ) {
    if (user.role !== UserRole.DRIVER && user.role !== UserRole.ADMIN && !user.driverId) {
      throw new ForbiddenException('Solo conductores registrados pueden consultar solicitudes cercanas');
    }
    return sendRpc(this.ridesClient, RIDES_PATTERNS.GET_NEARBY_RIDES, {
      ...query,
      userId: user.userId,
      driverId: user.driverId ?? null,
    });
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

  @Get('ratings')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  getDriverRatings(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: DriverPaginationQueryDto,
  ) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.GET_RATINGS, {
      userId: user.userId,
      limit: query.limit ?? 20,
      offset: query.offset ?? 0,
    });
  }

  @Get('wallet')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  getWallet(@CurrentUser() user: AuthenticatedUser) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.GET_WALLET, {
      userId: user.userId,
    });
  }

  @Get('wallet/ledger')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  getWalletLedger(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: DriverPaginationQueryDto,
  ) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.GET_WALLET_LEDGER, {
      userId: user.userId,
      limit: query.limit ?? 50,
      offset: query.offset ?? 0,
    });
  }

  @Get('earnings')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  getEarnings(@CurrentUser() user: AuthenticatedUser) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.GET_EARNINGS, {
      userId: user.userId,
    });
  }

  @Get('history-insights')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  getHistoryInsights(
    @CurrentUser() user: AuthenticatedUser,
    @Query('period') period?: string,
  ) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.GET_HISTORY_INSIGHTS, {
      userId: user.userId,
      period: period || 'week',
    });
  }

  @Post('wallet/topup')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  requestWalletTopUp(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DriverTopUpDto,
  ) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.REQUEST_TOPUP, {
      userId: user.userId,
      ...dto,
    });
  }

  @Patch('me/documents')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  updateDocuments(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateDriverDocumentsDto,
  ) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.UPDATE_DOCUMENTS, {
      userId: user.userId,
      ...dto,
    });
  }

  @Patch('me/photos')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  updatePhotos(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateDriverPhotosDto,
  ) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.UPDATE_PHOTOS, {
      userId: user.userId,
      ...dto,
    });
  }
}
