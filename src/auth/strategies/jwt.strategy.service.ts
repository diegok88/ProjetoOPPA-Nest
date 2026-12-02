import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';
import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthSessionService } from '../guards/auth-session.service';
import { ConfigService } from '@nestjs/config';
import { AuthUser, JwtPayload } from '../entities/auth-user.interface';

@Injectable()
export class JwtStrategyService extends PassportStrategy(Strategy) {
  private logger = new Logger(JwtStrategyService.name);

  constructor(
    private readonly session: AuthSessionService,
    config: ConfigService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(), // MOBILE: Authorization: Bearer <token>
        (req: Request) => req?.cookies?.jwt ?? null, // WEB: cookie jwt
      ]),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    const user = await this.session.validate(payload);
    if (!user) {
      throw new UnauthorizedException(
        'Sessão inválida. Faça o login novamente.',
      );
    }
    return user;
  }
}
