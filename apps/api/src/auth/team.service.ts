import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ruoliOperativi, type InvitoTeam, type InvitoTeamInput, type MembroTeam, type PaginaAttivitaTeam } from '@suite/shared';
import { and, asc, desc, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type { SessionUser } from '../common/auth';
import { DbService, type Tx } from '../db/db.service';
import { attivitaTeam, aziende, invitiTeam, membri, utenti } from '../db/schema';
import { registraAttivitaTeam } from './attivita-team';
import { hashInvito } from './invito';

const ruoliModificabili = ['membro', ...ruoliOperativi] as const;
const campiInvito = { id: invitiTeam.id, email: invitiTeam.email, ruolo: invitiTeam.ruolo, scadeIl: invitiTeam.scadeIl };
const invitoAttivo = gt(invitiTeam.scadeIl, sql`now()`);
const eventiPerPagina = 30;

async function bloccaTeam(tx: Tx, azienda: string) {
  // Ogni scrittura usa lo stesso ordine dei lock anche durante il riscatto di un invito.
  await tx.select({ id: aziende.id }).from(aziende).where(eq(aziende.id, azienda)).for('update');
}

async function membroModificabile(tx: Tx, azienda: string, id: string) {
  const [membro] = await tx.select({ email: utenti.email, ruolo: membri.ruolo }).from(membri)
    .innerJoin(utenti, eq(utenti.id, membri.utenteId))
    .where(and(eq(membri.aziendaId, azienda), eq(membri.utenteId, id), inArray(membri.ruolo, ruoliModificabili)));
  if (!membro) throw new NotFoundException('Membro del team modificabile non trovato');
  return membro;
}

@Injectable()
export class TeamService {
  constructor(private readonly dbs: DbService) {}

  membri(user: SessionUser): Promise<MembroTeam[]> {
    return this.dbs.db.select({ id: utenti.id, nome: utenti.nome, email: utenti.email, ruolo: membri.ruolo })
      .from(membri).innerJoin(utenti, eq(membri.utenteId, utenti.id))
      .where(eq(membri.aziendaId, user.aziendaId))
      .orderBy(asc(utenti.nome), asc(utenti.email));
  }

  attivita(user: SessionUser, prima?: string): Promise<PaginaAttivitaTeam> {
    return this.dbs.withTenant(user.aziendaId, async (tx) => {
      const nellAzienda = eq(attivitaTeam.aziendaId, user.aziendaId);
      const [limite] = prima ? await tx.select({ id: attivitaTeam.id, quando: attivitaTeam.quando }).from(attivitaTeam)
        .where(and(nellAzienda, eq(attivitaTeam.id, prima))) : [];
      if (prima && !limite) throw new NotFoundException('Attività non trovata');
      const precedenti = limite && or(
        lt(attivitaTeam.quando, limite.quando),
        and(eq(attivitaTeam.quando, limite.quando), lt(attivitaTeam.id, limite.id)),
      );
      const righe = await tx.select({
        id: attivitaTeam.id, tipo: attivitaTeam.tipo, attoreEmail: attivitaTeam.attoreEmail,
        destinatarioEmail: attivitaTeam.destinatarioEmail, ruoloPrecedente: attivitaTeam.ruoloPrecedente,
        ruoloNuovo: attivitaTeam.ruoloNuovo, quando: attivitaTeam.quando,
      }).from(attivitaTeam).where(and(nellAzienda, precedenti))
        .orderBy(desc(attivitaTeam.quando), desc(attivitaTeam.id))
        .limit(eventiPerPagina + 1);
      const eventi = righe.slice(0, eventiPerPagina);
      return {
        eventi: eventi.map((evento) => ({ ...evento, quando: evento.quando.toISOString() })),
        prossimo: righe.length > eventiPerPagina ? eventi.at(-1)!.id : null,
      };
    });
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
      await bloccaTeam(tx, user.aziendaId);
      const [presente] = await tx.select({ id: membri.utenteId }).from(membri)
        .innerJoin(utenti, eq(membri.utenteId, utenti.id))
        .where(and(eq(membri.aziendaId, user.aziendaId), eq(utenti.email, input.email)));
      if (presente) throw new ConflictException('Questa persona fa già parte del team');

      const codice = randomBytes(32).toString('hex');
      const dati = { ruolo: input.ruolo, codiceHash: hashInvito(codice), scadeIl: sql`now() + interval '7 days'` };
      const [invito] = await tx.insert(invitiTeam).values({ ...dati, aziendaId: user.aziendaId, email: input.email })
        .onConflictDoUpdate({ target: [invitiTeam.aziendaId, invitiTeam.email], set: dati })
        .returning(campiInvito);
      await registraAttivitaTeam(tx, user.utenteId, {
        aziendaId: user.aziendaId, tipo: 'invito_generato', destinatarioEmail: input.email, ruoloNuovo: input.ruolo,
      });
      return { ...invito!, scadeIl: invito!.scadeIl.toISOString(), codice };
    });
  }

  revocaInvito(user: SessionUser, id: string): Promise<void> {
    return this.dbs.withTenant(user.aziendaId, async (tx) => {
      await bloccaTeam(tx, user.aziendaId);
      const [invito] = await tx.delete(invitiTeam).where(and(eq(invitiTeam.aziendaId, user.aziendaId), eq(invitiTeam.id, id)))
        .returning({ email: invitiTeam.email, ruolo: invitiTeam.ruolo });
      if (!invito) throw new NotFoundException('Invito non trovato');
      await registraAttivitaTeam(tx, user.utenteId, {
        aziendaId: user.aziendaId, tipo: 'invito_revocato', destinatarioEmail: invito.email, ruoloPrecedente: invito.ruolo,
      });
    });
  }

  assegnaRuolo(user: SessionUser, id: string, ruolo: InvitoTeamInput['ruolo']): Promise<void> {
    return this.dbs.withTenant(user.aziendaId, async (tx) => {
      await bloccaTeam(tx, user.aziendaId);
      const membro = await membroModificabile(tx, user.aziendaId, id);
      if (membro.ruolo === ruolo) return;
      await tx.update(membri).set({ ruolo }).where(and(eq(membri.aziendaId, user.aziendaId), eq(membri.utenteId, id)));
      await registraAttivitaTeam(tx, user.utenteId, {
        aziendaId: user.aziendaId, tipo: 'ruolo_modificato', destinatarioEmail: membro.email,
        ruoloPrecedente: membro.ruolo, ruoloNuovo: ruolo,
      });
    });
  }

  rimuoviMembro(user: SessionUser, id: string): Promise<void> {
    return this.dbs.withTenant(user.aziendaId, async (tx) => {
      await bloccaTeam(tx, user.aziendaId);
      const membro = await membroModificabile(tx, user.aziendaId, id);
      await tx.delete(membri).where(and(eq(membri.aziendaId, user.aziendaId), eq(membri.utenteId, id)));
      await tx.delete(invitiTeam).where(and(eq(invitiTeam.aziendaId, user.aziendaId), eq(invitiTeam.email, membro.email)));
      await registraAttivitaTeam(tx, user.utenteId, {
        aziendaId: user.aziendaId, tipo: 'accesso_revocato', destinatarioEmail: membro.email, ruoloPrecedente: membro.ruolo,
      });
    });
  }
}
