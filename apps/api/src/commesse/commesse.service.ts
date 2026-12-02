import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AggiornaAttivitaCommessaInput, AggiornaCommessaInput, AttivitaCommessa, AttivitaCommessaInput, Commessa,
  CommessaInput, CostoCommessa, CostoCommessaInput, FatturaCommessa,
} from '@suite/shared';
import { and, asc, desc, eq, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../db/db.service';
import { attivitaCommessa, commesse, controparti, costiCommessa, fatture } from '../db/schema';

const datiCommessa = {
  id: commesse.id,
  nome: commesse.nome,
  budgetCents: commesse.budgetCents,
  ricavoNettoCents: commesse.ricavoNettoCents,
  stato: commesse.stato,
  scadenza: commesse.scadenza,
  cliente: { id: controparti.id, denominazione: controparti.denominazione },
};

const datiAttivita = {
  id: attivitaCommessa.id,
  titolo: attivitaCommessa.titolo,
  descrizione: attivitaCommessa.descrizione,
  stato: attivitaCommessa.stato,
  scadenza: attivitaCommessa.scadenza,
};

function attivitaDellaCommessa(commessaId: string, id: string) {
  return and(eq(attivitaCommessa.commessaId, commessaId), eq(attivitaCommessa.id, id));
}

const fatturaAttiva = and(eq(fatture.direzione, 'attiva'), notInArray(fatture.tipoDocumento, ['TD04', 'TD08']));

@Injectable()
export class CommesseService {
  constructor(private readonly db: DbService) {}

  list(aziendaId: string): Promise<Commessa[]> {
    return this.db.withTenant(aziendaId, (tx) =>
      tx.select(datiCommessa).from(commesse)
        .innerJoin(controparti, eq(commesse.clienteId, controparti.id))
        .orderBy(asc(commesse.nome), asc(commesse.id)),
    );
  }

  create(aziendaId: string, input: CommessaInput): Promise<Commessa> {
    return this.db.withTenant(aziendaId, (tx) => this.creaInTransazione(tx, aziendaId, input));
  }

  async creaInTransazione(tx: Tx, aziendaId: string, input: CommessaInput): Promise<Commessa> {
    const cliente = await tx.query.controparti.findFirst({
      columns: { id: true, denominazione: true },
      where: and(eq(controparti.id, input.clienteId), ne(controparti.tipo, 'fornitore')),
    });
    if (!cliente) throw new NotFoundException('Cliente non trovato');

    const [commessa] = await tx.insert(commesse).values({ aziendaId, ...input }).returning();
    const { id, nome, budgetCents, ricavoNettoCents, stato, scadenza } = commessa!;
    return { id, nome, budgetCents, ricavoNettoCents, stato, scadenza, cliente };
  }

  aggiorna(aziendaId: string, id: string, input: AggiornaCommessaInput): Promise<void> {
    return this.db.withTenant(aziendaId, async (tx) => {
      const [aggiornata] = await tx.update(commesse).set(input)
        .where(eq(commesse.id, id)).returning({ id: commesse.id });
      if (!aggiornata) throw new NotFoundException('Commessa non trovata');
    });
  }

  documenti(aziendaId: string, id: string, includiDisponibili: boolean): Promise<{ collegate: FatturaCommessa[]; disponibili: FatturaCommessa[] }> {
    return this.db.withTenant(aziendaId, async (tx) => {
      const commessa = await tx.query.commesse.findFirst({ where: eq(commesse.id, id) });
      if (!commessa) throw new NotFoundException('Commessa non trovata');

      const rows = await tx.query.fatture.findMany({
        columns: { id: true, numero: true, dataEmissione: true, totaleCents: true, commessaId: true },
        where: and(
          fatturaAttiva,
          eq(fatture.controparteId, commessa.clienteId),
          includiDisponibili ? or(eq(fatture.commessaId, id), isNull(fatture.commessaId)) : eq(fatture.commessaId, id),
        ),
        orderBy: [desc(fatture.dataEmissione), asc(fatture.id)],
        with: {
          scadenze: {
            columns: { importoCents: true },
            with: { pagamenti: { columns: { importoCents: true, tipo: true } } },
          },
        },
      });

      const collegate: FatturaCommessa[] = [];
      const disponibili: FatturaCommessa[] = [];
      for (const row of rows) {
        let incassatoCents = 0;
        let stornatoCents = 0;
        let totaleRateCents = 0;
        for (const scadenza of row.scadenze) {
          totaleRateCents += scadenza.importoCents;
          for (const pagamento of scadenza.pagamenti) {
            if (pagamento.tipo === 'nota_credito') stornatoCents += pagamento.importoCents;
            else incassatoCents += pagamento.importoCents;
          }
        }

        const elenco = row.commessaId === id ? collegate : disponibili;
        elenco.push({
          id: row.id,
          numero: row.numero,
          dataEmissione: row.dataEmissione,
          fatturatoCents: row.totaleCents,
          incassatoCents,
          stornatoCents,
          residuoCents: totaleRateCents - incassatoCents - stornatoCents,
        });
      }
      return { collegate, disponibili };
    });
  }

  attivita(aziendaId: string, commessaId: string): Promise<AttivitaCommessa[]> {
    return this.db.withTenant(aziendaId, async (tx) => {
      await this.verificaCommessa(tx, commessaId);
      return tx.select(datiAttivita).from(attivitaCommessa)
        .where(eq(attivitaCommessa.commessaId, commessaId))
        .orderBy(sql`${attivitaCommessa.stato} = 'completata'`, asc(attivitaCommessa.scadenza),
          asc(attivitaCommessa.titolo), asc(attivitaCommessa.id));
    });
  }

  creaAttivita(aziendaId: string, commessaId: string, input: AttivitaCommessaInput): Promise<AttivitaCommessa> {
    return this.db.withTenant(aziendaId, async (tx) => {
      await this.verificaCommessa(tx, commessaId);
      const [creata] = await tx.insert(attivitaCommessa).values({ ...input, aziendaId, commessaId }).returning(datiAttivita);
      return creata!;
    });
  }

  aggiornaAttivita(aziendaId: string, commessaId: string, id: string, input: AggiornaAttivitaCommessaInput): Promise<AttivitaCommessa> {
    return this.db.withTenant(aziendaId, async (tx) => {
      const [aggiornata] = await tx.update(attivitaCommessa).set(input).where(attivitaDellaCommessa(commessaId, id))
        .returning(datiAttivita);
      if (!aggiornata) throw new NotFoundException('Attività non trovata');
      return aggiornata;
    });
  }

  eliminaAttivita(aziendaId: string, commessaId: string, id: string): Promise<void> {
    return this.db.withTenant(aziendaId, async (tx) => {
      const [rimossa] = await tx.delete(attivitaCommessa).where(attivitaDellaCommessa(commessaId, id))
        .returning({ id: attivitaCommessa.id });
      if (!rimossa) throw new NotFoundException('Attività non trovata');
    });
  }

  private async verificaCommessa(tx: Tx, commessaId: string): Promise<void> {
    const [commessa] = await tx.select({ id: commesse.id }).from(commesse).where(eq(commesse.id, commessaId));
    if (!commessa) throw new NotFoundException('Commessa non trovata');
  }

  costi(aziendaId: string, commessaId: string): Promise<CostoCommessa[]> {
    return this.db.withTenant(aziendaId, async (tx) => {
      await this.verificaCommessa(tx, commessaId);

      return tx.select({
        id: costiCommessa.id,
        tipo: costiCommessa.tipo,
        data: costiCommessa.data,
        descrizione: costiCommessa.descrizione,
        minuti: costiCommessa.minuti,
        costoCents: costiCommessa.costoCents,
        tariffaOrariaCents: costiCommessa.tariffaOrariaCents,
        operatore: costiCommessa.operatore,
      }).from(costiCommessa)
        .where(eq(costiCommessa.commessaId, commessaId))
        .orderBy(desc(costiCommessa.data), asc(costiCommessa.id));
    });
  }

  aggiungiCosto(aziendaId: string, commessaId: string, input: CostoCommessaInput): Promise<{ id: string }> {
    return this.db.withTenant(aziendaId, async (tx) => {
      await this.verificaCommessa(tx, commessaId);

      const costoCents = input.tipo === 'lavoro' && input.tariffaOrariaCents !== undefined
        ? Math.round(input.minuti * input.tariffaOrariaCents / 60)
        : input.costoCents;
      if (costoCents === undefined) throw new BadRequestException('Indica il costo della voce');
      const [costo] = await tx.insert(costiCommessa)
        .values({ ...input, costoCents, aziendaId, commessaId })
        .returning({ id: costiCommessa.id });
      return costo!;
    });
  }

  eliminaCosto(aziendaId: string, commessaId: string, id: string): Promise<void> {
    return this.db.withTenant(aziendaId, async (tx) => {
      const [costo] = await tx.delete(costiCommessa)
        .where(and(eq(costiCommessa.commessaId, commessaId), eq(costiCommessa.id, id)))
        .returning({ id: costiCommessa.id });
      if (!costo) throw new NotFoundException('Voce di costo non trovata');
    });
  }

  collega(aziendaId: string, fatturaId: string, commessaId: string, collegata: boolean): Promise<void> {
    return this.db.withTenant(aziendaId, async (tx) => {
      const [fattura] = await tx.select().from(fatture)
        .where(and(eq(fatture.id, fatturaId), fatturaAttiva))
        .for('update');
      if (!fattura) throw new NotFoundException('Fattura attiva non trovata');
      if (collegata) {
        if (commessaId === fattura.commessaId) return;
        const commessa = await tx.query.commesse.findFirst({ where: eq(commesse.id, commessaId) });
        if (!commessa) throw new NotFoundException('Commessa non trovata');
        if (fattura.controparteId !== commessa.clienteId) {
          throw new BadRequestException('La fattura appartiene a un altro cliente');
        }
        if (fattura.commessaId) throw new ConflictException('La fattura è già collegata a una commessa');
      } else {
        if (!fattura.commessaId) return;
        if (fattura.commessaId !== commessaId) throw new ConflictException('La fattura è collegata a un’altra commessa');
      }

      await tx.update(fatture).set({ commessaId: collegata ? commessaId : null }).where(eq(fatture.id, fatturaId));
    });
  }
}
