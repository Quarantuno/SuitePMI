import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import type { AccettaInvitoInput, AuthResponse, LoginInput, RegisterInput, RuoloAzienda } from '@suite/shared';
import { and, asc, eq, gt, lt, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { JwtPayload, SessionUser } from '../common/auth';
import { pgErrorCode, UNIQUE_VIOLATION } from '../common/pg-errors';
import { DbService } from '../db/db.service';
import { aziende, invitiTeam, membri, sessioni, utenti } from '../db/schema';
import { registraAttivitaTeam } from './attivita-team';
import { hashInvito } from './invito';
import { VerificaEmailService } from './verifica-email.service';

@Injectable()
export class AuthService {
  /** Hash di una password casuale: serve solo a uniformare i tempi del login. */
  private readonly dummyHash = hash(randomUUID());

  constructor(
    private readonly dbs: DbService,
    private readonly jwt: JwtService,
    private readonly verificaEmail: VerificaEmailService,
  ) {}

  /** Crea utente e azienda insieme: chi si registra diventa titolare. */
  async register(input: RegisterInput): Promise<AuthResponse> {
    const passwordHash = await hash(input.password);
    try {
      const { utente, azienda, accessoId } = await this.dbs.db.transaction(async (tx) => {
        await this.verificaEmail.consuma(tx, input.email, input.codiceEmail);
        const [utente] = await tx
          .insert(utenti)
          .values({ email: input.email, passwordHash, nome: input.nome, emailVerificataIl: new Date() })
          .returning();
        const [azienda] = await tx
          .insert(aziende)
          .values({ ragioneSociale: input.ragioneSociale, partitaIva: input.partitaIva })
          .returning();
        const [membro] = await tx.insert(membri).values({ aziendaId: azienda!.id, utenteId: utente!.id, ruolo: 'titolare' })
          .returning({ accessoId: membri.accessoId });
        return { utente: utente!, azienda: azienda!, accessoId: membro!.accessoId };
      });
      return this.session(utente, azienda, 'titolare', accessoId);
    } catch (err) {
      if (pgErrorCode(err) === UNIQUE_VIOLATION) {
        throw new ConflictException('Email già registrata');
      }
      throw err;
    }
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const [utente] = await this.dbs.db.select().from(utenti).where(eq(utenti.email, input.email));
    // Verifichiamo sempre un hash per non rivelare, dai tempi di risposta, se l'email esiste.
    const ok = utente
      ? await verify(utente.passwordHash, input.password)
      : await verify(await this.dummyHash, input.password).then(() => false);
    if (!utente || !ok) throw new UnauthorizedException('Email o password errate');
    if (!utente.emailVerificataIl) {
      await this.dbs.db.transaction(async (tx) => {
        await this.verificaEmail.consuma(tx, input.email, input.codiceEmail);
        await tx.update(utenti).set({ emailVerificataIl: new Date() }).where(eq(utenti.id, utente.id));
      });
    }

    const [membro] = await this.dbs.db
      .select({ azienda: aziende, ruolo: membri.ruolo, accessoId: membri.accessoId })
      .from(membri)
      .innerJoin(aziende, eq(aziende.id, membri.aziendaId))
      .where(eq(membri.utenteId, utente.id))
      .orderBy(asc(membri.createdAt))
      .limit(1);
    if (!membro) throw new UnauthorizedException("L'utente non appartiene a nessuna azienda");

    return this.session(utente, membro.azienda, membro.ruolo, membro.accessoId);
  }

  async me(user: SessionUser): Promise<Omit<AuthResponse, 'token'>> {
    const [row] = await this.dbs.db
      .select({ utente: utenti, azienda: aziende, ruolo: membri.ruolo })
      .from(membri)
      .innerJoin(utenti, eq(utenti.id, membri.utenteId))
      .innerJoin(aziende, eq(aziende.id, membri.aziendaId))
      .where(and(eq(membri.utenteId, user.utenteId), eq(membri.aziendaId, user.aziendaId)));
    if (!row) throw new NotFoundException();
    return this.datiSessione(row.utente, row.azienda, row.ruolo);
  }

  async cambiaAzienda(user: SessionUser, aziendaId: string): Promise<AuthResponse> {
    const [row] = await this.dbs.db.select({ utente: utenti, azienda: aziende, ruolo: membri.ruolo, accessoId: membri.accessoId }).from(membri)
      .innerJoin(utenti, eq(utenti.id, membri.utenteId))
      .innerJoin(aziende, eq(aziende.id, membri.aziendaId))
      .where(and(eq(membri.utenteId, user.utenteId), eq(membri.aziendaId, aziendaId)));
    if (!row) throw new NotFoundException('Azienda non trovata');
    return this.session(row.utente, row.azienda, row.ruolo, row.accessoId, user.sessionId);
  }

  async accettaInvito(input: AccettaInvitoInput): Promise<AuthResponse> {
    const codiceHash = hashInvito(input.codice);
    try {
      const dati = await this.dbs.db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('app.invito_hash', ${codiceHash}, true)`);
        const invitoValido = and(eq(invitiTeam.codiceHash, codiceHash), eq(invitiTeam.email, input.email),
          gt(invitiTeam.scadeIl, sql`clock_timestamp()`));
        const [invito] = await tx.select({ aziendaId: invitiTeam.aziendaId }).from(invitiTeam).where(invitoValido);
        if (!invito) throw new NotFoundException('Invito non valido, scaduto o già utilizzato');

        let [utente] = await tx.select().from(utenti).where(eq(utenti.email, input.email));
        if (utente && !(await verify(utente.passwordHash, input.password))) {
          throw new BadRequestException('Usa la password dell’account già associato a questa email');
        }
        if (!utente && (!input.nome || input.password.length < 10)) {
          throw new BadRequestException('Per creare un account inserisci nome e una password di almeno 10 caratteri');
        }
        const nuovaPasswordHash = utente ? undefined : await hash(input.password);

        const [azienda] = await tx.select().from(aziende).where(eq(aziende.id, invito.aziendaId)).for('update');
        if (!azienda) throw new NotFoundException('Invito non valido, scaduto o già utilizzato');
        const [riscattato] = await tx.delete(invitiTeam).where(invitoValido).returning({ ruolo: invitiTeam.ruolo });
        if (!riscattato) throw new NotFoundException('Invito non valido, scaduto o già utilizzato');

        if (!utente?.emailVerificataIl) {
          await this.verificaEmail.consuma(tx, input.email, input.codiceEmail);
          if (utente) {
            await tx.update(utenti).set({ emailVerificataIl: new Date() }).where(eq(utenti.id, utente.id));
          } else {
            [utente] = await tx.insert(utenti).values({
              email: input.email, nome: input.nome!, passwordHash: nuovaPasswordHash!, emailVerificataIl: new Date(),
            }).returning();
          }
        }
        const utenteId = utente!.id;
        await tx.insert(membri).values({ aziendaId: azienda.id, utenteId, ruolo: riscattato.ruolo }).onConflictDoNothing();
        const [membro] = await tx.select({ ruolo: membri.ruolo, accessoId: membri.accessoId }).from(membri)
          .where(and(eq(membri.aziendaId, azienda.id), eq(membri.utenteId, utenteId)));
        await tx.execute(sql`select set_config('app.azienda_id', ${azienda.id}, true)`);
        await registraAttivitaTeam(tx, utenteId, {
          aziendaId: azienda.id, tipo: 'invito_accettato', destinatarioEmail: input.email, ruoloNuovo: membro!.ruolo,
        });
        return { utente: utente!, azienda, ruolo: membro!.ruolo, accessoId: membro!.accessoId };
      });
      return this.session(dati.utente, dati.azienda, dati.ruolo, dati.accessoId);
    } catch (err) {
      if (pgErrorCode(err) === UNIQUE_VIOLATION) throw new ConflictException('Email già registrata. Accetta l’invito con il tuo account.');
      throw err;
    }
  }

  async logout(user: SessionUser): Promise<void> {
    if (user.sessionId) {
      await this.dbs.db.delete(sessioni).where(and(eq(sessioni.id, user.sessionId), eq(sessioni.utenteId, user.utenteId)));
    }
  }

  private async session(
    utente: typeof utenti.$inferSelect,
    azienda: typeof aziende.$inferSelect,
    ruolo: RuoloAzienda,
    accessoId: string,
    sessionId?: string,
  ): Promise<AuthResponse> {
    if (!sessionId) {
      await this.dbs.db.delete(sessioni).where(lt(sessioni.scadeIl, sql`now()`));
      const [nuova] = await this.dbs.db.insert(sessioni).values({
        utenteId: utente.id, scadeIl: sql`now() + interval '24 hours'`,
      }).returning({ id: sessioni.id });
      sessionId = nuova!.id;
    }
    const payload: JwtPayload = { sub: utente.id, aid: azienda.id, sid: sessionId, mid: accessoId };
    return { token: await this.jwt.signAsync(payload), ...(await this.datiSessione(utente, azienda, ruolo)) };
  }

  private async datiSessione(
    utente: typeof utenti.$inferSelect, azienda: typeof aziende.$inferSelect, ruolo: RuoloAzienda,
  ): Promise<Omit<AuthResponse, 'token'>> {
    const aziendeDisponibili = await this.dbs.db.select({ id: aziende.id, ragioneSociale: aziende.ragioneSociale })
      .from(membri).innerJoin(aziende, eq(aziende.id, membri.aziendaId))
      .where(eq(membri.utenteId, utente.id)).orderBy(asc(aziende.ragioneSociale), asc(aziende.id));
    return {
      utente: { id: utente.id, email: utente.email, nome: utente.nome },
      azienda: { id: azienda.id, ragioneSociale: azienda.ragioneSociale, partitaIva: azienda.partitaIva },
      ruolo,
      aziendeDisponibili,
    };
  }
}
