import { conCodiceEmail } from './codice-email.fixture';
import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AuthResponse, CreditiScadutiResponse, Fattura, ImportXmlResponse } from '@suite/shared';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../src/app.factory';
import { notaDiCredito } from './note-credito';
import { lotto, semplificata, variante } from './xml-builder';
import { AppModule } from '../src/app.module';

const xml = readFileSync(join(__dirname, 'fixtures/fattura-attiva.xml'), 'utf8');

let app: INestApplication;
let http: ReturnType<typeof request>;
let a: AuthResponse; // Officina Demo, P.IVA 12345678903
let b: AuthResponse; // un'altra azienda, P.IVA 09876543217

const auth = (s: AuthResponse) => ({ Authorization: `Bearer ${s.token}` });

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(moduleRef.createNestApplication({ bodyParser: false }));
  await app.init();
  http = request(app.getHttpServer());
});

afterAll(async () => {
  await app?.close();
});

describe('nucleo: autenticazione', () => {
  it('health e pubblico', async () => {
    await http.get('/api/health').expect(200, { ok: true });
  });

  it('registra due aziende', async () => {
    const resA = await http
      .post('/api/auth/register')
      .send(await conCodiceEmail({
        email: 'Titolare@Officina.it',
        password: 'password-sicura-1',
        nome: 'Lorenzo',
        ragioneSociale: 'Officina Demo S.r.l.',
        partitaIva: 'IT12345678903',
      }))
      .expect(201);
    a = resA.body;
    expect(a.utente.email).toBe('titolare@officina.it');
    expect(a.azienda.partitaIva).toBe('12345678903');

    const resB = await http
      .post('/api/auth/register')
      .send(await conCodiceEmail({
        email: 'info@altra.it',
        password: 'password-sicura-2',
        nome: 'Giulia',
        ragioneSociale: 'Altra Azienda S.n.c.',
        partitaIva: '09876543217',
      }))
      .expect(201);
    b = resB.body;
  });

  it('valida i dati e rifiuta i duplicati', async () => {
    const bad = await http
      .post('/api/auth/register')
      .send(await conCodiceEmail({ email: 'x@y.it', password: 'corta', nome: 'X', ragioneSociale: 'X', partitaIva: '12345678901' }))
      .expect(400);
    expect(bad.body.errori.map((e: { campo: string }) => e.campo)).toEqual(['password', 'partitaIva']);

    await http
      .post('/api/auth/register')
      .send(await conCodiceEmail({
        email: 'titolare@officina.it',
        password: 'password-sicura-1',
        nome: 'Doppione',
        ragioneSociale: 'Doppione',
        partitaIva: '01234567897',
      }))
      .expect(409);
  });

  it('consente installazioni distinte con la stessa partita IVA senza condividere i dati', async () => {
    const risposta = await http.post('/api/auth/register').send(await conCodiceEmail({
      email: 'seconda-azienda@officina.it',
      password: 'password-sicura-1',
      nome: 'Secondo titolare',
      ragioneSociale: 'Seconda configurazione',
      partitaIva: a.azienda.partitaIva,
    })).expect(201);
    expect(risposta.body.azienda.id).not.toBe(a.azienda.id);
    await http.get('/api/controparti').set(auth(risposta.body)).expect(200, []);
  });

  it('login e /me', async () => {
    await http.post('/api/auth/login').send({ email: 'titolare@officina.it', password: 'sbagliata' }).expect(401);
    await http.post('/api/auth/login').send({ email: 'nessuno@officina.it', password: 'sbagliata' }).expect(401);
    const res = await http
      .post('/api/auth/login')
      .send({ email: 'titolare@officina.it', password: 'password-sicura-1' })
      .expect(200);
    const me = await http.get('/api/auth/me').set(auth(res.body)).expect(200);
    expect(me.body.azienda.ragioneSociale).toBe('Officina Demo S.r.l.');
  });

  it('le rotte protette richiedono il token', async () => {
    await http.get('/api/controparti').expect(401);
    await http.get('/api/controparti').set({ Authorization: 'Bearer non-valido' }).expect(401);
  });
});

describe('nucleo: isolamento tra aziende (RLS)', () => {
  let idConsumatore: string;

  it("un'azienda non vede le controparti dell'altra", async () => {
    const res = await http
      .post('/api/controparti')
      .set(auth(a))
      .send({ denominazione: 'Mario Rossi', email: 'mario@example.com' })
      .expect(201);
    idConsumatore = res.body.id;
    expect(res.body.tipo).toBe('cliente');

    const listaB = await http.get('/api/controparti').set(auth(b)).expect(200);
    expect(listaB.body).toEqual([]);
    await http.get(`/api/controparti/${idConsumatore}`).set(auth(b)).expect(404);
    await http.patch(`/api/controparti/${idConsumatore}`).set(auth(b)).send({ note: 'x' }).expect(404);
  });

  it('PATCH non cambia i campi non inviati', async () => {
    const res = await http
      .patch(`/api/controparti/${idConsumatore}`)
      .set(auth(a))
      .send({ telefono: '+39 333 0000000' })
      .expect(200);
    expect(res.body).toMatchObject({ tipo: 'cliente', denominazione: 'Mario Rossi', telefono: '+39 333 0000000' });
  });

  it('senza azienda impostata il database non restituisce righe', async () => {
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const { rows } = await db.query('select count(*)::int as n from controparti');
    await db.end();
    expect(rows[0].n).toBe(0);
  });
});

describe('modulo incassi', () => {
  let fattura: Fattura;

  it('importa una FatturaPA e crea il cliente', async () => {
    const res = await http.post('/api/fatture/import-xml').set(auth(a)).send({ xml }).expect(201);
    const body: ImportXmlResponse = res.body;
    fattura = body.fattura!;
    expect(body.controparteCreata).toBe(true);
    expect(fattura).toMatchObject({ direzione: 'attiva', numero: '2026/0042', totaleCents: 244_000, origine: 'xml' });
    expect(fattura.controparte.denominazione).toBe('Cliente Demo S.p.A.');
    expect(fattura.scadenze.map((s) => s.dataScadenza)).toEqual(['2026-02-14', '2026-03-16']);

    const clienti = await http.get('/api/controparti?tipo=cliente').set(auth(a)).expect(200);
    const cliente = clienti.body.find((c: { partitaIva: string }) => c.partitaIva === '01234567897');
    expect(cliente.pec).toBeNull();
  });

  it('non importa due volte la stessa fattura', async () => {
    await http.post('/api/fatture/import-xml').set(auth(a)).send({ xml }).expect(409);
  });

  it("rifiuta una fattura che non riguarda l'azienda", async () => {
    const res = await http.post('/api/fatture/import-xml').set(auth(b)).send({ xml }).expect(400);
    expect(res.body.message).toMatch(/non riguarda la tua azienda/);
  });

  it('registra un incasso in ritardo e blocca gli importi eccessivi', async () => {
    const rata1 = fattura.scadenze[0]!;
    await http
      .post(`/api/scadenze/${rata1.id}/pagamenti`)
      .set(auth(a))
      .send({ data: '2026-03-01', importoCents: 200_000 })
      .expect(400);
    const res = await http
      .post(`/api/scadenze/${rata1.id}/pagamenti`)
      .set(auth(a))
      .send({ data: '2026-03-01', importoCents: 122_000 })
      .expect(201);
    expect(res.body.scadenze[0].pagatoCents).toBe(122_000);
    await http.post(`/api/scadenze/${rata1.id}/pagamenti`).set(auth(b)).send({ data: '2026-03-01', importoCents: 1 }).expect(404);
  });

  it('crea una fattura manuale verso un consumatore (niente interessi)', async () => {
    const clienti = await http.get('/api/controparti?q=Rossi').set(auth(a)).expect(200);
    const res = await http
      .post('/api/fatture')
      .set(auth(a))
      .send({ controparteId: clienti.body[0].id, numero: '2026/0001', dataEmissione: '2026-01-01', totaleCents: 50_000 })
      .expect(201);
    expect(res.body.scadenze).toEqual([
      expect.objectContaining({ dataScadenza: '2026-01-31', importoCents: 50_000, pagatoCents: 0 }),
    ]);
  });

  it('calcola crediti scaduti, interessi di mora e indennizzi', async () => {
    const res = await http.get('/api/incassi/crediti-scaduti?alla=2026-04-15').set(auth(a)).expect(200);
    const c: CreditiScadutiResponse = res.body;

    const perFattura = Object.fromEntries(c.righe.map((r) => [`${r.numeroFattura}@${r.dataScadenza}`, r]));
    // Rata 1: 1.220 € pagati con 15 giorni di ritardo al 10,15% -> 5,09 €
    expect(perFattura['2026/0042@2026-02-14']).toMatchObject({
      stato: 'pagato_in_ritardo',
      residuoCents: 0,
      giorniRitardo: 15,
      interessiCents: 509,
    });
    // Rata 2: 1.220 € ancora aperti da 30 giorni -> 10,18 €
    expect(perFattura['2026/0042@2026-03-16']).toMatchObject({
      stato: 'scaduto',
      residuoCents: 122_000,
      giorniRitardo: 30,
      interessiCents: 1018,
    });
    // Consumatore: nessun interesse ex d.lgs. 231/2002
    expect(perFattura['2026/0001@2026-01-31']).toMatchObject({
      stato: 'scaduto',
      applicaInteressi: false,
      interessiCents: 0,
      giorniRitardo: 74,
    });

    expect(c.totali).toEqual({
      residuoCents: 172_000,
      interessiCents: 1527,
      indennizziCents: 4_000,
      totaleCents: 177_527,
    });
    expect(c.perCliente[0]).toMatchObject({ denominazione: 'Cliente Demo S.p.A.', fatture: 1, totaleCents: 127_527 });

    const vuoto = await http.get('/api/incassi/crediti-scaduti?alla=2026-04-15').set(auth(b)).expect(200);
    expect(vuoto.body.righe).toEqual([]);
  });

  it('rifiuta date non valide', async () => {
    await http.get('/api/incassi/crediti-scaduti?alla=2026-13-01').set(auth(a)).expect(400);
  });

  it('elimina una fattura con le sue scadenze', async () => {
    await http.delete(`/api/fatture/${fattura.id}`).set(auth(b)).expect(404);
    await http.delete(`/api/fatture/${fattura.id}`).set(auth(a)).expect(204);
    await http.get(`/api/fatture/${fattura.id}`).set(auth(a)).expect(404);
  });

  it('importa la stessa fattura firmata digitalmente (.p7m)', async () => {
    const p7m = readFileSync(join(__dirname, 'fixtures/fattura-attiva-ber.xml.p7m')).toString('base64');
    const res = await http.post('/api/fatture/import-xml').set(auth(a)).send({ p7mBase64: p7m }).expect(201);
    expect(res.body.fattura).toMatchObject({ numero: '2026/0042', totaleCents: 244_000 });
    expect(res.body.controparteCreata).toBe(false);

    const err = await http.post('/api/fatture/import-xml').set(auth(a)).send({ p7mBase64: Buffer.from(xml).toString('base64') }).expect(400);
    expect(err.body.message).toMatch(/p7m/);
    await http.post('/api/fatture/import-xml').set(auth(a)).send({}).expect(400);
  });
});

describe('note di credito', () => {
  let fattura: Fattura;
  const importa = (x: string) => http.post('/api/fatture/import-xml').set(auth(a)).send({ xml: x });

  it("scala la nota dall'ultima rata e niente interessi sulla parte stornata", async () => {
    fattura = (await http.get('/api/fatture?direzione=attiva').set(auth(a)).expect(200)).body.find(
      (f: Fattura) => f.numero === '2026/0042',
    );
    const res = await importa(notaDiCredito(xml, { numero: 'NC-1', data: '2026-02-20', importo: '500.00', rif: '2026/0042' })).expect(201);
    expect(res.body.fattura).toMatchObject({
      notaDiCredito: true,
      tipoDocumento: 'TD04',
      totaleCents: 50_000,
      applicatoCents: 50_000,
      fatturaCollegata: { id: fattura.id, numero: '2026/0042' },
      scadenze: [],
    });
    expect(res.body.avvisi).toContain('Nota di credito applicata alla fattura 2026/0042.');

    const f: Fattura = (await http.get(`/api/fatture/${fattura.id}`).set(auth(a)).expect(200)).body;
    expect(f.scadenze.map((r) => [r.dataScadenza, r.pagatoCents, r.stornatoCents])).toEqual([
      ['2026-02-14', 0, 0],
      ['2026-03-16', 0, 50_000],
    ]);

    // Rata 2: 720 € aperti dal 17/03 al 15/04 (30 gg al 10,15%) = 6,01 €
    const c: CreditiScadutiResponse = (await http.get('/api/incassi/crediti-scaduti?alla=2026-04-15').set(auth(a)).expect(200)).body;
    const rata2 = c.righe.find((r) => r.numeroFattura === '2026/0042' && r.dataScadenza === '2026-03-16')!;
    expect(rata2).toMatchObject({ residuoCents: 72_000, interessiCents: 601 });
  });

  it('una seconda nota passa alla rata precedente', async () => {
    await importa(notaDiCredito(xml, { numero: 'NC-2', data: '2026-02-25', importo: '1000.00', rif: '2026/0042' })).expect(201);
    const f: Fattura = (await http.get(`/api/fatture/${fattura.id}`).set(auth(a)).expect(200)).body;
    expect(f.scadenze.map((r) => r.stornatoCents)).toEqual([28_000, 122_000]);
  });

  it('una nota senza fattura trovata si abbina a mano e segnala l\'eccedenza', async () => {
    const res = await importa(notaDiCredito(xml, { numero: 'NC-3', data: '2026-03-01', importo: '3000.00', rif: 'NON-ESISTE' })).expect(201);
    expect(res.body.fattura).toMatchObject({ fatturaCollegata: null, applicatoCents: 0 });
    expect(res.body.avvisi.join(' ')).toMatch(/non trovata/);

    await http.post(`/api/fatture/${res.body.fattura.id}/collega`).set(auth(b)).send({ fatturaId: fattura.id }).expect(404);
    await http.post(`/api/fatture/${fattura.id}/collega`).set(auth(a)).send({ fatturaId: fattura.id }).expect(400);

    const col = await http.post(`/api/fatture/${res.body.fattura.id}/collega`).set(auth(a)).send({ fatturaId: fattura.id }).expect(200);
    expect(col.body.fattura.applicatoCents).toBe(94_000);
    expect(col.body.avvisi.join(' ')).toMatch(/supera il residuo della fattura di 2060,00 €/);
    const conferma = await http.post(`/api/fatture/${res.body.fattura.id}/collega`)
      .set(auth(a)).send({ fatturaId: fattura.id }).expect(200);
    expect(conferma.body.fattura.applicatoCents).toBe(94_000);

    const c: CreditiScadutiResponse = (await http.get('/api/incassi/crediti-scaduti?alla=2026-04-15').set(auth(a)).expect(200)).body;
    expect(c.righe.filter((r) => r.numeroFattura === '2026/0042')).toEqual([]);
  });

  it('eliminando la nota la fattura torna aperta', async () => {
    const note = (await http.get('/api/fatture?direzione=attiva').set(auth(a)).expect(200)).body.filter((f: Fattura) => f.notaDiCredito);
    expect(note).toHaveLength(3);
    for (const n of note) await http.delete(`/api/fatture/${n.id}`).set(auth(a)).expect(204);
    const f: Fattura = (await http.get(`/api/fatture/${fattura.id}`).set(auth(a)).expect(200)).body;
    expect(f.scadenze.map((r) => r.stornatoCents)).toEqual([0, 0]);
  });
});

describe('fatture in lotto e semplificate', () => {
  const importa = (x: string) => http.post('/api/fatture/import-xml').set(auth(a)).send({ xml: x });
  const fatturaDa = async (id: string): Promise<Fattura> => (await http.get(`/api/fatture/${id}`).set(auth(a)).expect(200)).body;
  const primo = variante(xml, { numero: 'L-50', data: '2026-01-20' });
  const secondo = variante(xml, { numero: 'L-51', data: '2026-01-21' });
  // La nota viene prima della sua fattura nel file: l'import la applica comunque.
  const nota = notaDiCredito(xml, { numero: 'NC-L1', data: '2026-01-25', importo: '200.00', rif: 'L-51', rifData: '2026-01-21' });

  it('importa tutti i documenti di un lotto', async () => {
    const res = await importa(lotto(primo, nota, secondo)).expect(201);
    const body: ImportXmlResponse = res.body;
    expect(body.fatture.map((f) => f.numero)).toEqual(['L-50', 'L-51', 'NC-L1']);
    expect(body.duplicate).toEqual([]);
    expect(body.avvisi).toContain('NC-L1: Nota di credito applicata alla fattura L-51.');
    expect(body.fatture[2]).toMatchObject({ notaDiCredito: true, applicatoCents: 20_000 });
    expect(body.fatture[2]!.fatturaCollegata?.numero).toBe('L-51');
  });

  it('salta i documenti già registrati senza bloccare gli altri', async () => {
    const nuovo = variante(xml, { numero: 'L-52', data: '2026-01-22' });
    const res = await importa(lotto(primo, secondo, nuovo)).expect(201);
    expect(res.body.fatture.map((f: Fattura) => f.numero)).toEqual(['L-52']);
    expect(res.body.duplicate).toEqual(['L-50', 'L-51']);
    expect(res.body.avvisi.join(' ')).toMatch(/Già registrate, saltate: L-50, L-51/);
    await importa(lotto(primo, secondo)).expect(409);
    await importa(primo).expect(409);
  });

  it('abbina in automatico una nota arrivata prima della fattura', async () => {
    const nc = await importa(notaDiCredito(xml, { numero: 'NC-L2', data: '2026-02-01', importo: '100.00', rif: 'L-60', rifData: '2026-01-30' })).expect(201);
    expect(nc.body.fattura.fatturaCollegata).toBeNull();
    expect(nc.body.avvisi.join(' ')).toMatch(/verrà abbinata quando la importi/);

    const f = await importa(variante(xml, { numero: 'L-60', data: '2026-01-30' })).expect(201);
    expect(f.body.avvisi).toContain('Nota di credito NC-L2 abbinata automaticamente.');
    expect(f.body.fattura.scadenze.map((r: Fattura['scadenze'][number]) => r.stornatoCents)).toEqual([0, 10_000]);
    expect((await fatturaDa(nc.body.fattura.id)).fatturaCollegata?.numero).toBe('L-60');
  });

  it('non abbina note che indicano un\'altra data', async () => {
    await importa(notaDiCredito(xml, { numero: 'NC-L3', data: '2026-02-05', importo: '50.00', rif: 'L-70', rifData: '2025-12-31' })).expect(201);
    const f = await importa(variante(xml, { numero: 'L-70', data: '2026-02-03' })).expect(201);
    expect(f.body.avvisi.join(' ')).not.toMatch(/abbinata automaticamente/);
  });

  it('importa fatture e note di credito semplificate', async () => {
    const f = await importa(semplificata({ numero: 'S-1', data: '2026-03-02', righe: ['122.00', '61.00'] })).expect(201);
    expect(f.body.fattura).toMatchObject({ tipoDocumento: 'TD01', direzione: 'attiva', totaleCents: 18_300 });
    expect(f.body.fattura.scadenze).toMatchObject([{ dataScadenza: '2026-04-01', importoCents: 18_300 }]);
    expect(f.body.controparteCreata).toBe(false);

    const n = await importa(
      semplificata({ tipo: 'TD08', numero: 'NS-1', data: '2026-03-10', righe: ['-30.50'], rif: { numero: 'S-1', data: '2026-03-02' } }),
    ).expect(201);
    expect(n.body.fattura).toMatchObject({ notaDiCredito: true, applicatoCents: 3_050 });
    expect((await fatturaDa(f.body.fattura.id)).scadenze[0]!.stornatoCents).toBe(3_050);
  });

  it('una semplificata verso un privato crea il cliente con il codice fiscale', async () => {
    const res = await importa(
      semplificata({ numero: 'S-2', data: '2026-03-03', righe: ['80.00'], cessionario: { cf: 'RSSMRA80A01H501U', nome: 'Mario', cognome: 'Rossi' } }),
    ).expect(201);
    expect(res.body.controparteCreata).toBe(true);
    expect(res.body.fattura.controparte.denominazione).toBe('Mario Rossi');
  });
});

describe('tipi di documento e pagamenti concorrenti', () => {
  const importa = (x: string) => http.post('/api/fatture/import-xml').set(auth(a)).send({ xml: x });
  const tipo = (x: string, td: string) => x.replace('<TipoDocumento>TD01</TipoDocumento>', `<TipoDocumento>${td}</TipoDocumento>`);

  it('una nota di debito (TD05) ha rate proprie e resta collegata alla fattura', async () => {
    await importa(variante(xml, { numero: 'D-80', data: '2026-04-01' })).expect(201);
    const nd = variante(tipo(xml, 'TD05'), { numero: 'ND-1', data: '2026-04-10' }).replace(
      '</DatiGeneraliDocumento>',
      '</DatiGeneraliDocumento><DatiFattureCollegate><IdDocumento>D-80</IdDocumento><Data>2026-04-01</Data></DatiFattureCollegate>',
    );
    const res = await importa(nd).expect(201);
    expect(res.body.fattura).toMatchObject({ tipoDocumento: 'TD05', notaDiCredito: false, fatturaCollegata: { numero: 'D-80' } });
    expect(res.body.fattura.scadenze).toHaveLength(2);
    expect(res.body.avvisi).toContain('Nota di debito collegata alla fattura D-80.');
  });

  it('integrazioni e autofatture non vengono importate', async () => {
    const prima = (await http.get('/api/fatture').set(auth(a)).expect(200)).body.length;
    const res = await importa(variante(tipo(xml, 'TD17'), { numero: 'INT-1' })).expect(201);
    const body: ImportXmlResponse = res.body;
    expect(body).toMatchObject({ fattura: null, fatture: [], ignorate: [{ numero: 'INT-1', tipoDocumento: 'TD17' }] });
    expect(body.avvisi[0]).toMatch(/solo fiscale/);
    expect((await http.get('/api/fatture').set(auth(a)).expect(200)).body.length).toBe(prima);

    const misto = await importa(lotto(variante(xml, { numero: 'M-1', data: '2026-04-02' }), variante(tipo(xml, 'TD16'), { numero: 'INT-2' }))).expect(201);
    expect(misto.body.fatture.map((f: Fattura) => f.numero)).toEqual(['M-1']);
    expect(misto.body.ignorate).toEqual([{ numero: 'INT-2', tipoDocumento: 'TD16' }]);
  });

  it('due pagamenti in contemporanea non superano la rata', async () => {
    const f: Fattura = (await importa(variante(xml, { numero: 'C-90', data: '2026-04-03' })).expect(201)).body.fattura;
    const rata = f.scadenze[0]!;
    const risposte = await Promise.all(
      Array.from({ length: 6 }, () =>
        http.post(`/api/scadenze/${rata.id}/pagamenti`).set(auth(a)).send({ data: '2026-05-01', importoCents: rata.importoCents }),
      ),
    );
    expect(risposte.map((r) => r.status).sort()).toEqual([201, 400, 400, 400, 400, 400]);
    const dopo: Fattura = (await http.get(`/api/fatture/${f.id}`).set(auth(a)).expect(200)).body;
    expect(dopo.scadenze[0]!.pagatoCents).toBe(rata.importoCents);
  });
});
