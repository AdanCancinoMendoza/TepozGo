import { Body, Controller, Get, Inject, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  DRIVERS_PATTERNS,
  DriverUploadUrlDto,
  RegisterDriverDto,
  SERVICE_TOKENS,
  UpdateDriverStatusDto,
  sendRpc,
} from '@app/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@ApiTags('Drivers & Fleet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('drivers')
export class DriversController {
  constructor(
    @Inject(SERVICE_TOKENS.DRIVERS_FLEET) private readonly driversClient: ClientProxy,
  ) {}

  @Post('register')
  registerDriver(@CurrentUser() user: AuthenticatedUser, @Body() dto: RegisterDriverDto) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.REGISTER_DRIVER, {
      userId: user.userId,
      ...dto,
    });
  }

  @Get('me')
  getMyDriverProfile(@CurrentUser() user: AuthenticatedUser) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.GET_MY_DRIVER_PROFILE, {
      userId: user.userId,
    });
  }

  @Patch('me/status')
  updateMyStatus(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateDriverStatusDto) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.UPDATE_STATUS, {
      userId: user.userId,
      status: dto.status,
    });
  }

  @Post('me/upload-url')
  getUploadUrl(@CurrentUser() user: AuthenticatedUser, @Body() dto: DriverUploadUrlDto) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.GET_UPLOAD_URL, {
      userId: user.userId,
      ...dto,
    });
  }

  @Get(':driverId')
  getPublicProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('driverId') driverId: string,
  ) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.GET_PUBLIC_PROFILE, {
      driverId,
      requesterUserId: user.userId,
    });
  }

  @Patch(':driverId/verify')
  verifyDriver(@CurrentUser() user: AuthenticatedUser, @Param('driverId') driverId: string) {
    return sendRpc(this.driversClient, DRIVERS_PATTERNS.VERIFY_DRIVER, {
      driverId,
      adminRole: user.role,
    });
  }
}
