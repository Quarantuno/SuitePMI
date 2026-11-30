import { useMutation } from '@tanstack/react-query';
import { nomiRuolo, puoAccedere, type AuthResponse, type Permesso } from '@suite/shared';
import { useRef, useState } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './auth';
import { Cassa } from './pages/Cassa';
import { Clienti } from './pages/Clienti';
import { Assenze } from './pages/Assenze';
import { ModificaPreventivo, Preventivi, PreventivoDettaglio } from './pages/Preventivi';
import { ContrattiLavoro } from './pages/ContrattiLavoro';
import { ContrattiCommessa } from './pages/ContrattiCommessa';
import { Paghe } from './pages/Paghe';
import { Presenze } from './pages/Presenze';
import { Personale } from './pages/Personale';
import { Commesse, CommessaDettaglio } from './pages/Commesse';
import { Crediti } from './pages/Crediti';
import { Fatture } from './pages/Fatture';
import { Impostazioni } from './pages/Impostazioni';
import { NuovoSollecito } from './pages/NuovoSollecito';
import { SollecitoDettaglio } from './pages/SollecitoDettaglio';
import { Solleciti } from './pages/Solleciti';
import { Accesso } from './pages/Accesso';
import { AccettaInvito } from './pages/AccettaInvito';
import { Team } from './pages/Team';
import { AttivitaTeam } from './pages/AttivitaTeam';
import { Button, ErrorBox } from './ui';

const sezioni: { titolo: string; voci: { to: string; nome: string; permesso: Permesso; end?: boolean }[] }[] = [
  {
    titolo: 'Finanza',
    voci: [
      { to: '/', permesso: 'finanza', nome: 'Crediti scaduti', end: true },
      { to: '/fatture', permesso: 'finanza', nome: 'Fatture' },
      { to: '/solleciti', permesso: 'finanza', nome: 'Solleciti' },
      { to: '/cassa', permesso: 'finanza', nome: 'Cassa' },
    ],
  },
  {
    titolo: 'Operatività',
    voci: [
      { to: '/preventivi', permesso: 'commerciale', nome: 'Preventivi' },
      { to: '/commesse', permesso: 'commerciale', nome: 'Commesse' },
      { to: '/personale', permesso: 'personale', nome: 'Personale' },
      { to: '/clienti', permesso: 'controparti', nome: 'Clienti e fornitori' },
    ],
  },
];

function Layout() {
  const { sessione, entra, esci } = useAuth();
  const navigate = useNavigate();
  const logout = useMutation({ mutationFn: esci });
  const cambiaAzienda = useMutation({
    mutationFn: (aziendaId: string) => api<AuthResponse>('/auth/azienda', { body: { aziendaId } }),
    onSuccess: (r) => {
      entra(r);
      navigate('/', { replace: true });
    },
  });
  const [menuAperto, setMenuAperto] = useState(false);
  const pulsanteMenu = useRef<HTMLButtonElement>(null);
  const contenuto = useRef<HTMLElement>(null);
  const azienda = sessione?.azienda.ragioneSociale ?? '';
  const puo = (permesso: Permesso) => !!sessione && puoAccedere(sessione.ruolo, permesso);

  function naviga() {
    if (menuAperto) contenuto.current?.focus();
    setMenuAperto(false);
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#contenuto">Salta al contenuto</a>
      <aside className="sidebar" onKeyDown={(event) => {
        if (event.key !== 'Escape' || !menuAperto) return;
        setMenuAperto(false);
        pulsanteMenu.current?.focus();
      }}>
        <div className="sidebar-top">
          <NavLink className="brand" to="/" end onClick={naviga}>
            <span className="brand-mark" aria-hidden>S</span>
            <span className="brand-name">SuitePMI</span>
          </NavLink>
          <button ref={pulsanteMenu} className="menu-toggle" type="button"
            aria-expanded={menuAperto} aria-controls="menu-principale" onClick={() => setMenuAperto((aperto) => !aperto)}>
            <span className="menu-glyph" aria-hidden />
            {menuAperto ? 'Chiudi menu' : 'Menu'}
          </button>
        </div>
        <div id="menu-principale" className="sidebar-menu" data-aperto={menuAperto}>
          <div className="workspace">
            <span className="workspace-iniziale" aria-hidden>{azienda.slice(0, 1).toLocaleUpperCase('it')}</span>
            <span className="workspace-nome">{azienda}</span>
          </div>
          {sessione && sessione.aziendeDisponibili.length > 1 && (
            <select className="workspace-select" aria-label="Azienda attiva" value={sessione.azienda.id}
              disabled={cambiaAzienda.isPending} onChange={(e) => cambiaAzienda.mutate(e.currentTarget.value)}>
              {sessione.aziendeDisponibili.map((a) => <option key={a.id} value={a.id}>{a.ragioneSociale}</option>)}
            </select>
          )}
          <ErrorBox error={cambiaAzienda.error} />
          <nav aria-label="Navigazione principale">
            {sezioni.map(({ titolo, voci }) => {
              const visibili = voci.filter(({ permesso }) => puo(permesso));
              return visibili.length > 0 && (
                <div className="nav-group" key={titolo}>
                  <div className="nav-caption">{titolo}</div>
                  {visibili.map(({ to, nome, end }) => (
                    <NavLink key={to} to={to} end={end} onClick={naviga}>{nome}</NavLink>
                  ))}
                </div>
              );
            })}
            {(puo('team') || puo('impostazioni')) && (
              <div className="nav-group nav-group-impostazioni">
                {puo('team') && <NavLink to="/team" onClick={naviga}>Team</NavLink>}
                {puo('impostazioni') && <NavLink to="/impostazioni" onClick={naviga}>Impostazioni</NavLink>}
              </div>
            )}
          </nav>
          <div className="sidebar-foot">
            <div className="sidebar-utente">
              <strong>{sessione?.utente.nome}</strong>
              <span>{sessione && nomiRuolo[sessione.ruolo]}</span>
            </div>
            <Button variant="ghost" disabled={logout.isPending} onClick={() => logout.mutate()}>Esci</Button>
          </div>
        </div>
      </aside>
      <main ref={contenuto} id="contenuto" className="content" tabIndex={-1}>
        <ErrorBox error={logout.error} />
        <Outlet />
      </main>
    </div>
  );
}

function Area({ permesso }: { permesso: Permesso }) {
  const { sessione } = useAuth();
  return sessione && puoAccedere(sessione.ruolo, permesso) ? <Outlet /> : <Navigate to="/" replace />;
}

function Inizio({ ruolo }: { ruolo: AuthResponse['ruolo'] }) {
  if (puoAccedere(ruolo, 'finanza')) return <Crediti />;
  if (puoAccedere(ruolo, 'personale')) return <Navigate to="/personale" replace />;
  if (puoAccedere(ruolo, 'commerciale')) return <Navigate to="/preventivi" replace />;
  return <Navigate to="/team" replace />;
}

export function App() {
  const { sessione, caricamento } = useAuth();
  if (caricamento) return <div className="loading">Caricamento…</div>;

  if (!sessione) {
    return (
      <Routes>
        <Route path="/invito" element={<AccettaInvito />} />
        <Route path="/accedi" element={<Accesso modo="login" />} />
        <Route path="/registrati" element={<Accesso modo="registrazione" />} />
        <Route path="*" element={<Navigate to="/accedi" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/invito" element={<AccettaInvito />} />
      <Route path="/registrati" element={<Navigate to={puoAccedere(sessione.ruolo, 'gestioneTeam') ? '/team' : '/'} replace />} />
      <Route path="/accedi" element={<Navigate to="/" replace />} />
      <Route element={<Layout />}>
        <Route index element={<Inizio ruolo={sessione.ruolo} />} />
        <Route element={<Area permesso="commerciale" />}>
          <Route path="preventivi" element={<Preventivi />} />
          <Route path="preventivi/nuovo" element={<ModificaPreventivo />} />
          <Route path="preventivi/:id" element={<PreventivoDettaglio />} />
          <Route path="preventivi/:id/modifica" element={<ModificaPreventivo />} />
          <Route path="preventivi/:id/duplica" element={<ModificaPreventivo duplica />} />
          <Route path="commesse" element={<Commesse />} />
          <Route path="commesse/:id" element={<CommessaDettaglio />} />
          <Route path="commesse/:id/contratti" element={<ContrattiCommessa />} />
        </Route>
        <Route element={<Area permesso="personale" />}>
          <Route path="personale" element={<Personale />} />
          <Route path="personale/presenze" element={<Presenze />} />
          <Route path="personale/paghe" element={<Paghe />} />
          <Route path="personale/assenze" element={<Assenze />} />
          <Route path="personale/:id/contratti" element={<ContrattiLavoro />} />
        </Route>
        <Route element={<Area permesso="finanza" />}>
          <Route path="fatture" element={<Fatture />} />
          <Route path="cassa" element={<Cassa />} />
          <Route path="solleciti" element={<Solleciti />} />
          <Route path="solleciti/nuovo" element={<NuovoSollecito />} />
          <Route path="solleciti/:id" element={<SollecitoDettaglio />} />
        </Route>
        <Route element={<Area permesso="controparti" />}>
          <Route path="clienti" element={<Clienti />} />
        </Route>
        <Route element={<Area permesso="team" />}>
          <Route path="team" element={<Team key={sessione.azienda.id} />} />
        </Route>
        <Route element={<Area permesso="gestioneTeam" />}>
          <Route path="team/attivita" element={<AttivitaTeam key={sessione.azienda.id} />} />
        </Route>
        <Route element={<Area permesso="impostazioni" />}>
          <Route path="impostazioni" element={<Impostazioni />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
