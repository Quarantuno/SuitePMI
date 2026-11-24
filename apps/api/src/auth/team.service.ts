import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ruoliOperativi, type InvitoTeam, type InvitoTeamInput, type MembroTeam } from '@suite/shared';
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type { SessionUser } from '../common/auth';
import { DbService } from '../db/db.service';
import { aziende, invitiTeam, membri, utenti } from '../db/schema';
import { hashInvito } from './invito';

const ruoliModificabili = ['membro', ...ruoliOperativi] as const;
const campiInvito = { id: invitiTeam.id, email: invitiTeam.email, ruolo: invitiTeam.ruolo, scadeIl: invitiTeam.scadeIl };
const invitoAttivo = gt(invitiTeam.scadeIl, sql`now()`);

@Injectable()
export class TeamService {
  constructor(private readonly dbs: DbService) {}

  membri(user: SessionUser): Promise<MembroTeam[]> {
    return this.dbs.db.select({ id: utenti.id, nome: utenti.nome, email: utenti.email, ruolo: membri.ruolo })
      .from(membri).innerJoin(utenti, eq(membri.utenteId, utenti.id))
      .where(eq(membri.aziendaId, user.aziendaId))
      .orderBy(asc(utenti.nome), asc(utenti.email));
  }

  inviti(user: SessionUser): Promise<InvitoTeam[]> {
    return this.dbs.withTenant(user.aziendaId, async (tx) => {
      const righe = await tx.select(campiInvito).from(invitiTeam)
        .where(and(eq(invitiTeam.aziendaId, user.aziendaId), invitoAttivo))
        .orderBy(asc(invitiTeam.email));
      return righe.map((invito) => ({ ...invito, scadeIl: invito.scadeIl.toISOString() }));
    });
  }

  creaInvito(user: SessionUser, input: InvitoTeamInput): Promise<InvitoTeam & { codice: string }> {
    return this.dbs.withTenant(user.aziendaId, async (tx) => {
      // Serializza la creazione con l’accettazione e la rimozione dei membri dell’azienda.
      await tx.select({ id: aziende.id }).from(aziende).where(eq(aziende.id, user.aziendaId)).for('update');
      const [presente] = await tx.select({ id: membri.utenteId }).from(membri)
        .innerJoin(utenti, eq(membri.utenteId, utenti.id))
        .where(and(eq(membri.aziendaId, user.aziendaId), eq(utenti.email, input.email)));
      if (presente) throw new ConflictException('Questa persona fa già parte del team');

      const codice = randomBytes(32).toString('hex');
      const dati = { ruolo: input.ruolo, codiceHash: hashInvito(codice), scadeIl: sql`now() + interval '7 days'` };
      const [invito] = await tx.insert(invitiTeam).values({ ...dati, aziendaId: user.aziendaId, email: input.email })
        .onConflictDoUpdate({ target: [invitiTeam.aziendaId, invitiTeam.email], set: dati })
        .returning(campiInvito);
      return { ...invito!, scadeIl: invito!.scadeIl.toISOString(), codice };
    });
  }

  revocaInvito(user: SessionUser, id: string): Promise<void> {
    return this.dbs.withTenant(user.aziendaId, async (tx) => {
      const [invito] = await tx.delete(invitiTeam).where(and(eq(invitiTeam.aziendaId, user.aziendaId), eq(invitiTeam.id, id)))
        .returning({ id: invitiTeam.id });
      if (!invito) throw new NotFoundException('Invito non trovato');
    });
  }

  async assegnaRuolo(user: SessionUser, id: string, ruolo: InvitoTeamInput['ruolo']): Promise<void> {
    const [aggiornato] = await this.dbs.db.update(membri).set({ ruolo }).where(and(
      eq(membri.aziendaId, user.aziendaId), eq(membri.utenteId, id), inArray(membri.ruolo, ruoliModificabili),
    )).returning({ id: membri.utenteId });
    if (!aggiornato) throw new NotFoundException('Membro del team modificabile non trovato');
  }

  rimuoviMembro(user: SessionUser, id: string): Promise<void> {
    return this.dbs.withTenant(user.aziendaId, async (tx) => {
      await tx.select({ id: aziende.id }).from(aziende).where(eq(aziende.id, user.aziendaId)).for('update');
      const [rimosso] = await tx.delete(membri).where(and(
        eq(membri.aziendaId, user.aziendaId), eq(membri.utenteId, id), inArray(membri.ruolo, ruoliModificabili),
      )).returning({ id: membri.utenteId });
      if (!rimosso) throw new NotFoundException('Membro del team modificabile non trovato');
      await tx.delete(invitiTeam).where(and(
        eq(invitiTeam.aziendaId, user.aziendaId),
        eq(invitiTeam.email, tx.select({ email: utenti.email }).from(utenti).where(eq(utenti.id, id))),
      ));
    });
  }
}
