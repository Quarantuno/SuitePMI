import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthGuard } from '../common/auth';
import { config } from '../config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { TeamController } from './team.controller';
import { TeamService } from './team.service';
import { VerificaEmailService } from './verifica-email.service';

@Module({
  imports: [
    // Limite per IP sulle rotte di accesso (vedi @UseGuards(ThrottlerGuard) in AuthController)
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'auth', ttl: 60_000, limit: config.authRateLimit }],
      errorMessage: 'Troppi tentativi: riprova tra un minuto',
    }),
    JwtModule.register({
      global: true,
      secret: config.jwtSecret,
      signOptions: { expiresIn: '1d' },
    }),
  ],
  controllers: [AuthController, TeamController],
  providers: [AuthService, TeamService, VerificaEmailService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AuthModule {}
