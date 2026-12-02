import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatData, parseEuroToCents, puoAccedere, statiCommessa, todayIso, type AggiornaCommessaInput, type Commessa, type CommessaInput, type Controparte, type FatturaCommessa, type StatoCommessa } from '@suite/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { CostiCommessa } from './CostiCommessa';
import { AttivitaCommessa } from './AttivitaCommessa';
import { Button, Empty, ErrorBox, Field, Money, PageHeader, Select } from '../ui';

const etichetteStato: Record<StatoCommessa, string> = {
  da_avviare: 'Da avviare',
  in_corso: 'In corso',
  completata: 'Completata',
};

function inRitardo(commessa: Commessa, oggi: string): boolean {
  return commessa.stato !== 'completata' && commessa.scadenza !== null && commessa.scadenza < oggi;
}

export function Commesse() {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [filtro, setFiltro] = useState('tutte');
  const oggi = todayIso();
  const elenco = useQuery({ queryKey: ['commesse'], queryFn: () => api<Commessa[]>('/commesse') });
  const clienti = useQuery({ queryKey: ['controparti'], queryFn: () => api<Controparte[]>('/controparti') });
  const visibili = elenco.data?.filter((commessa) => {
    if (filtro === 'ritardo') return inRitardo(commessa, oggi);
    if (filtro === 'aperte') return commessa.stato !== 'completata';
    return filtro === 'tutte' || commessa.stato === filtro;
  }) ?? [];
  const opzioni = clienti.data?.filter((cliente) => cliente.tipo !== 'fornitore') ?? [];
  const crea = useMutation({
    mutationFn: (form: FormData) => {
      const body: CommessaInput = {
        clienteId: String(form.get('clienteId') ?? ''),
        nome: String(form.get('nome') ?? ''),
        budgetCents: parseEuroToCents(String(form.get('budget') ?? '')),
        ricavoNettoCents: String(form.get('ricavo') ?? '').trim()
          ? parseEuroToCents(String(form.get('ricavo')))
          : null,
        scadenza: String(form.get('scadenza') ?? '') || null,
      };
      return api<Commessa>('/commesse', { body });
    },
    onSuccess: async (commessa) => {
      cache.setQueryData<Commessa[]>(['commesse'], (attuali) => [...(attuali ?? []), commessa]);
      await cache.invalidateQueries({ queryKey: ['commesse'] });
      navigate('/commesse/' + commessa.id);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    crea.mutate(new FormData(event.currentTarget));
  }

  return (
    <>
      <PageHeader title="Commesse" />
      <ErrorBox error={elenco.error ?? clienti.error ?? crea.error} />
      <section className="card">
        <h2>Nuova commessa</h2>
        {clienti.isPending && <p>Caricamento clienti…</p>}
        {clienti.isSuccess && opzioni.length === 0 && <p>Aggiungi prima un <Link to="/clienti">cliente</Link>.</p>}
        {opzioni.length > 0 && (
          <form className="inline-form" onSubmit={submit}>
            <Field label="Nome" name="nome" required maxLength={160} />
            <Select label="Cliente" name="clienteId" required defaultValue="">
              <option value="" disabled>Seleziona un cliente</option>
              {opzioni.map((cliente) => <option key={cliente.id} value={cliente.id}>{cliente.denominazione}</option>)}
            </Select>
            <Field label="Budget lordo (€)" name="budget" inputMode="decimal" required />
            <Field label="Ricavo previsto al netto IVA (€)" name="ricavo" inputMode="decimal" />
            <Field label="Scadenza" name="scadenza" type="date" />
            <Button disabled={crea.isPending}>{crea.isPending ? 'Creazione…' : 'Crea commessa'}</Button>
          </form>
        )}
      </section>
      {elenco.isPending && <p>Caricamento commesse…</p>}
      {elenco.data?.length === 0 && <Empty title="Nessuna commessa" />}
      {!!elenco.data?.length && (
        <section className="card table-wrap">
          <Select label="Filtra per stato" value={filtro} onChange={(event) => setFiltro(event.target.value)}>
            <option value="tutte">Tutte</option>
            <option value="aperte">Aperte</option>
            <option value="ritardo">In ritardo</option>
            {statiCommessa.map((stato) => <option key={stato} value={stato}>{etichetteStato[stato]}</option>)}
          </Select>
          {visibili.length === 0 ? <Empty title="Nessuna commessa corrisponde al filtro" /> : (
            <table>
              <thead><tr><th>Commessa</th><th>Cliente</th><th>Stato</th><th>Scadenza</th><th className="r">Budget lordo</th></tr></thead>
              <tbody>
                {visibili.map((commessa) => (
                  <tr key={commessa.id}>
                    <td><Link to={commessa.id}>{commessa.nome}</Link></td>
                    <td>{commessa.cliente.denominazione}</td>
                    <td>{etichetteStato[commessa.stato]}</td>
                    <td>{commessa.scadenza ? formatData(commessa.scadenza) : '—'}{inRitardo(commessa, oggi) ? ' · In ritardo' : ''}</td>
                    <td className="r"><Money cents={commessa.budgetCents} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}

export function CommessaDettaglio() {
  const { id } = useParams();
  const { sessione } = useAuth();
  const puoCollegareFatture = !!sessione && puoAccedere(sessione.ruolo, 'finanza');
  const cache = useQueryClient();
  const elenco = useQuery({ queryKey: ['commesse'], queryFn: () => api<Commessa[]>('/commesse') });
  const commessa = elenco.data?.find((item) => item.id === id);
  const documenti = useQuery({
    queryKey: ['commesse', id, 'fatture'],
    queryFn: () => api<{ collegate: FatturaCommessa[]; disponibili: FatturaCommessa[] }>('/commesse/' + id + '/fatture'),
    enabled: !!commessa,
  });
  const collega = useMutation({
    mutationFn: ({ fatturaId, collegata }: { fatturaId: string; collegata: boolean }) =>
      api<void>('/commesse/' + id + '/fatture/' + fatturaId, { method: 'PATCH', body: { collegata } }),
    onSettled: () => cache.invalidateQueries({ queryKey: ['commesse'] }),
  });

  if (elenco.isPending) return <p>Caricamento commessa…</p>;
  if (elenco.error) return <ErrorBox error={elenco.error} />;
  if (!commessa) return <Empty title="Commessa non trovata"><Link to="/commesse">Torna alle commesse</Link></Empty>;

  const collegate = documenti.data?.collegate ?? [];
  const disponibili = documenti.data?.disponibili ?? [];
  const metriche = [
    { nome: 'Budget lordo', cents: commessa.budgetCents },
    { nome: 'Fatturato lordo', cents: collegate.reduce((tot, f) => tot + f.fatturatoCents, 0) },
    { nome: 'Incassato', cents: collegate.reduce((tot, f) => tot + f.incassatoCents, 0) },
    { nome: 'Residuo da incassare', cents: collegate.reduce((tot, f) => tot + f.residuoCents, 0) },
  ];

  function abbina(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    collega.mutate({ fatturaId: String(new FormData(event.currentTarget).get('fatturaId')), collegata: true });
  }

  return (
    <>
      <PageHeader title={commessa.nome} subtitle={[
        commessa.cliente.denominazione,
        etichetteStato[commessa.stato],
        commessa.scadenza && 'Scadenza ' + formatData(commessa.scadenza),
        inRitardo(commessa, todayIso()) && 'In ritardo',
      ].filter(Boolean).join(' · ')} actions={
        <><Link to={'/commesse/' + commessa.id + '/contratti'}>Contratti</Link><Link to="/commesse">Tutte le commesse</Link></>
      } />
      <ModificaCommessa key={commessa.id} commessa={commessa} />
      <ErrorBox error={documenti.error ?? collega.error} />
      {documenti.isPending && <p>Caricamento fatture…</p>}
      {documenti.data && (
        <>
          <section className="kpis">
            {metriche.map(({ nome, cents }) => (
              <div className="kpi" key={nome}>
                <div className="kpi-label">{nome}</div>
                <div className="kpi-value"><Money cents={cents} /></div>
              </div>
            ))}
          </section>
          <section className="card">
            <h2>Fatture collegate</h2>
            {puoCollegareFatture && (disponibili.length > 0 ? (
              <form className="inline-form" onSubmit={abbina}>
                <Select label="Fattura da collegare" name="fatturaId" required defaultValue="">
                  <option value="" disabled>Seleziona una fattura</option>
                  {disponibili.map((f) => <option key={f.id} value={f.id}>{f.numero} · {formatData(f.dataEmissione)}</option>)}
                </Select>
                <Button disabled={collega.isPending}>Collega</Button>
              </form>
            ) : <p className="muted">Nessuna fattura attiva disponibile per questo cliente.</p>)}
            {collegate.length === 0 ? <Empty title="Nessuna fattura collegata" /> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Fattura</th><th className="r">Totale</th><th className="r">Incassato</th><th className="r">Stornato</th><th className="r">Residuo</th>{puoCollegareFatture && <th>Azioni</th>}</tr></thead>
                  <tbody>
                    {collegate.map((f) => (
                      <tr key={f.id}>
                        <td>{f.numero} · {formatData(f.dataEmissione)}</td>
                        <td className="r"><Money cents={f.fatturatoCents} /></td>
                        <td className="r"><Money cents={f.incassatoCents} /></td>
                        <td className="r"><Money cents={f.stornatoCents} /></td>
                        <td className="r"><Money cents={f.residuoCents} /></td>
                        {puoCollegareFatture && <td><Button variant="ghost" disabled={collega.isPending} onClick={() => collega.mutate({ fatturaId: f.id, collegata: false })}>Scollega</Button></td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
      <AttivitaCommessa key={'attivita-' + commessa.id} commessaId={commessa.id} />
      <CostiCommessa key={commessa.id} commessaId={commessa.id} ricavoNettoCents={commessa.ricavoNettoCents} />
    </>
  );
}


function ModificaCommessa({ commessa }: { commessa: Commessa }) {
  const [aperto, setAperto] = useState(false);
  const cache = useQueryClient();
  const salva = useMutation({
    mutationFn: (form: FormData) => {
      const body: AggiornaCommessaInput = {
        nome: String(form.get('nome') ?? ''),
        budgetCents: parseEuroToCents(String(form.get('budget') ?? '')),
        stato: statiCommessa.find((stato) => stato === form.get('stato')),
        ricavoNettoCents: String(form.get('ricavo') ?? '').trim()
          ? parseEuroToCents(String(form.get('ricavo')))
          : null,
        scadenza: String(form.get('scadenza') ?? '') || null,
      };
      return api<void>('/commesse/' + commessa.id, { method: 'PATCH', body });
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ['commesse'], exact: true });
      setAperto(false);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    salva.mutate(new FormData(event.currentTarget));
  }

  if (!aperto) {
    return <Button variant="secondary" onClick={() => setAperto(true)}>Modifica commessa</Button>;
  }

  return (
    <section className="card">
      <h2>Modifica commessa</h2>
      <ErrorBox error={salva.error} />
      <form className="inline-form" onSubmit={submit}>
        <Field label="Nome" name="nome" defaultValue={commessa.nome} required maxLength={160} />
        <Field label="Budget lordo (€)" name="budget" defaultValue={(commessa.budgetCents / 100).toFixed(2).replace('.', ',')} inputMode="decimal" required />
        <Select label="Stato" name="stato" defaultValue={commessa.stato}>
          {statiCommessa.map((stato) => <option key={stato} value={stato}>{etichetteStato[stato]}</option>)}
        </Select>
        <Field label="Ricavo previsto al netto IVA (€)" name="ricavo" inputMode="decimal"
          defaultValue={commessa.ricavoNettoCents === null ? '' : (commessa.ricavoNettoCents / 100).toFixed(2).replace('.', ',')} />
        <Field label="Scadenza" name="scadenza" type="date" defaultValue={commessa.scadenza ?? ''} />
        <Button disabled={salva.isPending}>Salva</Button>
        <Button variant="ghost" type="button" disabled={salva.isPending} onClick={() => {
          salva.reset();
          setAperto(false);
        }}>Annulla</Button>
      </form>
    </section>
  );
}
