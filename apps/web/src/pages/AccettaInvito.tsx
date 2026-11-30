import { useMutation } from '@tanstack/react-query';
import type { AuthResponse } from '@suite/shared';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { CampoCodiceEmail } from '../CampoCodiceEmail';
import { useAuth } from '../auth';
import { Button, ErrorBox, Field } from '../ui';

export function AccettaInvito() {
  const { entra } = useAuth();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const codice = hash.slice(1);
  const valido = /^[a-f0-9]{64}$/.test(codice);
  const [esistente, setEsistente] = useState(false);
  const [email, setEmail] = useState('');
  const [codiceEmail, setCodiceEmail] = useState('');
  const accetta = useMutation({
    mutationFn: (dati: FormData) => api<AuthResponse>('/auth/invito', { body: {
      codice,
      email,
      codiceEmail: codiceEmail || undefined,
      password: String(dati.get('password') ?? ''),
      ...(esistente ? {} : { nome: String(dati.get('nome') ?? '') }),
    } }),
    onSuccess: (r) => {
      entra(r);
      navigate('/', { replace: true });
    },
  });

  const confermaEmail = !esistente || !!codiceEmail || (accetta.error instanceof ApiError && accetta.error.status === 403);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    accetta.mutate(new FormData(e.currentTarget));
  }

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <h1>Accetta l’invito</h1>
        {valido ? (
          <>
            <p className="muted">Usa lo stesso indirizzo email a cui è destinato l’invito.</p>
            <label className="inline-form">
              <input type="checkbox" checked={esistente} onChange={(e) => setEsistente(e.currentTarget.checked)} />
              Ho già un account SuitePMI
            </label>
            {!esistente && <Field label="Il tuo nome" name="nome" autoComplete="name" maxLength={100} required />}
            <Field label="Email" name="email" type="email" autoComplete="email" maxLength={254} required value={email}
              onChange={(e) => { setEmail(e.target.value); setCodiceEmail(''); }} />
            <Field label="Password" name="password" type="password" required maxLength={1024}
              minLength={esistente ? undefined : 10} autoComplete={esistente ? 'current-password' : 'new-password'}
              hint={esistente ? 'Usa la password del tuo account' : 'Almeno 10 caratteri'} />
            {confermaEmail && <CampoCodiceEmail key={email} email={email} codice={codiceEmail} onChange={setCodiceEmail} />}
            <ErrorBox error={accetta.error} />
            <Button disabled={accetta.isPending}>Entra nel team</Button>
          </>
        ) : <p>Il link di invito è incompleto. Chiedi un nuovo link a chi ti ha invitato.</p>}
        <Link to="/">Torna a SuitePMI</Link>
      </form>
    </div>
  );
}
