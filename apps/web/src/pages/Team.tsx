import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  descrizioniRuoli, invitoTeamSchema, nomiRuolo, puoAccedere, ruoloTeamSchema, ruoliOperativi,
  type InvitoTeam, type InvitoTeamInput, type MembroTeam,
} from '@suite/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Button, Empty, ErrorBox, Field, PageHeader, Select, Tabella } from '../ui';

const dataInvito = new Intl.DateTimeFormat('it-IT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Rome' });

export function Team() {
  const { sessione } = useAuth();
  const gestione = !!sessione && puoAccedere(sessione.ruolo, 'gestioneTeam');
  const cache = useQueryClient();
  const membri = useQuery({ queryKey: ['team', 'membri'], queryFn: () => api<MembroTeam[]>('/team/membri') });
  const inviti = useQuery({
    queryKey: ['team', 'inviti'], queryFn: () => api<InvitoTeam[]>('/team/inviti'), enabled: gestione,
  });
  const [link, setLink] = useState<{ id: string; url: string }>();
  const [copiato, setCopiato] = useState(false);
  const [erroreCopia, setErroreCopia] = useState(false);

  const invita = useMutation({
    mutationFn: (body: InvitoTeamInput) => api<InvitoTeam & { codice: string }>('/team/inviti', { body }),
    onSuccess: async (invito) => {
      const url = new URL('/invito', window.location.origin);
      url.hash = invito.codice;
      setLink({ id: invito.id, url: url.href });
      setCopiato(false);
      setErroreCopia(false);
      await cache.invalidateQueries({ queryKey: ['team', 'inviti'] });
    },
  });
  const revoca = useMutation({
    mutationFn: (id: string) => api<void>('/team/inviti/' + id, { method: 'DELETE' }),
    onSuccess: async (_, id) => {
      if (link?.id === id) setLink(undefined);
      await cache.invalidateQueries({ queryKey: ['team', 'inviti'] });
    },
  });
  const modifica = useMutation({
    mutationFn: ({ id, ruolo }: { id: string; ruolo: InvitoTeamInput['ruolo'] }) =>
      api<void>('/team/membri/' + id, { method: 'PATCH', body: { ruolo } }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['team', 'membri'] }),
  });
  const rimuovi = useMutation({
    mutationFn: (id: string) => api<void>('/team/membri/' + id, { method: 'DELETE' }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['team', 'membri'] }),
  });

  function invia(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const dati = invitoTeamSchema.safeParse({ email: form.get('email'), ruolo: form.get('ruolo') });
    if (dati.success) invita.mutate(dati.data);
  }

  function cambiaRuolo(e: FormEvent<HTMLFormElement>, membro: MembroTeam) {
    e.preventDefault();
    const dati = ruoloTeamSchema.safeParse({ ruolo: new FormData(e.currentTarget).get('ruolo') });
    if (dati.success && dati.data.ruolo !== membro.ruolo) modifica.mutate({ id: membro.id, ruolo: dati.data.ruolo });
  }

  async function copia(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiato(true);
      setErroreCopia(false);
    } catch {
      setErroreCopia(true);
    }
  }

  return (
    <>
      <PageHeader title="Team" subtitle={gestione ? 'Organizza gli accessi dei colleghi per ruolo.' : 'Rubrica degli account aziendali.'}
        actions={gestione && <Link to="/team/attivita">Attività del team</Link>} />
      <ErrorBox error={membri.error ?? inviti.error ?? modifica.error ?? rimuovi.error ?? revoca.error} />
      {gestione && (
        <section className="card">
          <h2>Invita una persona</h2>
          <form className="inline-form" onSubmit={invia}>
            <Field label="Email del collega" name="email" type="email" maxLength={254} required />
            <Select label="Ruolo da assegnare" name="ruolo" defaultValue="" required>
              <option value="" disabled>Scegli un ruolo</option>
              {ruoliOperativi.map((ruolo) => <option key={ruolo} value={ruolo}>{nomiRuolo[ruolo]}</option>)}
            </Select>
            <Button disabled={invita.isPending || revoca.isPending}>Genera invito</Button>
          </form>
          <ErrorBox error={invita.error} />
          {link && (
            <div>
              <Field label="Link di invito" value={link.url} readOnly onFocus={(e) => e.currentTarget.select()} />
              <div className="page-actions">
                <Button variant="secondary" onClick={() => void copia(link.url)}>Copia link</Button>
                {copiato && <span role="status">Link copiato</span>}
                {erroreCopia && <span role="status">Seleziona il link e copialo dal campo.</span>}
              </div>
            </div>
          )}
          <p className="muted small">Il link vale per un solo accesso e scade dopo 7 giorni. Un nuovo invito alla stessa email sostituisce il precedente.</p>
          <details>
            <summary>Accessi per ruolo</summary>
            <dl>
              {ruoliOperativi.map((ruolo) => (
                <div key={ruolo}><dt><strong>{nomiRuolo[ruolo]}</strong></dt><dd>{descrizioniRuoli[ruolo]}</dd></div>
              ))}
            </dl>
          </details>
        </section>
      )}
      <section className="card">
        <h2>Persone del team</h2>
        {membri.isPending && <p>Caricamento team…</p>}
        {!!membri.data?.length && <Tabella>
          <thead><tr><th>Nome</th><th>Email</th><th>Ruolo</th>{gestione && <th>Azioni</th>}</tr></thead>
          <tbody>
            {membri.data.map((membro) => (
              <tr key={membro.id}>
                <td>{membro.nome}</td><td>{membro.email}</td><td>{nomiRuolo[membro.ruolo]}</td>
                {gestione && <td>
                  {membro.ruolo !== 'titolare' && membro.ruolo !== 'admin' && (
                    <form key={membro.ruolo} className="inline-form" onSubmit={(e) => cambiaRuolo(e, membro)}>
                      <Select label={'Ruolo per ' + membro.nome} name="ruolo"
                        defaultValue={membro.ruolo === 'membro' ? '' : membro.ruolo} required
                        disabled={modifica.isPending || rimuovi.isPending}>
                        <option value="" disabled>Scegli un ruolo</option>
                        {ruoliOperativi.map((ruolo) => <option key={ruolo} value={ruolo}>{nomiRuolo[ruolo]}</option>)}
                      </Select>
                      <Button variant="secondary" disabled={modifica.isPending || rimuovi.isPending}>Salva ruolo</Button>
                      <Button type="button" variant="ghost" disabled={modifica.isPending || rimuovi.isPending}
                        onClick={() => window.confirm('Revocare l’accesso a ' + membro.nome + '?') && rimuovi.mutate(membro.id)}>Rimuovi</Button>
                    </form>
                  )}
                </td>}
              </tr>
            ))}
          </tbody>
        </Tabella>}
      </section>
      {gestione && (
        <section className="card">
          <h2>Inviti in attesa</h2>
          {inviti.isPending && <p>Caricamento inviti…</p>}
          {inviti.data?.length === 0 && <Empty title="Nessun invito in attesa" />}
          {!!inviti.data?.length && <Tabella>
            <thead><tr><th>Email</th><th>Ruolo</th><th>Scadenza</th><th>Azioni</th></tr></thead>
            <tbody>
              {inviti.data.map((invito) => <tr key={invito.id}>
                <td>{invito.email}</td><td>{nomiRuolo[invito.ruolo]}</td><td>{dataInvito.format(new Date(invito.scadeIl))}</td>
                <td><Button variant="ghost" disabled={revoca.isPending || invita.isPending}
                  onClick={() => revoca.mutate(invito.id)}>Revoca invito</Button></td>
              </tr>)}
            </tbody>
          </Tabella>}
        </section>
      )}
    </>
  );
}
