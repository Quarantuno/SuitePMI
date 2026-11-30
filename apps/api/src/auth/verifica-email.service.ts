import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import { opzioniSmtp, smtpLocaleSenzaTls } from '../common/smtp';
import { config } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { codiciEmail } from '../db/schema';

function hashCodice(codice: string): string {
  return createHash('sha256').update(codice).digest('hex');
}

@Injectable()
export class VerificaEmailService {
  constructor(private readonly dbs: DbService) {}

  async inviaCodice(email: string): Promise<void> {
    const cfg = config.authSmtp ?? (smtpLocaleSenzaTls(config.smtp, config.apiHost) ? config.smtp : null);
    if (!cfg) throw new ServiceUnavailableException('Verifica email temporaneamente non disponibile');

    const codice = randomBytes(32).toString('hex');
    const codiceHash = hashCodice(codice);
    const richiesto = await this.dbs.db.transaction(async (tx) => {
      await tx.delete(codiciEmail).where(lt(codiciEmail.scadeIl, sql`now()`));
      const [richiesta] = await tx.insert(codiciEmail).values({
        email, codiceHash, scadeIl: sql`now() + interval '15 minutes'`,
      }).onConflictDoNothing({ target: codiciEmail.email }).returning({ email: codiciEmail.email });
      return !!richiesta;
    });
    if (!richiesto) return;

    try {
      await nodemailer.createTransport(opzioniSmtp(cfg, config.apiHost)).sendMail({
        from: cfg.from,
        to: { name: '', address: email },
        subject: 'Codice di verifica SuitePMI',
        text: 'Inserisci questo codice in SuitePMI. È valido per 15 minuti.\n\n' + codice,
      });
    } catch {
      await this.dbs.db.delete(codiciEmail).where(and(eq(codiciEmail.email, email), eq(codiciEmail.codiceHash, codiceHash)));
      throw new ServiceUnavailableException('Invio del codice temporaneamente non disponibile');
    }
  }

  async consuma(tx: Tx, email: string, codice: string | undefined): Promise<void> {
    if (!codice) throw new ForbiddenException('Conferma l’indirizzo email con il codice di verifica');
    const [valido] = await tx.delete(codiciEmail).where(and(
      eq(codiciEmail.email, email),
      eq(codiciEmail.codiceHash, hashCodice(codice)),
      gt(codiciEmail.scadeIl, sql`clock_timestamp()`),
    )).returning({ email: codiciEmail.email });
    if (!valido) throw new ForbiddenException('Codice email non valido o scaduto');
  }
}
