import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatData, statiAttivitaCommessa, todayIso, type AggiornaAttivitaCommessaInput, type AttivitaCommessa as Attivita,
  type AttivitaCommessaInput, type StatoAttivitaCommessa,
} from '@suite/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { Button, Empty, ErrorBox, Field, Select, Tabella, fieldError } from '../ui';

const stati: Record<StatoAttivitaCommessa, string> = { da_fare: 'Da fare', in_corso: 'In corso', completata: 'Completata' };

export function AttivitaCommessa({ commessaId }: { commessaId: string }) {
  const chiave = ['commesse', commessaId, 'attivita'];
  const path = '/commesse/' + commessaId + '/attivita';
  const cache = useQueryClient();
  const elenco = useQuery({ queryKey: chiave, queryFn: () => api<Attivita[]>(path) });
  const [edita, setEdita] = useState<Attivita | 'nuova' | null>(null);
  const [filtro, setFiltro] = useState('tutte');
  const salva = useMutation({
    mutationFn: ({ id, body }: { id: string; body: AggiornaAttivitaCommessaInput }) =>
      api<Attivita>(path + '/' + id, { method: 'PATCH', body }),
    onSuccess: () => cache.invalidateQueries({ queryKey: chiave, exact: true }),
  });
  const rimuovi = useMutation({
    mutationFn: (id: string) => api<void>(path + '/' + id, { method: 'DELETE' }),
    onSuccess: () => cache.invalidateQueries({ queryKey: chiave, exact: true }),
  });
  const oggi = todayIso();
  const attivita = elenco.data ?? [];
  const completate = attivita.filter((a) => a.stato === 'completata').length;
  const visibili = attivita.filter((a) => filtro === 'tutte' || a.stato === filtro);
  const occupato = salva.isPending || rimuovi.isPending;

  return (
    <section className="card" id="attivita-commessa">
      <div className="card-row">
        <div>
          <h2>Attività</h2>
          {attivita.length > 0 && <p className="muted small" aria-live="polite">{completate} di {attivita.length} completate</p>}
        </div>
        {!edita && <Button disabled={!elenco.isSuccess || occupato} onClick={() => setEdita('nuova')}>Nuova attività</Button>}
      </div>
      <ErrorBox error={elenco.error ?? salva.error ?? rimuovi.error} />
      {elenco.isPending && <p>Caricamento attività…</p>}
      {edita && (
        <ModuloAttivita key={edita === 'nuova' ? edita : edita.id} path={path}
          attivita={edita === 'nuova' ? undefined : edita}
          chiudi={() => setEdita(null)}
          salvata={async () => {
            await cache.invalidateQueries({ queryKey: chiave, exact: true });
            setFiltro('tutte');
            setEdita(null);
          }} />
      )}
      {elenco.isSuccess && !edita && !attivita.length && <Empty title="Nessuna attività per questa commessa" />}
      {attivita.length > 0 && (
        <>
          <div className="inline-form spaziato">
            <Select label="Filtra attività" value={filtro} onChange={(e) => setFiltro(e.currentTarget.value)}>
              <option value="tutte">Tutte</option>
              {statiAttivitaCommessa.map((stato) => <option key={stato} value={stato}>{stati[stato]}</option>)}
            </Select>
          </div>
          {visibili.length === 0 ? <Empty title="Nessuna attività con questo stato" /> : (
            <Tabella>
              <thead><tr><th>Attività</th><th>Scadenza</th><th>Stato</th><th>Azioni</th></tr></thead>
              <tbody>
                {visibili.map((a) => {
                  const finita = a.stato === 'completata';
                  return (
                    <tr key={a.id}>
                      <td><strong>{a.titolo}</strong>{a.descrizione && <div className="small muted">{a.descrizione}</div>}</td>
                      <td>
                        {a.scadenza ? formatData(a.scadenza) : '—'}
                        {!finita && a.scadenza && a.scadenza < oggi && <> <span className="badge badge-warn">In ritardo</span></>}
                      </td>
                      <td><span className={finita ? 'badge badge-ok' : 'badge'}>{stati[a.stato]}</span></td>
                      <td>
                        <div className="page-actions">
                          <Button variant="secondary" disabled={occupato || !!edita}
                            onClick={() => salva.mutate({ id: a.id, body: { stato: finita ? 'da_fare' : 'completata' } })}>
                            {finita ? 'Riapri' : 'Completa'}
                          </Button>
                          <Button variant="ghost" disabled={occupato || !!edita} onClick={() => setEdita(a)}>Modifica</Button>
                          <Button variant="ghost" disabled={occupato || !!edita}
                            onClick={() => window.confirm('Eliminare questa attività?') && rimuovi.mutate(a.id)}>Elimina</Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Tabella>
          )}
        </>
      )}
    </section>
  );
}

function ModuloAttivita({ attivita, path, chiudi, salvata }: {
  attivita?: Attivita; path: string; chiudi: () => void; salvata: () => Promise<void>;
}) {
  const salva = useMutation({
    mutationFn: (body: AttivitaCommessaInput) => attivita
      ? api<Attivita>(path + '/' + attivita.id, { method: 'PATCH', body })
      : api<Attivita>(path, { body }),
    onSuccess: salvata,
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const stato = statiAttivitaCommessa.find((value) => value === form.get('stato'));
    if (!stato) return;
    salva.mutate({
      titolo: String(form.get('titolo') ?? ''),
      descrizione: String(form.get('descrizione') ?? '').trim() || null,
      scadenza: String(form.get('scadenza') ?? '') || null,
      stato,
    });
  }

  return (
    <form onSubmit={submit}>
      <div className="grid-2">
        <Field label="Titolo" name="titolo" required maxLength={160} defaultValue={attivita?.titolo ?? ''}
          error={fieldError(salva.error, 'titolo')} disabled={salva.isPending} />
        <Field label="Scadenza" name="scadenza" type="date" min="0001-01-01" max="9999-12-31"
          defaultValue={attivita?.scadenza ?? ''} error={fieldError(salva.error, 'scadenza')} disabled={salva.isPending} />
        <Select label="Stato" name="stato" defaultValue={attivita?.stato ?? 'da_fare'} disabled={salva.isPending}>
          {statiAttivitaCommessa.map((stato) => <option key={stato} value={stato}>{stati[stato]}</option>)}
        </Select>
      </div>
      <label className="field">
        <span className="field-label">Descrizione</span>
        <textarea name="descrizione" rows={3} maxLength={2000} defaultValue={attivita?.descrizione ?? ''} disabled={salva.isPending} />
      </label>
      <ErrorBox error={salva.error} />
      <div className="form-actions">
        <Button disabled={salva.isPending}>Salva attività</Button>
        <Button type="button" variant="ghost" disabled={salva.isPending} onClick={chiudi}>Annulla</Button>
      </div>
    </form>
  );
}
