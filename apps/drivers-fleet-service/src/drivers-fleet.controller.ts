import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { DriverStatus, UserRole } from '@prisma/client';
import {
  DRIVERS_PATTERNS,
  DriverPaginationQueryDto,
  DriverTopUpDto,
  DriverUploadUrlDto,
  RegisterDriverAccountDto,
  RegisterDriverDto,
  UpdateDriverDocumentsDto,
  UpdateDriverOnlineStatusDto,
  UpdateDriverPhotosDto,
  UpdateDriverRatesDto,
} from '@app/common';
import { DriversFleetService } from './drivers-fleet.service';

@Controller()
export class DriversFleetController {
  constructor(private readonly service: DriversFleetService) {}

  @MessagePattern(DRIVERS_PATTERNS.REGISTER_DRIVER)
  register(@Payload() data: { userId: string } & RegisterDriverDto) {
    const { userId, ...dto } = data;
    return this.service.registerDriver(userId, dto);
  }

  @MessagePattern(DRIVERS_PATTERNS.REGISTER_DRIVER_ACCOUNT)
  registerAccount(@Payload() dto: RegisterDriverAccountDto) {
    return this.service.registerDriverAccount(dto);
  }

  @MessagePattern(DRIVERS_PATTERNS.GET_MY_DRIVER_PROFILE)
  getMyProfile(@Payload() data: { userId: string }) {
    return this.service.getMyDriverProfile(data.userId);
  }

  @MessagePattern(DRIVERS_PATTERNS.UPDATE_STATUS)
  updateStatus(@Payload() data: { userId: string; status: DriverStatus }) {
    return this.service.updateStatus(data.userId, data.status);
  }

  @MessagePattern(DRIVERS_PATTERNS.UPDATE_ONLINE_STATUS)
  updateOnlineStatus(
    @Payload() data: { userId: string; driverId?: string | null } & UpdateDriverOnlineStatusDto,
  ) {
    const { userId, ...dto } = data;
    return this.service.updateOnlineStatus(userId, dto);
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

  @MessagePattern(DRIVERS_PATTERNS.GET_WALLET)
  getWallet(@Payload() data: { userId: string }) {
    return this.service.getWalletSummary(data.userId);
  }

  @MessagePattern(DRIVERS_PATTERNS.GET_WALLET_LEDGER)
  getWalletLedger(@Payload() data: { userId: string } & DriverPaginationQueryDto) {
    return this.service.getWalletLedger(data.userId, data.limit ?? 50, data.offset ?? 0);
  }

  @MessagePattern(DRIVERS_PATTERNS.GET_EARNINGS)
  getEarnings(@Payload() data: { userId: string }) {
    return this.service.getEarningsSummary(data.userId);
  }

  @MessagePattern(DRIVERS_PATTERNS.REQUEST_TOPUP)
  requestTopUp(@Payload() data: { userId: string } & DriverTopUpDto) {
    const { userId, ...dto } = data;
    return this.service.requestWalletTopUp(userId, dto);
  }

  @MessagePattern(DRIVERS_PATTERNS.GET_RATINGS)
  getRatings(@Payload() data: { userId: string } & DriverPaginationQueryDto) {
    return this.service.getDriverRatings(data.userId, data.limit ?? 20, data.offset ?? 0);
  }

  @MessagePattern(DRIVERS_PATTERNS.UPDATE_DOCUMENTS)
  updateDocuments(@Payload() data: { userId: string } & UpdateDriverDocumentsDto) {
    const { userId, ...dto } = data;
    return this.service.updateDriverDocuments(userId, dto);
  }

  @MessagePattern(DRIVERS_PATTERNS.UPDATE_PHOTOS)
  updatePhotos(@Payload() data: { userId: string } & UpdateDriverPhotosDto) {
    const { userId, ...dto } = data;
    return this.service.updateDriverPhotos(userId, dto);
  }

  @MessagePattern(DRIVERS_PATTERNS.UPDATE_RATES)
  updateRates(@Payload() data: { userId: string } & UpdateDriverRatesDto) {
    const { userId, ...dto } = data;
    return this.service.updateDriverRates(userId, dto);
  }

  @MessagePattern(DRIVERS_PATTERNS.GET_HISTORY_INSIGHTS)
  getHistoryInsights(@Payload() data: { userId: string; period?: string }) {
    return this.service.getHistoryInsights(data.userId, data.period || 'week');
  }
}
