import { createHash } from 'node:crypto';

export function hashInvito(codice: string): string {
  return createHash('sha256').update(codice).digest('hex');
}
