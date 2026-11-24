import { useInfiniteQuery } from '@tanstack/react-query';
import { nomiRuolo, type AttivitaTeam as EventoTeam, type PaginaAttivitaTeam, type TipoAttivitaTeam } from '@suite/shared';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Button, Empty, ErrorBox, PageHeader, Tabella } from '../ui';

const eventi: Record<TipoAttivitaTeam, string> = {
  invito_generato: 'Invito generato',
  invito_revocato: 'Invito revocato',
  invito_accettato: 'Invito accettato',
  ruolo_modificato: 'Ruolo modificato',
  accesso_revocato: 'Accesso revocato',
};

const dataOra = new Intl.DateTimeFormat('it-IT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Rome' });

function ruoloEvento(evento: EventoTeam): string {
  const precedente = evento.ruoloPrecedente && nomiRuolo[evento.ruoloPrecedente];
  const nuovo = evento.ruoloNuovo && nomiRuolo[evento.ruoloNuovo];
  return precedente && nuovo ? precedente + ' → ' + nuovo : (nuovo ?? precedente ?? '—');
}

export function AttivitaTeam() {
  const storico = useInfiniteQuery({
    queryKey: ['team', 'attivita'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<PaginaAttivitaTeam>('/team/attivita' + (pageParam ? '?prima=' + pageParam : '')),
    getNextPageParam: (pagina) => pagina.prossimo,
    staleTime: 0,
  });
  const righe = storico.data?.pages.flatMap((pagina) => pagina.eventi) ?? [];

  return (
    <>
      <PageHeader title="Attività del team" actions={<Link to="/team">Torna al team</Link>} />
      <ErrorBox error={storico.error} />
      {storico.isPending && <p>Caricamento attività…</p>}
      {storico.isSuccess && righe.length === 0 && <Empty title="Nessuna attività registrata" />}
      {righe.length > 0 && (
        <section className="card">
          <Tabella>
            <thead><tr><th>Data e ora</th><th>Attività</th><th>Eseguita da</th><th>Account interessato</th><th>Ruolo</th></tr></thead>
            <tbody>
              {righe.map((evento) => (
                <tr key={evento.id}>
                  <td><time dateTime={evento.quando}>{dataOra.format(new Date(evento.quando))}</time></td>
                  <td>{eventi[evento.tipo]}</td>
                  <td>{evento.attoreEmail}</td>
                  <td>{evento.destinatarioEmail}</td>
                  <td>{ruoloEvento(evento)}</td>
                </tr>
              ))}
            </tbody>
          </Tabella>
          {storico.hasNextPage && (
            <div className="form-actions">
              <Button variant="secondary" disabled={storico.isFetching} onClick={() => void storico.fetchNextPage()}>
                {storico.isFetchingNextPage ? 'Caricamento…' : 'Carica attività precedenti'}
              </Button>
            </div>
          )}
        </section>
      )}
    </>
  );
}
