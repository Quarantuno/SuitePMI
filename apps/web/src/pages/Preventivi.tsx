import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  avvisoValiditaPreventivo, copiaDatiPreventivo, formatBps, formatData, parseEuroToCents, preventivoDaRicontattare, totaliPreventivo,
  type AvvisoValiditaPreventivo, type Controparte, type EsitoPreventivoInput, type Preventivo, type PreventivoInput,
  type PreventivoSintesi, type RicontattoPreventivoInput, type StatoPreventivo, type VocePreventivo,
} from '@suite/shared';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, scarica } from '../api';
import { Button, Empty, ErrorBox, Field, Money, PageHeader, Select, Tabella } from '../ui';

const stati: Record<StatoPreventivo, string> = {
  bozza: 'Bozza', inviato: 'Inviato', accettato: 'Accettato', rifiutato: 'Rifiutato',
};

const dataItaliana = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', dateStyle: 'short' });
const avvisi: Record<AvvisoValiditaPreventivo, string> = { in_scadenza: 'In scadenza', scaduto: 'Scaduto' };

function AvvisoValidita({ avviso }: { avviso: AvvisoValiditaPreventivo | null }) {
  if (!avviso) return null;
  return <span className={avviso === 'scaduto' ? 'badge badge-warn' : 'badge badge-info'}>{avvisi[avviso]}</span>;
}

export function Preventivi() {
  const [stato, setStato] = useState('tutti');
  const [cerca, setCerca] = useState('');
  const elenco = useQuery({ queryKey: ['preventivi'], queryFn: () => api<PreventivoSintesi[]>('/preventivi') });
  const oggi = dataItaliana.format(new Date());
  const testo = cerca.trim().toLocaleLowerCase('it');
  const visibili = (elenco.data ?? []).map((p) => ({
    p, avviso: avvisoValiditaPreventivo(p, oggi), daRicontattare: preventivoDaRicontattare(p, oggi),
  })).filter(({ p, avviso, daRicontattare }) =>
    (stato === 'tutti' || p.stato === stato || avviso === stato || (stato === 'da_ricontattare' && daRicontattare)) &&
    [p.titolo, p.cliente.denominazione].some((valore) => valore.toLocaleLowerCase('it').includes(testo)),
  );
  if (stato === 'da_ricontattare') {
    visibili.sort((a, b) => (a.p.ricontattaIl ?? '').localeCompare(b.p.ricontattaIl ?? ''));
  } else if (stato === 'in_scadenza' || stato === 'scaduto') {
    visibili.sort((a, b) => (a.p.validoFino ?? '').localeCompare(b.p.validoFino ?? ''));
  }

  return (
    <>
      <PageHeader title="Preventivi" actions={<Link to="/preventivi/nuovo" className="btn btn-primary">Nuovo preventivo</Link>} />
      <ErrorBox error={elenco.error} />
      {elenco.isPending && <p>Caricamento preventivi…</p>}
      {elenco.data?.length === 0 && <Empty title="Nessun preventivo" />}
      {!!elenco.data?.length && (
        <section className="card">
          <div className="inline-form spaziato">
            <Field label="Cerca per titolo o cliente" type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} />
            <Select label="Stato o scadenza" value={stato} onChange={(e) => setStato(e.target.value)}>
              <option value="tutti">Tutti</option>
              {Object.entries(stati).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              <optgroup label="Preventivi inviati">
                <option value="in_scadenza">In scadenza entro 7 giorni</option>
                <option value="scaduto">Scaduti</option>
                <option value="da_ricontattare">Da ricontattare</option>
              </optgroup>
            </Select>
          </div>
          {visibili.length === 0 ? <Empty title="Nessun preventivo per i filtri selezionati" /> : (
            <Tabella>
              <thead><tr><th>Preventivo</th><th>Cliente</th><th>Data</th><th>Valido fino al</th><th>Ricontatto</th><th>Stato</th><th className="r">Totale</th></tr></thead>
              <tbody>
                {visibili.map(({ p, avviso, daRicontattare }) => (
                  <tr key={p.id}>
                    <td><Link to={p.id}>{p.titolo}</Link></td>
                    <td>{p.cliente.denominazione}</td>
                    <td>{formatData(p.data)}</td>
                    <td>{p.validoFino ? formatData(p.validoFino) : '—'} <AvvisoValidita avviso={avviso} /></td>
                    <td>
                      {p.stato === 'inviato' && p.ricontattaIl ? formatData(p.ricontattaIl) : '—'}
                      {daRicontattare && <> <span className="badge badge-warn">Da ricontattare</span></>}
                    </td>
                    <td><span className="badge">{stati[p.stato]}</span></td>
                    <td className="r"><Money cents={p.totaleCents} strong /></td>
                  </tr>
                ))}
              </tbody>
            </Tabella>
          )}
        </section>
      )}
    </>
  );
}

export function PreventivoDettaglio() {
  const { id = '' } = useParams();
  const cache = useQueryClient();
  const query = useQuery({ queryKey: ['preventivi', id], queryFn: () => api<Preventivo>('/preventivi/' + id) });
  const cambia = useMutation({
    mutationFn: (stato: EsitoPreventivoInput['stato']) =>
      api<Preventivo>('/preventivi/' + id + '/stato', { method: 'PATCH', body: { stato } }),
    onSuccess: async (p) => {
      cache.setQueryData(['preventivi', id], p);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['preventivi'], exact: true }),
        cache.invalidateQueries({ queryKey: ['commesse'], exact: true }),
      ]);
    },
  });
  const pdf = useMutation({ mutationFn: () => scarica('/preventivi/' + id + '/pdf') });
  const p = query.data;
  const totali = p && totaliPreventivo(p.voci);
  const avviso = p ? avvisoValiditaPreventivo(p, dataItaliana.format(new Date())) : null;

  return (
    <>
      <PageHeader title={p?.titolo ?? 'Preventivo'} subtitle={p?.cliente.denominazione}
        actions={<Link to="/preventivi">Tutti i preventivi</Link>} />
      <ErrorBox error={query.error ?? cambia.error ?? pdf.error} />
      {query.isPending && <p>Caricamento preventivo…</p>}
      {p && totali && (
        <section className="card">
          <div className="card-row">
            <div>
              <span className="badge">{stati[p.stato]}</span> <AvvisoValidita avviso={avviso} />
              <p className="muted small">{formatData(p.data)}{p.validoFino && ' · Valido fino al ' + formatData(p.validoFino)}</p>
            </div>
            <div className="page-actions">
              <Button variant="secondary" disabled={pdf.isPending} onClick={() => pdf.mutate()}>Scarica PDF</Button>
              <Link className="btn btn-secondary" to="duplica">Duplica in bozza</Link>
              {p.stato === 'bozza' && (
                <>
                  <Link className="btn btn-secondary" to="modifica">Modifica bozza</Link>
                  <Button disabled={cambia.isPending} onClick={() => cambia.mutate('inviato')}>Segna come inviato</Button>
                </>
              )}
              {p.stato === 'inviato' && (
                <>
                  <Button variant="secondary" disabled={cambia.isPending} onClick={() => cambia.mutate('rifiutato')}>Segna come rifiutato</Button>
                  <Button disabled={cambia.isPending} onClick={() => cambia.mutate('accettato')}>Accetta e crea commessa</Button>
                </>
              )}
              {p.commessaId && <Link className="btn btn-primary" to={'/commesse/' + p.commessaId}>Apri commessa</Link>}
            </div>
          </div>
          <Tabella>
            <thead><tr><th>Voce</th><th className="r">Quantità</th><th className="r">Prezzo unitario</th><th className="r">IVA</th><th className="r">Imponibile</th></tr></thead>
            <tbody>
              {p.voci.map((voce, i) => (
                <tr key={i}>
                  <td>{voce.descrizione}</td>
                  <td className="r num">{voce.quantita}</td>
                  <td className="r"><Money cents={voce.prezzoCents} /></td>
                  <td className="r num">{formatBps(voce.ivaBps)}</td>
                  <td className="r"><Money cents={voce.prezzoCents * voce.quantita} /></td>
                </tr>
              ))}
            </tbody>
          </Tabella>
          <dl className="totali-preventivo">
            <dt>Imponibile</dt><dd><Money cents={totali.imponibileCents} /></dd>
            <dt>IVA</dt><dd><Money cents={totali.ivaCents} /></dd>
            <dt>Totale</dt><dd><Money cents={totali.totaleCents} strong /></dd>
          </dl>
          {p.note && <p className="letter-body">{p.note}</p>}
        </section>
      )}
      {p && (p.stato === 'inviato' || p.ricontattaIl || p.notaRicontatto) && (
        <RicontattoPreventivo key={p.id} preventivo={p} />
      )}
    </>
  );
}

function RicontattoPreventivo({ preventivo }: { preventivo: Preventivo }) {
  const cache = useQueryClient();
  const salva = useMutation({
    mutationFn: (body: RicontattoPreventivoInput) =>
      api<Preventivo>('/preventivi/' + preventivo.id + '/ricontatto', { method: 'PUT', body }),
    onSuccess: async (p) => {
      cache.setQueryData(['preventivi', p.id], p);
      await cache.invalidateQueries({ queryKey: ['preventivi'], exact: true });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    salva.mutate({
      ricontattaIl: String(form.get('ricontattaIl') ?? '') || null,
      notaRicontatto: String(form.get('notaRicontatto') ?? '').trim() || null,
    });
  }

  return (
    <section className="card">
      <h2>Ricontatto</h2>
      {preventivo.stato === 'inviato' ? (
        <form onSubmit={submit} onChange={() => { if (salva.isSuccess || salva.isError) salva.reset(); }}>
          <div className="grid-2">
            <Field label="Data di ricontatto" type="date" name="ricontattaIl" min={preventivo.data} max="9999-12-31"
              defaultValue={preventivo.ricontattaIl ?? ''} disabled={salva.isPending} />
            <label className="field">
              <span className="field-label">Nota interna</span>
              <textarea name="notaRicontatto" rows={3} maxLength={1000} defaultValue={preventivo.notaRicontatto ?? ''}
                disabled={salva.isPending} />
            </label>
          </div>
          <ErrorBox error={salva.error} />
          <div className="form-actions">
            {salva.isSuccess && <span role="status">Ricontatto salvato</span>}
            <Button variant="secondary" disabled={salva.isPending}>Salva ricontatto</Button>
          </div>
        </form>
      ) : (
        <>
          {preventivo.ricontattaIl && <p>Data di ricontatto {formatData(preventivo.ricontattaIl)}</p>}
          {preventivo.notaRicontatto && <p className="letter-body">{preventivo.notaRicontatto}</p>}
        </>
      )}
    </section>
  );
}

export function ModificaPreventivo({ duplica = false }: { duplica?: boolean }) {
  const { id = '' } = useParams();
  const dettaglio = useQuery({ queryKey: ['preventivi', id], queryFn: () => api<Preventivo>('/preventivi/' + id), enabled: !!id });
  const clienti = useQuery({ queryKey: ['controparti'], queryFn: () => api<Controparte[]>('/controparti') });
  const opzioni = clienti.data?.filter((cliente) => cliente.tipo !== 'fornitore') ?? [];
  const p = dettaglio.data;
  const idBozza = duplica ? undefined : p?.id;
  const oggi = dataItaliana.format(new Date());
  const dati = p && duplica ? copiaDatiPreventivo(p, oggi) : p;

  return (
    <>
      <PageHeader title={duplica ? 'Duplica preventivo' : id ? 'Modifica preventivo' : 'Nuovo preventivo'}
        subtitle={duplica ? p?.titolo : undefined}
        actions={<Link to={id ? '/preventivi/' + id : '/preventivi'}>Annulla</Link>} />
      <ErrorBox error={dettaglio.error ?? clienti.error} />
      {clienti.isPending || (id && dettaglio.isPending) ? <p>Caricamento…</p> : null}
      {clienti.isSuccess && opzioni.length === 0 && (
        <Empty title="Serve un cliente per creare un preventivo"><Link to="/clienti">Vai a Clienti e fornitori</Link></Empty>
      )}
      {p && !duplica && p.stato !== 'bozza' ? <Empty title="Il preventivo è già stato inviato" /> : (
        (!!opzioni.length && (!id || p)) && <ModuloPreventivo key={(duplica ? 'duplica:' : '') + id}
          dati={dati} idBozza={idBozza} clienti={opzioni} oggi={oggi} />
      )}
    </>
  );
}

type RigaModulo = { id: number; descrizione: string; quantita: string; prezzo: string; iva: string };

function ModuloPreventivo({ dati, idBozza, clienti, oggi }: {
  dati?: PreventivoInput; idBozza?: string; clienti: Controparte[]; oggi: string;
}) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [voci, setVoci] = useState<RigaModulo[]>(() => dati?.voci.map((v, id) => ({
    id, descrizione: v.descrizione, quantita: String(v.quantita),
    prezzo: (v.prezzoCents / 100).toFixed(2).replace('.', ','), iva: String(v.ivaBps / 100).replace('.', ','),
  })) ?? [{ id: 0, descrizione: '', quantita: '1', prezzo: '', iva: '22' }]);
  const prossimoId = useRef(voci.length);

  function aggiornaVoce(id: number, campo: 'descrizione' | 'quantita' | 'prezzo' | 'iva', valore: string) {
    setVoci((correnti) => correnti.map((voce) => voce.id === id ? { ...voce, [campo]: valore } : voce));
  }

  const salva = useMutation({
    mutationFn: (form: FormData) => {
      const righe: VocePreventivo[] = voci.map((v) => ({
        descrizione: v.descrizione,
        quantita: Number(v.quantita),
        prezzoCents: parseEuroToCents(v.prezzo),
        ivaBps: parseEuroToCents(v.iva),
      }));
      const body: PreventivoInput = {
        clienteId: String(form.get('clienteId') ?? ''),
        titolo: String(form.get('titolo') ?? ''),
        data: String(form.get('data') ?? ''),
        validoFino: String(form.get('validoFino') ?? '') || null,
        note: String(form.get('note') ?? '').trim() || null,
        voci: righe,
      };
      return idBozza
        ? api<Preventivo>('/preventivi/' + idBozza, { method: 'PUT', body })
        : api<Preventivo>('/preventivi', { body });
    },
    onSuccess: async (p) => {
      cache.setQueryData(['preventivi', p.id], p);
      await cache.invalidateQueries({ queryKey: ['preventivi'], exact: true });
      navigate('/preventivi/' + p.id);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    salva.mutate(new FormData(event.currentTarget));
  }

  return (
    <form className="card" onSubmit={submit}>
      <div className="grid-2">
        <Field label="Titolo" name="titolo" maxLength={160} defaultValue={dati?.titolo} required />
        <Select label="Cliente" name="clienteId" required defaultValue={clienti.some((c) => c.id === dati?.clienteId) ? dati?.clienteId : ''}>
          <option value="" disabled>Seleziona un cliente</option>
          {clienti.map((cliente) => <option key={cliente.id} value={cliente.id}>{cliente.denominazione}</option>)}
        </Select>
        <Field label="Data del preventivo" name="data" type="date" defaultValue={dati?.data ?? oggi} required />
        <Field label="Valido fino al" name="validoFino" type="date" defaultValue={dati?.validoFino ?? ''} />
      </div>
      {voci.map((voce) => (
        <fieldset key={voce.id} className="voce-preventivo">
          <legend>Voce</legend>
          <div className="grid-4">
            <Field label="Descrizione" value={voce.descrizione} onChange={(e) => aggiornaVoce(voce.id, 'descrizione', e.target.value)} maxLength={240} required />
            <Field label="Quantità" type="number" min={1} max={1000} value={voce.quantita} onChange={(e) => aggiornaVoce(voce.id, 'quantita', e.target.value)} required />
            <Field label="Prezzo unitario (€)" inputMode="decimal" value={voce.prezzo} onChange={(e) => aggiornaVoce(voce.id, 'prezzo', e.target.value)} required />
            <Field label="IVA (%)" inputMode="decimal" value={voce.iva} onChange={(e) => aggiornaVoce(voce.id, 'iva', e.target.value)} required />
          </div>
          {voci.length > 1 && <Button type="button" variant="ghost" onClick={() => setVoci(voci.filter((v) => v.id !== voce.id))}>Rimuovi voce</Button>}
        </fieldset>
      ))}
      <Button type="button" variant="secondary" disabled={voci.length >= 100}
        onClick={() => setVoci([...voci, { id: prossimoId.current++, descrizione: '', quantita: '1', prezzo: '', iva: '22' }])}>Aggiungi voce</Button>
      <label className="field note-preventivo">
        <span className="field-label">Note</span>
        <textarea name="note" defaultValue={dati?.note ?? ''} maxLength={2000} rows={3} />
      </label>
      <ErrorBox error={salva.error} />
      <div className="form-actions"><Button disabled={salva.isPending}>{salva.isPending ? 'Salvataggio…' : 'Salva bozza'}</Button></div>
    </form>
  );
}
