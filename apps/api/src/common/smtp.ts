import type { SmtpConfig } from '../config';

export function smtpLocaleSenzaTls(cfg: SmtpConfig, apiHost: string): boolean {
  return process.env.NODE_ENV !== 'production'
    && ['127.0.0.1', '::1'].includes(apiHost)
    && ['localhost', '127.0.0.1', '::1'].includes(cfg.host)
    && cfg.port === 1025 && !cfg.user && !cfg.pass && !cfg.secure;
}

export function opzioniSmtp(cfg: SmtpConfig, apiHost: string) {
  const locale = smtpLocaleSenzaTls(cfg, apiHost);
  return {
    host: locale && cfg.host === 'localhost' ? '127.0.0.1' : cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    requireTLS: !cfg.secure && !locale,
    tls: { rejectUnauthorized: true },
    disableFileAccess: true,
    disableUrlAccess: true,
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  };
}
