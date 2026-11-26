import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  AUTH_PATTERNS,
  GoogleLoginDto,
  LoginUserDto,
  RegisterUserDto,
  SavedPlaceItemDto,
  SendOtpDto,
  UpdateProfileDto,
  VerifyOtpDto,
} from '@app/common';
import { AuthUsersService } from './auth-users.service';

@Controller()
export class AuthUsersController {
  constructor(private readonly service: AuthUsersService) {}

  @MessagePattern(AUTH_PATTERNS.GOOGLE_LOGIN)
  googleLogin(@Payload() dto: GoogleLoginDto) {
    return this.service.googleLogin(dto);
  }

  @MessagePattern(AUTH_PATTERNS.SEND_OTP)
  sendOtp(@Payload() dto: SendOtpDto) {
    return this.service.sendOtp(dto);
  }

  @MessagePattern(AUTH_PATTERNS.VERIFY_OTP)
  verifyOtp(@Payload() dto: VerifyOtpDto) {
    return this.service.verifyOtp(dto);
  }

  @MessagePattern(AUTH_PATTERNS.REGISTER)
  register(@Payload() dto: RegisterUserDto) {
    return this.service.register(dto);
  }

  @MessagePattern(AUTH_PATTERNS.LOGIN)
  login(@Payload() dto: LoginUserDto) {
    return this.service.login(dto);
  }

  @MessagePattern(AUTH_PATTERNS.REFRESH)
  refresh(@Payload() data: { refreshToken: string }) {
    return this.service.refresh(data.refreshToken);
  }

  @MessagePattern(AUTH_PATTERNS.LOGOUT)
  logout(@Payload() data: { userId: string; refreshToken: string }) {
    return this.service.logout(data.userId, data.refreshToken);
  }

  @MessagePattern(AUTH_PATTERNS.GET_ME)
  getMe(@Payload() data: { userId: string }) {
    return this.service.getMe(data.userId);
  }

  @MessagePattern(AUTH_PATTERNS.UPDATE_ME)
  updateMe(@Payload() data: { userId: string } & UpdateProfileDto) {
    const { userId, ...dto } = data;
    return this.service.updateMe(userId, dto);
  }

  @MessagePattern(AUTH_PATTERNS.GET_PLACES)
  getPlaces(@Payload() data: { userId: string }) {
    return this.service.getPlaces(data.userId);
  }

  @MessagePattern(AUTH_PATTERNS.UPSERT_PLACES)
  upsertPlaces(@Payload() data: { userId: string; places: SavedPlaceItemDto[] }) {
    return this.service.upsertPlaces(data.userId, data.places);
  }

  @MessagePattern(AUTH_PATTERNS.SAVE_FCM_TOKEN)
  saveFcmToken(@Payload() data: { userId: string; fcmToken: string }) {
    return this.service.saveFcmToken(data.userId, data.fcmToken);
  }

  @MessagePattern(AUTH_PATTERNS.RECORD_STRIKE)
  recordStrike(@Payload() data: { userId: string }) {
    return this.service.recordCancellationStrike(data.userId);
  }
}
