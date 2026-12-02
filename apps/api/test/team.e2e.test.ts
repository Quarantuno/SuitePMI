import { conCodiceEmail } from './codice-email.fixture';
import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AuthResponse, InvitoTeam, InvitoTeamInput, PaginaAttivitaTeam } from '@suite/shared';
import { Client } from 'pg';
import request from 'supertest';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { configureApp } from '../src/app.factory';
import { AppModule } from '../src/app.module';

let app: INestApplication;
let http: ReturnType<typeof request>;
const password = 'password-sicura-team-1';

beforeEach(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(modulo.createNestApplication({ bodyParser: false }));
  await app.init();
  http = request(app.getHttpServer());
});

afterEach(async () => {
  await app?.close();
});

function auth(sessione: AuthResponse) {
  return { Authorization: 'Bearer ' + sessione.token };
}

async function registra(nome: string): Promise<AuthResponse> {
  const risposta = await http.post('/api/auth/register').send(await conCodiceEmail({
    email: nome + '@example.test', password, nome, ragioneSociale: nome, partitaIva: '12345678903',
  })).expect(201);
  return risposta.body;
}

async function invita(owner: AuthResponse, email: string, ruolo: InvitoTeamInput['ruolo']): Promise<InvitoTeam & { codice: string }> {
  const risposta = await http.post('/api/team/inviti').set(auth(owner)).send({ email, ruolo })
    .expect(201).expect('Cache-Control', 'private, no-store');
  expect(risposta.body.scadeIl).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
  return risposta.body;
}

it('applica i ruoli ai moduli, aggiorna gli accessi dei token in uso e isola i team', async () => {
  const titolare = await registra('titolare-team');
  const estraneo = await registra('titolare-estraneo');
  expect(titolare.ruolo).toBe('titolare');
  expect(titolare.aziendeDisponibili).toEqual([{ id: titolare.azienda.id, ragioneSociale: 'titolare-team' }]);

  const accessi = [
    { ruolo: 'hr', consentiti: ['/personale', '/personale/paghe?mese=2026-10'], vietati: ['/fatture', '/preventivi', '/team/membri'] },
    { ruolo: 'sales', consentiti: ['/preventivi', '/commesse', '/controparti'], vietati: ['/fatture', '/personale', '/team/membri'] },
    { ruolo: 'it', consentiti: ['/team/membri'], vietati: ['/personale', '/preventivi', '/team/inviti'] },
    { ruolo: 'amministrazione', consentiti: ['/fatture', '/cassa/previsione', '/controparti'], vietati: ['/personale', '/preventivi', '/azienda'] },
  ] as const;

  let sales: AuthResponse | undefined;
  for (const { ruolo, consentiti, vietati } of accessi) {
    const invito = await invita(titolare, ruolo + '@example.test', ruolo);
    const lista = await http.get('/api/team/inviti').set(auth(titolare)).expect(200);
    expect(lista.body).toMatchObject([{ id: invito.id, email: invito.email, ruolo }]);
    expect(lista.body[0]).not.toHaveProperty('codice');
    expect(lista.body[0]).not.toHaveProperty('codiceHash');
    await http.delete('/api/team/inviti/' + invito.id).set(auth(estraneo)).expect(404);

    const { body: sessione } = await http.post('/api/auth/invito')
      .send(await conCodiceEmail({ codice: invito.codice, email: invito.email, nome: 'Collega ' + ruolo, password })).expect(201);
    expect(sessione).toMatchObject({ ruolo, azienda: { id: titolare.azienda.id } });
    for (const path of consentiti) await http.get('/api' + path).set(auth(sessione)).expect(200);
    for (const path of vietati) await http.get('/api' + path).set(auth(sessione)).expect(403);
    await http.get('/api/team/attivita').set(auth(sessione)).expect(403);
    await http.post('/api/team/inviti').set(auth(sessione)).send({ email: 'x@example.test', ruolo: 'hr' }).expect(403);
    if (ruolo === 'sales') sales = sessione;
  }

  expect(sales).toBeDefined();
  const cliente = await http.post('/api/controparti').set(auth(sales!)).send({ denominazione: 'Cliente Commerciale' }).expect(201);
  await http.patch('/api/controparti/' + cliente.body.id).set(auth(sales!)).send({ sollecitiAutomatici: false }).expect(403);
  const clientePath = '/api/controparti/' + cliente.body.id;
  const recapiti = { email: 'cliente-commerciale@example.test', pec: 'cliente-commerciale@pec.example.test' };
  await http.patch(clientePath).set(auth(titolare)).send(recapiti).expect(200);
  await http.patch(clientePath).set(auth(sales!)).send({ telefono: '0612345' }).expect(200);
  await http.patch(clientePath).set(auth(sales!)).send({ email: 'contatto@example.test' }).expect(403);
  await http.patch(clientePath).set(auth(sales!)).send({ pec: 'contatto@pec.example.test' }).expect(403);
  await http.post('/api/controparti').set(auth(sales!)).send({ denominazione: 'Altra azienda', ...recapiti }).expect(403);
  const { body: controparte } = await http.get(clientePath).set(auth(titolare)).expect(200);
  expect(controparte).toMatchObject({ ...recapiti, telefono: '0612345' });
  const path = '/api/team/membri/' + sales!.utente.id;
  await http.patch(path).set(auth(estraneo)).send({ ruolo: 'it' }).expect(404);
  await http.patch(path).set(auth(titolare)).send({ ruolo: 'admin' }).expect(400);
  await http.patch('/api/team/membri/' + titolare.utente.id).set(auth(titolare)).send({ ruolo: 'hr' }).expect(404);
  await http.patch(path).set(auth(titolare)).send({ ruolo: 'hr' }).expect(204);
  await http.patch(path).set(auth(titolare)).send({ ruolo: 'hr' }).expect(204);
  await http.get('/api/preventivi').set(auth(sales!)).expect(403);
  await http.get('/api/personale').set(auth(sales!)).expect(200);
  const me = await http.get('/api/auth/me').set(auth(sales!)).expect(200);
  expect(me.body.ruolo).toBe('hr');
  await http.delete(path).set(auth(titolare)).expect(204);
  await http.get('/api/personale').set(auth(sales!)).expect(401);
  const storico = (await http.get('/api/team/attivita').set(auth(titolare)).expect(200)
    .expect('Cache-Control', 'private, no-store')).body as PaginaAttivitaTeam;
  expect(storico.eventi).toHaveLength(10);
  expect(storico.eventi).toEqual(expect.arrayContaining([
    expect.objectContaining({
      tipo: 'invito_generato', attoreEmail: titolare.utente.email, destinatarioEmail: sales!.utente.email, ruoloNuovo: 'sales',
    }),
    expect.objectContaining({
      tipo: 'invito_accettato', attoreEmail: sales!.utente.email, destinatarioEmail: sales!.utente.email, ruoloNuovo: 'sales',
    }),
    expect.objectContaining({
      tipo: 'ruolo_modificato', attoreEmail: titolare.utente.email, destinatarioEmail: sales!.utente.email,
      ruoloPrecedente: 'sales', ruoloNuovo: 'hr',
    }),
    expect.objectContaining({
      tipo: 'accesso_revocato', attoreEmail: titolare.utente.email, destinatarioEmail: sales!.utente.email, ruoloPrecedente: 'hr',
    }),
  ]));
  await http.get('/api/team/attivita').set(auth(estraneo)).expect(200, { eventi: [], prossimo: null });
  await http.get('/api/team/attivita?prima=' + storico.eventi[0]!.id).set(auth(estraneo)).expect(404);
  await http.get('/api/team/membri').set(auth(estraneo)).expect(200, [{
    id: estraneo.utente.id, nome: estraneo.utente.nome, email: estraneo.utente.email, ruolo: 'titolare',
  }]);
  const nuovoInvito = await invita(titolare, sales!.utente.email, 'sales');
  const { body: nuovoAccesso } = await http.post('/api/auth/invito')
    .send({ codice: nuovoInvito.codice, email: nuovoInvito.email, password }).expect(201);
  expect(nuovoAccesso.utente.id).toBe(sales!.utente.id);
  await http.get('/api/commesse').set(auth(nuovoAccesso)).expect(200);
  await http.get('/api/auth/me').set(auth(sales!)).expect(401);
});

it('usa un invito monouso destinato a un’email e consente di cambiare azienda con un account esistente', async () => {
  const titolare = await registra('titolare-inviti');
  const collega = await registra('collega-esistente');
  const estraneo = await registra('azienda-esterna');
  const precedente = await invita(titolare, collega.utente.email, 'hr');
  const attuale = await invita(titolare, collega.utente.email, 'sales');
  const usa = (codice: string, email = collega.utente.email, pwd = password) =>
    http.post('/api/auth/invito').send({ codice, email, password: pwd });
  await usa(precedente.codice).expect(404);
  await usa(attuale.codice, estraneo.utente.email).expect(404);
  await usa(attuale.codice, collega.utente.email, 'password-errata').expect(400);
  const gare = await Promise.all([usa(attuale.codice), usa(attuale.codice)]);
  expect(gare.map((risposta) => risposta.status).sort()).toEqual([201, 404]);
  const sessione = gare.find((risposta) => risposta.status === 201)!.body as AuthResponse;
  expect(sessione).toMatchObject({ ruolo: 'sales', azienda: { id: titolare.azienda.id }, utente: { id: collega.utente.id } });
  expect(sessione.aziendeDisponibili.map((a) => a.id).sort()).toEqual([titolare.azienda.id, collega.azienda.id].sort());

  await http.post('/api/auth/azienda').set(auth(sessione)).send({ aziendaId: estraneo.azienda.id }).expect(404);
  const cambiata = await http.post('/api/auth/azienda').set(auth(sessione)).send({ aziendaId: collega.azienda.id }).expect(200);
  expect(cambiata.body).toMatchObject({ ruolo: 'titolare', azienda: { id: collega.azienda.id } });

  const revocato = await invita(titolare, 'revocato@example.test', 'it');
  await http.delete('/api/team/inviti/' + revocato.id).set(auth(titolare)).expect(204);
  await usa(revocato.codice, revocato.email).expect(404);

  const scaduto = await invita(titolare, 'scaduto@example.test', 'it');
  const db = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await db.connect();
  try {
    await db.query("UPDATE inviti_team SET scade_il = now() - interval '1 day' WHERE id = $1", [scaduto.id]);
  } finally {
    await db.end();
  }
  await usa(scaduto.codice, scaduto.email).expect(404);
  await http.get('/api/team/inviti').set(auth(titolare)).expect(200, []);
  const storico = (await http.get('/api/team/attivita').set(auth(titolare)).expect(200)).body as PaginaAttivitaTeam;
  expect(storico.eventi.filter((evento) => evento.tipo === 'invito_accettato')).toMatchObject([
    { attoreEmail: collega.utente.email, destinatarioEmail: collega.utente.email },
  ]);
  expect(storico.eventi.filter((evento) => evento.tipo === 'invito_revocato')).toMatchObject([
    { attoreEmail: titolare.utente.email, destinatarioEmail: revocato.email, ruoloPrecedente: 'it' },
  ]);
});

it('pagina lo storico senza duplicati e consente all’app di aggiungere attività senza riscriverle', async () => {
  const titolare = await registra('titolare-storico');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query("SELECT set_config('app.azienda_id', $1, true)", [titolare.azienda.id]);
    await db.query(`
      INSERT INTO attivita_team (azienda_id, tipo, attore_email, destinatario_email, ruolo_nuovo, quando)
      SELECT $1, 'invito_generato', $2, 'collega-' || n || '@example.test', 'it', now() - interval '1 day'
      FROM generate_series(1, 32) AS n
    `, [titolare.azienda.id, titolare.utente.email]);
    await db.query('COMMIT');

    for (const sql of ['UPDATE attivita_team SET attore_email = $1', 'DELETE FROM attivita_team WHERE attore_email = $1']) {
      await db.query('BEGIN');
      await db.query("SELECT set_config('app.azienda_id', $1, true)", [titolare.azienda.id]);
      await expect(db.query(sql, [titolare.utente.email])).rejects.toMatchObject({ code: '42501' });
      await db.query('ROLLBACK');
    }
  } finally {
    await db.end();
  }

  await http.get('/api/team/attivita?prima=non-valido').set(auth(titolare)).expect(400);
  const prima = (await http.get('/api/team/attivita').set(auth(titolare)).expect(200)).body as PaginaAttivitaTeam;
  expect(prima.eventi).toHaveLength(30);
  expect(prima.prossimo).toBe(prima.eventi.at(-1)!.id);

  await invita(titolare, 'evento-nuovo@example.test', 'hr');
  const seconda = (await http.get('/api/team/attivita?prima=' + prima.prossimo).set(auth(titolare)).expect(200)).body as PaginaAttivitaTeam;
  expect(seconda.eventi).toHaveLength(2);
  expect(seconda.prossimo).toBeNull();
  expect(new Set([...prima.eventi, ...seconda.eventi].map((evento) => evento.id)).size).toBe(32);
});
