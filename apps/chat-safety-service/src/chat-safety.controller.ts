import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  CHAT_SAFETY_PATTERNS,
  CreateSafetyReportDto,
  CreateSosDto,
} from '@app/common';
import { ChatSafetyService } from './chat-safety.service';

@Controller()
export class ChatSafetyController {
  constructor(private readonly service: ChatSafetyService) {}

  @MessagePattern(CHAT_SAFETY_PATTERNS.SEND_MESSAGE)
  sendMessage(
    @Payload()
    data: { rideId: string; senderId: string; driverId?: string | null; body: string },
  ) {
    return this.service.sendMessage(data);
  }

  @MessagePattern(CHAT_SAFETY_PATTERNS.GET_MESSAGES)
  getMessages(@Payload() data: { rideId: string; userId: string; driverId?: string | null }) {
    return this.service.getMessages(data.rideId, data.userId, data.driverId);
  }

  @MessagePattern(CHAT_SAFETY_PATTERNS.CREATE_SHARE_LINK)
  createShareLink(@Payload() data: { rideId: string; userId: string }) {
    return this.service.createShareLink(data.rideId, data.userId);
  }

  @MessagePattern(CHAT_SAFETY_PATTERNS.GET_SHARED_RIDE)
  getSharedRide(@Payload() data: { token: string }) {
    return this.service.getSharedRide(data.token);
  }

  @MessagePattern(CHAT_SAFETY_PATTERNS.CREATE_SOS)
  createSos(@Payload() data: { userId: string } & CreateSosDto) {
    const { userId, ...dto } = data;
    return this.service.createSos(userId, dto);
  }

  @MessagePattern(CHAT_SAFETY_PATTERNS.CREATE_REPORT)
  createReport(@Payload() data: { userId: string } & CreateSafetyReportDto) {
    const { userId, ...dto } = data;
    return this.service.createReport(userId, dto);
  }
}
