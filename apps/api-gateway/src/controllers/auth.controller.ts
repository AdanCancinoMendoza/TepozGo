import { Body, Controller, Get, Inject, Post, UseGuards } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AUTH_PATTERNS,
  AuthenticatedUser,
  CurrentUser,
  GoogleLoginDto,
  LoginUserDto,
  LogoutDto,
  RefreshTokenDto,
  RegisterUserDto,
  SERVICE_TOKENS,
  SendOtpDto,
  VerifyOtpDto,
  sendRpc,
} from '@app/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(SERVICE_TOKENS.AUTH_USERS) private readonly authClient: ClientProxy,
  ) {}

  @Post('google')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  googleLogin(@Body() dto: GoogleLoginDto) {
    return sendRpc(this.authClient, AUTH_PATTERNS.GOOGLE_LOGIN, dto);
  }

  @Post('phone/send-otp')
  @Throttle({ default: { limit: 4, ttl: 60000 } })
  sendOtp(@Body() dto: SendOtpDto) {
    return sendRpc(this.authClient, AUTH_PATTERNS.SEND_OTP, dto);
  }

  @Post('phone/verify-otp')
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  verifyOtp(@Body() dto: VerifyOtpDto) {
    return sendRpc(this.authClient, AUTH_PATTERNS.VERIFY_OTP, dto);
  }

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  register(@Body() dto: RegisterUserDto) {
    return sendRpc(this.authClient, AUTH_PATTERNS.REGISTER, dto);
  }

  @Post('login')
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  login(@Body() dto: LoginUserDto) {
    return sendRpc(this.authClient, AUTH_PATTERNS.LOGIN, dto);
  }

  @Post('refresh')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  refresh(@Body() dto: RefreshTokenDto) {
    return sendRpc(this.authClient, AUTH_PATTERNS.REFRESH, dto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return sendRpc(this.authClient, AUTH_PATTERNS.GET_ME, { userId: user.userId });
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  logout(@CurrentUser() user: AuthenticatedUser, @Body() dto: LogoutDto) {
    return sendRpc(this.authClient, AUTH_PATTERNS.LOGOUT, {
      userId: user.userId,
      refreshToken: dto.refreshToken,
    });
  }
}
