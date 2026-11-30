import { describe, expect, it } from 'vitest';
import { avvisoValiditaPreventivo, copiaDatiPreventivo, preventivoDaRicontattare, preventivoSchema, type Preventivo } from './preventivi';

describe('avvisi di validità dei preventivi', () => {
  it.each([
    ['2026-12-30', 'scaduto'],
    ['2026-12-31', 'in_scadenza'],
    ['2027-01-07', 'in_scadenza'],
    ['2027-01-08', null],
    [null, null],
  ] as const)('classifica la scadenza %s senza cambiare lo stato commerciale', (validoFino, avviso) => {
    expect(avvisoValiditaPreventivo({ stato: 'inviato', validoFino }, '2026-12-31')).toBe(avviso);
  });

  it.each(['bozza', 'accettato', 'rifiutato'] as const)('esclude lo stato %s dagli avvisi', (stato) => {
    expect(avvisoValiditaPreventivo({ stato, validoFino: '2026-12-30' }, '2026-12-31')).toBeNull();
  });
});

it('prepara una nuova offerta senza trasferire scadenza, esito o commessa', () => {
  const originale: Preventivo = {
    id: '9a386f5d-37b1-42a3-8cf9-6afceb80d3bd',
    clienteId: '93971b5d-f522-45e0-8e5e-0d14c25677de',
    cliente: { id: '93971b5d-f522-45e0-8e5e-0d14c25677de', denominazione: 'Cliente' },
    titolo: 'Progetto',
    data: '2026-11-30',
    validoFino: '2026-12-02',
    stato: 'accettato',
    commessaId: '3768b89e-9575-4766-a83e-ce4d97f860a5',
    voci: [{ descrizione: 'Consulenza', quantita: 3, prezzoCents: 50_000, ivaBps: 2200 }],
    note: 'Consegna concordata',
    totaleCents: 183_000,
    ricontattaIl: '2026-12-01',
    notaRicontatto: 'Nota interna di prova',
  };
  const copia = copiaDatiPreventivo(originale, '2027-01-04');
  expect(preventivoSchema.parse(copia)).toEqual({
    clienteId: originale.clienteId, titolo: originale.titolo, data: '2027-01-04',
    validoFino: null, voci: originale.voci, note: originale.note,
  });
  copia.voci[0]!.prezzoCents = 1;
  expect(originale.voci[0]!.prezzoCents).toBe(50_000);
  expect(originale.validoFino).toBe('2026-12-02');
});

it('include tra i ricontatti solo le offerte inviate con data entro oggi', () => {
  const oggi = '2026-12-01';
  expect(preventivoDaRicontattare({ stato: 'inviato', ricontattaIl: '2026-11-30' }, oggi)).toBe(true);
  expect(preventivoDaRicontattare({ stato: 'inviato', ricontattaIl: oggi }, oggi)).toBe(true);
  expect(preventivoDaRicontattare({ stato: 'inviato', ricontattaIl: '2026-12-02' }, oggi)).toBe(false);
  expect(preventivoDaRicontattare({ stato: 'inviato', ricontattaIl: null }, oggi)).toBe(false);
  expect(preventivoDaRicontattare({ stato: 'accettato', ricontattaIl: oggi }, oggi)).toBe(false);
});
