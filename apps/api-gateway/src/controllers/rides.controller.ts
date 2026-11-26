import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CancelRideDto,
  CreateRideDto,
  CreateRideOfferDto,
  CurrentUser,
  RIDES_PATTERNS,
  RateRideDto,
  SERVICE_TOKENS,
  UpdateRideDestinationDto,
  UpdateRideStatusDto,
  sendRpc,
} from '@app/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@ApiTags('Rides & Bidding')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('rides')
export class RidesController {
  constructor(
    @Inject(SERVICE_TOKENS.RIDES_BIDDING) private readonly ridesClient: ClientProxy,
  ) {}

  @Post()
  createRide(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateRideDto) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.CREATE_RIDE, {
      passengerId: user.userId,
      ...dto,
    });
  }

  @Get('active')
  getActiveRide(@CurrentUser() user: AuthenticatedUser) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.GET_ACTIVE, {
      userId: user.userId,
      driverId: user.driverId,
    });
  }

  @Get('history')
  getHistory(@CurrentUser() user: AuthenticatedUser) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.GET_HISTORY, {
      userId: user.userId,
      driverId: user.driverId,
    });
  }

  @Get(':id')
  getRideById(@CurrentUser() user: AuthenticatedUser, @Param('id') rideId: string) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.GET_RIDE_BY_ID, {
      rideId,
      userId: user.userId,
      driverId: user.driverId,
    });
  }

  @Post(':id/offers')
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

  @Post(':id/offers/:offerId/accept')
  acceptOffer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rideId: string,
    @Param('offerId') offerId: string,
  ) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.ACCEPT_OFFER, {
      rideId,
      offerId,
      passengerId: user.userId,
    });
  }

  @Post(':id/offers/:offerId/reject')
  rejectOffer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rideId: string,
    @Param('offerId') offerId: string,
  ) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.REJECT_OFFER, {
      rideId,
      offerId,
      passengerId: user.userId,
    });
  }

  @Patch(':id/destination')
  updateDestination(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rideId: string,
    @Body() dto: UpdateRideDestinationDto,
  ) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.UPDATE_DESTINATION, {
      rideId,
      passengerId: user.userId,
      ...dto,
    });
  }

  @Patch(':id/status')
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rideId: string,
    @Body() dto: UpdateRideStatusDto,
  ) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.UPDATE_STATUS, {
      rideId,
      userId: user.userId,
      driverId: user.driverId,
      ...dto,
    });
  }

  @Post(':id/cancel')
  cancelRide(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rideId: string,
    @Body() dto: CancelRideDto,
  ) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.CANCEL_RIDE, {
      rideId,
      userId: user.userId,
      driverId: user.driverId,
      cancelReason: dto.cancelReason,
    });
  }

  @Post(':id/rate')
  rateRide(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rideId: string,
    @Body() dto: RateRideDto,
  ) {
    return sendRpc(this.ridesClient, RIDES_PATTERNS.RATE_RIDE, {
      rideId,
      fromUserId: user.userId,
      ...dto,
    });
  }
}
