import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AuthResponse } from '@suite/shared';
import nodemailer from 'nodemailer';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { configureApp } from '../src/app.factory';
import { AppModule } from '../src/app.module';
import { conCodiceEmail } from './codice-email.fixture';

let app: INestApplication;
let http: ReturnType<typeof request>;

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(modulo.createNestApplication({ bodyParser: false }));
  await app.init();
  http = request(app.getHttpServer());
});

afterAll(async () => {
  await app?.close();
});

it('conferma la stessa email via codice monouso e revoca la sessione al logout', async () => {
  const dati = { email: 'verifica-accesso@example.test', password: 'password-sicura-1',
    nome: 'Ada', ragioneSociale: 'Azienda verifica email', partitaIva: '12345678903' };
  const messaggi: { to: { address: string }; text: string }[] = [];
  const trasporto = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
    sendMail: async (m: (typeof messaggi)[number]) => { messaggi.push(m); return { messageId: 'test' }; },
  } as unknown as ReturnType<typeof nodemailer.createTransport>);
  try {
    await http.post('/api/auth/register').send(dati).expect(403);
    await http.post('/api/auth/codice-email').send({ email: dati.email }).expect(204);
    await http.post('/api/auth/codice-email').send({ email: dati.email }).expect(204);
    expect(messaggi).toHaveLength(1);
    expect(messaggi[0]!.to.address).toBe(dati.email);
    const codiceEmail = messaggi[0]!.text.trim().split(/\s+/).at(-1);
    expect(codiceEmail).toMatch(/^[a-f0-9]{64}$/);
    await http.post('/api/auth/register').send({ ...dati, email: 'altra-verifica@example.test', codiceEmail }).expect(403);
    const { body: sessione } = await http.post('/api/auth/register').send({ ...dati, codiceEmail }).expect(201);
    await http.post('/api/auth/register').send({ ...dati, codiceEmail }).expect(403);
    const auth = (r: AuthResponse) => ({ Authorization: 'Bearer ' + r.token });
    const { body: indipendente } = await http.post('/api/auth/login').send(dati).expect(200);
    await http.get('/api/auth/me').set(auth(sessione)).expect(200);
    const { body: cambio } = await http.post('/api/auth/azienda').set(auth(sessione))
      .send({ aziendaId: sessione.azienda.id }).expect(200);
    await http.post('/api/auth/logout').set(auth(cambio)).expect(204);
    await http.get('/api/auth/me').set(auth(sessione)).expect(401);
    await http.get('/api/auth/me').set(auth(cambio)).expect(401);
    await http.get('/api/auth/me').set(auth(indipendente)).expect(200);
  } finally {
    trasporto.mockRestore();
  }
});

it('chiede conferma al primo accesso agli account già esistenti', async () => {
  const dati = { email: 'account-preesistente@example.test', password: 'password-sicura-1',
    nome: 'Ada', ragioneSociale: 'Azienda preesistente', partitaIva: '12345678903' };
  await http.post('/api/auth/register').send(await conCodiceEmail(dati)).expect(201);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query('UPDATE utenti SET email_verificata_il = NULL WHERE email = $1', [dati.email]);
  } finally {
    await db.end();
  }
  const login = { email: dati.email, password: dati.password };
  await http.post('/api/auth/login').send(login).expect(403);
  await http.post('/api/auth/login').send(await conCodiceEmail(login)).expect(200);
  await http.post('/api/auth/login').send(login).expect(200);
});
