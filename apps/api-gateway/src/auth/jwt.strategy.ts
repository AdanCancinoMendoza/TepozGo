import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthenticatedUser, JwtPayload } from '@app/common';
import { PrismaService } from '@app/database';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_ACCESS_SECRET', 'dev-access-secret'),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    const dbUser = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        role: true,
        isActive: true,
        suspendedUntil: true,
        email: true,
        phone: true,
        driver: { select: { id: true } },
      },
    });

    if (!dbUser) {
      throw new UnauthorizedException('Sesión inválida o usuario inexistente');
    }

    if (!dbUser.isActive || (dbUser.suspendedUntil && dbUser.suspendedUntil > new Date())) {
      throw new ForbiddenException(
        'Tu cuenta se encuentra desactivada o suspendida. Comunícate con soporte TepozGo.',
      );
    }

    return {
      userId: dbUser.id,
      role: dbUser.role,
      driverId: dbUser.driver?.id ?? payload.driverId ?? null,
      email: dbUser.email ?? payload.email ?? null,
      phone: dbUser.phone ?? payload.phone ?? null,
    };
  }
}
