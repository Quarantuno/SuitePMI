import { Body, Controller, Get, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import { accettaInvitoSchema, loginSchema, registerSchema, type AccettaInvitoInput, type LoginInput, type RegisterInput } from '@suite/shared';
import { z } from 'zod';
import { CurrentUser, Public, type SessionUser } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { AuthService } from './auth.service';

@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  register(@Body(new ZodPipe(registerSchema)) body: RegisterInput) {
    return this.auth.register(body);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body(new ZodPipe(loginSchema)) body: LoginInput) {
    return this.auth.login(body);
  }

  @Public()
  @Post('invito')
  @Header('Cache-Control', 'private, no-store')
  accettaInvito(@Body(new ZodPipe(accettaInvitoSchema)) body: AccettaInvitoInput) {
    return this.auth.accettaInvito(body);
  }

  @Post('azienda')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  cambiaAzienda(
    @CurrentUser() user: SessionUser,
    @Body(new ZodPipe(z.object({ aziendaId: z.uuid() }).strict())) body: { aziendaId: string },
  ) {
    return this.auth.cambiaAzienda(user, body.aziendaId);
  }

  @SkipThrottle({ auth: true })
  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  me(@CurrentUser() user: SessionUser) {
    return this.auth.me(user);
  }
}
