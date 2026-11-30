import { z } from 'zod';
import { codiceEmailSchema } from './schemas';

export const ruoliOperativi = ['hr', 'sales', 'it', 'amministrazione'] as const;
export const ruoliAzienda = ['titolare', 'admin', 'membro', ...ruoliOperativi] as const;
export type RuoloAzienda = (typeof ruoliAzienda)[number];

export const nomiRuolo: Record<RuoloAzienda, string> = {
  titolare: 'Titolare', admin: 'Amministratore', membro: 'Membro',
  hr: 'HR', sales: 'Sales', it: 'IT', amministrazione: 'Amministrazione',
};

export const descrizioniRuoli = {
  hr: 'Personale, presenze, assenze, contratti di lavoro e preparazione paghe.',
  sales: 'Clienti e fornitori, preventivi, commesse e bozze di contratto commerciale.',
  it: 'Rubrica degli account del team in sola lettura.',
  amministrazione: 'Clienti e fornitori, fatture, incassi, solleciti e cassa.',
} satisfies Record<(typeof ruoliOperativi)[number], string>;

export type Permesso = 'team' | 'gestioneTeam' | 'personale' | 'commerciale' | 'finanza' | 'controparti' | 'impostazioni';

const accessi: Record<RuoloAzienda, readonly Permesso[]> = {
  titolare: ['team', 'gestioneTeam', 'personale', 'commerciale', 'finanza', 'controparti', 'impostazioni'],
  admin: ['team', 'gestioneTeam', 'personale', 'commerciale', 'finanza', 'controparti', 'impostazioni'],
  membro: ['commerciale', 'finanza', 'controparti'],
  hr: ['personale'],
  sales: ['commerciale', 'controparti'],
  it: ['team'],
  amministrazione: ['finanza', 'controparti'],
};

export function puoAccedere(ruolo: RuoloAzienda, permesso: Permesso): boolean {
  return accessi[ruolo]?.includes(permesso) ?? false;
}

const emailTeam = z.email().max(254).toLowerCase();
export const ruoloTeamSchema = z.object({ ruolo: z.enum(ruoliOperativi) }).strict();
export const invitoTeamSchema = ruoloTeamSchema.extend({ email: emailTeam });
export const accettaInvitoSchema = z.object({
  codice: z.string().regex(/^[a-f0-9]{64}$/, 'Codice invito non valido'),
  codiceEmail: codiceEmailSchema.optional(),
  email: emailTeam,
  password: z.string().min(1).max(1024),
  nome: z.string().trim().min(1).max(100).optional(),
}).strict();

export type InvitoTeamInput = z.infer<typeof invitoTeamSchema>;
export type AccettaInvitoInput = z.infer<typeof accettaInvitoSchema>;

export type MembroTeam = { id: string; nome: string; email: string; ruolo: RuoloAzienda };
export type InvitoTeam = { id: string; email: string; ruolo: InvitoTeamInput['ruolo']; scadeIl: string };

export const tipiAttivitaTeam = [
  'invito_generato', 'invito_revocato', 'invito_accettato', 'ruolo_modificato', 'accesso_revocato',
] as const;

export type TipoAttivitaTeam = (typeof tipiAttivitaTeam)[number];

export type AttivitaTeam = {
  id: string;
  tipo: TipoAttivitaTeam;
  attoreEmail: string;
  destinatarioEmail: string;
  ruoloPrecedente: RuoloAzienda | null;
  ruoloNuovo: RuoloAzienda | null;
  quando: string;
};

export const attivitaTeamQuerySchema = z.object({ prima: z.uuid().optional() });
export type AttivitaTeamQuery = z.infer<typeof attivitaTeamQuerySchema>;
export type PaginaAttivitaTeam = { eventi: AttivitaTeam[]; prossimo: string | null };
