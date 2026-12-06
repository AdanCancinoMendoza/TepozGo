import { Body, Controller, Get, Inject, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AdminListSpotsQueryDto,
  AuthenticatedUser,
  CreateFeaturedSpotDto,
  CurrentUser,
  NearbySpotsQueryDto,
  RateSpotDto,
  ReviewFeaturedSpotDto,
  SERVICE_TOKENS,
  SPOTS_PATTERNS,
  sendRpc,
} from '@app/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@ApiTags('Featured Spots')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class SpotsController {
  constructor(
    @Inject(SERVICE_TOKENS.GEO_LOCATION) private readonly geoClient: ClientProxy,
  ) {}

  @Get('spots/nearby')
  getNearbySpots(@CurrentUser() user: AuthenticatedUser, @Query() query: NearbySpotsQueryDto) {
    return sendRpc(this.geoClient, SPOTS_PATTERNS.NEARBY, {
      userId: user.userId,
      ...query,
    });
  }

  @Post('spots/rate')
  rateSpot(@CurrentUser() user: AuthenticatedUser, @Body() dto: RateSpotDto) {
    return sendRpc(this.geoClient, SPOTS_PATTERNS.RATE, {
      userId: user.userId,
      ...dto,
    });
  }

  @Post('spots')
  createSpot(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateFeaturedSpotDto) {
    return sendRpc(this.geoClient, SPOTS_PATTERNS.CREATE, {
      userId: user.userId,
      ...dto,
    });
  }

  @Get('spots/mine')
  getMySpots(@CurrentUser() user: AuthenticatedUser) {
    return sendRpc(this.geoClient, SPOTS_PATTERNS.MINE, {
      userId: user.userId,
    });
  }

  @Get('admin/spots')
  adminListSpots(@CurrentUser() user: AuthenticatedUser, @Query() query: AdminListSpotsQueryDto) {
    return sendRpc(this.geoClient, SPOTS_PATTERNS.ADMIN_LIST, {
      adminRole: user.role,
      status: query.status,
    });
  }

  @Patch('admin/spots/:id/review')
  adminReviewSpot(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') spotId: string,
    @Body() dto: ReviewFeaturedSpotDto,
  ) {
    return sendRpc(this.geoClient, SPOTS_PATTERNS.ADMIN_REVIEW, {
      adminId: user.userId,
      adminRole: user.role,
      spotId,
      ...dto,
    });
  }
}
