import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { DriverStatus, UserRole } from '@prisma/client';
import { DRIVERS_PATTERNS, DriverUploadUrlDto, RegisterDriverDto } from '@app/common';
import { DriversFleetService } from './drivers-fleet.service';

@Controller()
export class DriversFleetController {
  constructor(private readonly service: DriversFleetService) {}

  @MessagePattern(DRIVERS_PATTERNS.REGISTER_DRIVER)
  register(@Payload() data: { userId: string } & RegisterDriverDto) {
    const { userId, ...dto } = data;
    return this.service.registerDriver(userId, dto);
  }

  @MessagePattern(DRIVERS_PATTERNS.GET_MY_DRIVER_PROFILE)
  getMyProfile(@Payload() data: { userId: string }) {
    return this.service.getMyDriverProfile(data.userId);
  }

  @MessagePattern(DRIVERS_PATTERNS.UPDATE_STATUS)
  updateStatus(@Payload() data: { userId: string; status: DriverStatus }) {
    return this.service.updateStatus(data.userId, data.status);
  }

  @MessagePattern(DRIVERS_PATTERNS.VERIFY_DRIVER)
  verifyDriver(@Payload() data: { driverId: string; adminRole: UserRole }) {
    return this.service.verifyDriver(data.driverId, data.adminRole);
  }

  @MessagePattern(DRIVERS_PATTERNS.GET_PUBLIC_PROFILE)
  getPublicProfile(@Payload() data: { driverId: string; requesterUserId: string }) {
    return this.service.getPublicProfile(data.driverId, data.requesterUserId);
  }

  @MessagePattern(DRIVERS_PATTERNS.GET_UPLOAD_URL)
  getUploadUrl(@Payload() data: { userId: string } & DriverUploadUrlDto) {
    const { userId, ...dto } = data;
    return this.service.getUploadUrl(userId, dto);
  }
}
