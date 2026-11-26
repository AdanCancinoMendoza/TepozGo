import { Body, Controller, Get, Inject, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AUTH_PATTERNS,
  AuthenticatedUser,
  CurrentUser,
  SERVICE_TOKENS,
  SaveFcmTokenDto,
  UpdateProfileDto,
  UpsertPlacesDto,
  sendRpc,
} from '@app/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(
    @Inject(SERVICE_TOKENS.AUTH_USERS) private readonly authClient: ClientProxy,
  ) {}

  @Get('me')
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return sendRpc(this.authClient, AUTH_PATTERNS.GET_ME, { userId: user.userId });
  }

  @Patch('me')
  updateMe(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateProfileDto) {
    return sendRpc(this.authClient, AUTH_PATTERNS.UPDATE_ME, {
      userId: user.userId,
      ...dto,
    });
  }

  @Get('me/places')
  getPlaces(@CurrentUser() user: AuthenticatedUser) {
    return sendRpc(this.authClient, AUTH_PATTERNS.GET_PLACES, { userId: user.userId });
  }

  @Put('me/places')
  upsertPlaces(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpsertPlacesDto) {
    return sendRpc(this.authClient, AUTH_PATTERNS.UPSERT_PLACES, {
      userId: user.userId,
      places: dto.places,
    });
  }

  @Post('me/fcm-token')
  saveFcmToken(@CurrentUser() user: AuthenticatedUser, @Body() dto: SaveFcmTokenDto) {
    return sendRpc(this.authClient, AUTH_PATTERNS.SAVE_FCM_TOKEN, {
      userId: user.userId,
      fcmToken: dto.fcmToken,
    });
  }
}
