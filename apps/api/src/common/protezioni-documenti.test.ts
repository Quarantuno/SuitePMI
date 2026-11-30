import { expect, it, vi } from 'vitest';
import { verificaTestiPdf } from './limiti-pdf';
import { opzioniSmtp } from './smtp';

it('richiede TLS all’SMTP esterno e consente Mailpit solo nel contesto locale', () => {
  const cfg = { host: 'mail.example.test', port: 587, secure: false, from: 'test@example.test' };
  expect(opzioniSmtp(cfg, '127.0.0.1')).toMatchObject({ requireTLS: true, tls: { rejectUnauthorized: true } });
  expect(opzioniSmtp({ ...cfg, secure: true }, '127.0.0.1')).toMatchObject({ secure: true, requireTLS: false });
  const locale = { ...cfg, host: 'localhost', port: 1025 };
  expect(opzioniSmtp(locale, '127.0.0.1')).toMatchObject({ host: '127.0.0.1', requireTLS: false });
  expect(opzioniSmtp({ ...locale, user: 'utente' }, '127.0.0.1')).toMatchObject({ requireTLS: true });
  vi.stubEnv('NODE_ENV', 'production');
  try {
    expect(opzioniSmtp(locale, '127.0.0.1')).toMatchObject({ requireTLS: true });
  } finally {
    vi.unstubAllEnvs();
  }
});

it('accetta un documento ordinario e respinge testo fuori dai limiti di impaginazione', () => {
  expect(() => verificaTestiPdf('SuitePMI', 'Via Roma 1', 'Riga uno\nRiga due')).not.toThrow();
  expect(() => verificaTestiPdf('Documento', 'a'.repeat(50_000))).toThrow();
  expect(() => verificaTestiPdf('Documento', Array(1_201).fill('Riga').join('\n'))).toThrow();
});
