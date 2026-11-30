import { createHash, randomBytes } from 'node:crypto';
import { Client } from 'pg';

export async function conCodiceEmail<T extends { email: string }>(input: T): Promise<T & { codiceEmail: string }> {
  const codiceEmail = randomBytes(32).toString('hex');
  const hash = createHash('sha256').update(codiceEmail).digest('hex');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query(`
      INSERT INTO codici_email (email, codice_hash, scade_il)
      VALUES ($1, $2, now() + interval '15 minutes')
      ON CONFLICT (email) DO UPDATE SET codice_hash = excluded.codice_hash, scade_il = excluded.scade_il
    `, [input.email.toLowerCase(), hash]);
    return { ...input, codiceEmail };
  } finally {
    await db.end();
  }
}
