import { useMutation } from '@tanstack/react-query';
import { emailAccessoSchema } from '@suite/shared';
import { api } from './api';
import { Button, ErrorBox, Field } from './ui';

export function CampoCodiceEmail({ email, codice, onChange }: {
  email: string; codice: string; onChange: (codice: string) => void;
}) {
  const invio = useMutation({
    mutationFn: () => api<void>('/auth/codice-email', { body: { email } }),
  });
  return (
    <>
      <div className="page-actions">
        <Button type="button" variant="secondary" disabled={!emailAccessoSchema.safeParse(email).success || invio.isPending}
          onClick={() => invio.mutate()}>Invia codice via email</Button>
      </div>
      {invio.isSuccess && <p role="status" className="muted small">Controlla la posta. Il codice resta valido per 15 minuti.</p>}
      <ErrorBox error={invio.error} />
      <Field label="Codice ricevuto via email" value={codice} onChange={(e) => onChange(e.target.value.trim())}
        autoComplete="one-time-code" pattern="[a-f0-9]{64}" maxLength={64} required />
    </>
  );
}
