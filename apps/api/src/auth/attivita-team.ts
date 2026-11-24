import { eq } from 'drizzle-orm';
import type { Tx } from '../db/db.service';
import { attivitaTeam, utenti } from '../db/schema';

type Evento = Omit<typeof attivitaTeam.$inferInsert, 'id' | 'quando' | 'attoreEmail'>;

export async function registraAttivitaTeam(tx: Tx, attoreId: string, evento: Evento): Promise<void> {
  const [attore] = await tx.select({ email: utenti.email }).from(utenti).where(eq(utenti.id, attoreId));
  await tx.insert(attivitaTeam).values({ ...evento, attoreEmail: attore!.email });
}
