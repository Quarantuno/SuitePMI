import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { puoAccedere, type Permesso, type RuoloAzienda } from '@suite/shared';
import { and, eq, gt, sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { membri, sessioni } from '../db/schema';

export interface SessionUser {
  utenteId: string;
  aziendaId: string;
  ruolo: RuoloAzienda;
  sessionId?: string;
}

export interface JwtPayload {
  sub: string;
  aid: string;
  sid: string;
  mid: string;
}

const IS_PUBLIC = 'isPublic';
const PERMESSO = 'permesso';
export const Accesso = (permesso: Permesso) => SetMetadata(PERMESSO, permesso);
/** Rende una rotta accessibile senza token. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Guard globale: ogni rotta richiede un JWT valido, salvo quelle marcate @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly dbs: DbService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request & { user?: SessionUser }>();
    const [type, token] = req.headers.authorization?.split(' ') ?? [];
    if (type !== 'Bearer' || !token) throw new UnauthorizedException('Accesso richiesto');

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException('Sessione scaduta o non valida');
    }

    if (!payload.sid || !payload.mid) throw new UnauthorizedException('Accedi di nuovo per aggiornare la sessione');
    const [membro] = await this.dbs.db.select({ ruolo: membri.ruolo }).from(membri)
      .innerJoin(sessioni, eq(sessioni.utenteId, membri.utenteId))
      .where(and(eq(membri.utenteId, payload.sub), eq(membri.aziendaId, payload.aid),
        eq(membri.accessoId, payload.mid), eq(sessioni.id, payload.sid), gt(sessioni.scadeIl, sql`now()`)));
    if (!membro) throw new UnauthorizedException('Sessione scaduta o accesso revocato');

    const permesso = this.reflector.getAllAndOverride<Permesso>(PERMESSO, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (permesso && !puoAccedere(membro.ruolo, permesso)) {
      throw new ForbiddenException('Il tuo ruolo non ha accesso a questa sezione');
    }
    req.user = { utenteId: payload.sub, aziendaId: payload.aid, ruolo: membro.ruolo, sessionId: payload.sid };
    return true;
  }
}

/** Utente e azienda della richiesta corrente. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): SessionUser => {
  const req = ctx.switchToHttp().getRequest<{ user: SessionUser }>();
  return req.user;
});
