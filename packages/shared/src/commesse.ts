import { z } from 'zod';
import { isoDate } from './schemas';

export const statiCommessa = ['da_avviare', 'in_corso', 'completata'] as const;
export type StatoCommessa = (typeof statiCommessa)[number];

export const commessaSchema = z.object({
  clienteId: z.uuid(),
  nome: z.string().trim().min(1).max(160),
  budgetCents: z.number().int().min(0).max(100_000_000_000),
  ricavoNettoCents: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
  stato: z.enum(statiCommessa).optional(),
  scadenza: isoDate.nullable().optional(),
});

export const aggiornaCommessaSchema = commessaSchema.omit({ clienteId: true });
export type AggiornaCommessaInput = z.infer<typeof aggiornaCommessaSchema>;

export const collegamentoCommessaSchema = z.object({ collegata: z.boolean() });

export type CommessaInput = z.infer<typeof commessaSchema>;
export type CollegamentoCommessaInput = z.infer<typeof collegamentoCommessaSchema>;

export interface Commessa {
  id: string;
  nome: string;
  cliente: { id: string; denominazione: string };
  budgetCents: number;
  ricavoNettoCents: number | null;
  stato: StatoCommessa;
  scadenza: string | null;
}

export interface FatturaCommessa {
  id: string;
  numero: string;
  dataEmissione: string;
  fatturatoCents: number;
  incassatoCents: number;
  stornatoCents: number;
  residuoCents: number;
}

const datiCosto = {
  data: isoDate,
  descrizione: z.string().trim().min(1).max(160),
};

export const costoCommessaSchema = z.discriminatedUnion('tipo', [
  z.object({
    ...datiCosto,
    tipo: z.literal('lavoro'),
    minuti: z.number().int().min(1).max(1440),
    costoCents: z.number().int().min(0).max(100_000_000_000).optional(),
    tariffaOrariaCents: z.number().int().min(0).max(100_000_000).optional(),
    operatore: z.string().trim().min(1).max(100).optional(),
  }),
  z.object({
    ...datiCosto,
    tipo: z.literal('spesa'),
    costoCents: z.number().int().min(1).max(100_000_000_000),
  }),
]).refine((voce) => voce.tipo === 'spesa' || (voce.costoCents === undefined) !== (voce.tariffaOrariaCents === undefined), {
  path: ['costoCents'], message: 'Indica il costo totale oppure il costo orario',
});

export type CostoCommessaInput = z.infer<typeof costoCommessaSchema>;

export interface CostoCommessa {
  id: string;
  tipo: 'lavoro' | 'spesa';
  data: string;
  descrizione: string;
  minuti: number;
  costoCents: number;
  tariffaOrariaCents: number | null;
  operatore: string | null;
}

export const statiAttivitaCommessa = ['da_fare', 'in_corso', 'completata'] as const;
export type StatoAttivitaCommessa = (typeof statiAttivitaCommessa)[number];

export const attivitaCommessaSchema = z.object({
  titolo: z.string().trim().min(1).max(160),
  descrizione: z.string().trim().min(1).max(2000).nullable().optional(),
  scadenza: isoDate.refine((data) => data >= '0001-01-01', 'Indica una data valida').nullable().optional(),
  stato: z.enum(statiAttivitaCommessa),
}).strict();

export const aggiornaAttivitaCommessaSchema = attivitaCommessaSchema.partial()
  .refine((input) => Object.keys(input).length > 0, 'Indica almeno un campo da aggiornare');

export type AttivitaCommessaInput = z.infer<typeof attivitaCommessaSchema>;
export type AggiornaAttivitaCommessaInput = z.infer<typeof aggiornaAttivitaCommessaSchema>;
export type AttivitaCommessa = Required<AttivitaCommessaInput> & { id: string };
