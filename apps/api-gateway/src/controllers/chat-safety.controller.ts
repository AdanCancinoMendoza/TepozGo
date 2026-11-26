import { Body, Controller, Get, Inject, Param, Post, UseGuards } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CHAT_SAFETY_PATTERNS,
  CreateSafetyReportDto,
  CreateSosDto,
  CurrentUser,
  SERVICE_TOKENS,
  SendChatMessageDto,
  sendRpc,
} from '@app/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@ApiTags('Chat & Safety')
@Controller()
export class ChatSafetyController {
  constructor(
    @Inject(SERVICE_TOKENS.CHAT_SAFETY) private readonly chatSafetyClient: ClientProxy,
  ) {}

  @Get('rides/:id/messages')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  getMessages(@CurrentUser() user: AuthenticatedUser, @Param('id') rideId: string) {
    return sendRpc(this.chatSafetyClient, CHAT_SAFETY_PATTERNS.GET_MESSAGES, {
      rideId,
      userId: user.userId,
      driverId: user.driverId,
    });
  }

  @Post('rides/:id/messages')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  sendMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') rideId: string,
    @Body() dto: SendChatMessageDto,
  ) {
    return sendRpc(this.chatSafetyClient, CHAT_SAFETY_PATTERNS.SEND_MESSAGE, {
      rideId,
      senderId: user.userId,
      driverId: user.driverId,
      body: dto.body,
    });
  }

  @Post('rides/:id/share-link')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  createShareLink(@CurrentUser() user: AuthenticatedUser, @Param('id') rideId: string) {
    return sendRpc(this.chatSafetyClient, CHAT_SAFETY_PATTERNS.CREATE_SHARE_LINK, {
      rideId,
      userId: user.userId,
    });
  }

  @Get('safety/share/:token')
  getPublicSharedRide(@Param('token') token: string) {
    return sendRpc(this.chatSafetyClient, CHAT_SAFETY_PATTERNS.GET_SHARED_RIDE, { token });
  }

  @Post('safety/sos')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  triggerSos(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateSosDto) {
    return sendRpc(this.chatSafetyClient, CHAT_SAFETY_PATTERNS.CREATE_SOS, {
      userId: user.userId,
      ...dto,
    });
  }

  @Post('safety/report')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  createReport(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateSafetyReportDto) {
    return sendRpc(this.chatSafetyClient, CHAT_SAFETY_PATTERNS.CREATE_REPORT, {
      userId: user.userId,
      ...dto,
    });
  }
}
