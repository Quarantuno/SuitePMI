import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthResponse } from '@suite/shared';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, getToken, setToken } from './api';

type Sessione = Omit<AuthResponse, 'token'>;

interface AuthState {
  sessione: Sessione | null;
  caricamento: boolean;
  entra: (r: AuthResponse) => void;
  esci: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [token, setTok] = useState(getToken);

  const me = useQuery({
    queryKey: ['me', token],
    queryFn: () => api<Sessione>('/auth/me'),
    enabled: !!token,
    retry: false,
    refetchOnWindowFocus: 'always',
  });

  const pulisci = useCallback(() => {
    setToken(null);
    setTok(null);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    const onLogout = () => pulisci();
    window.addEventListener('suite:logout', onLogout);
    return () => window.removeEventListener('suite:logout', onLogout);
  }, [pulisci]);

  const esci = useCallback(async () => {
    try {
      await api<void>('/auth/logout', { method: 'POST' });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
    pulisci();
  }, [pulisci]);

  const entra = useCallback(
    (r: AuthResponse) => {
      const { token: nuovoToken, ...dati } = r;
      qc.clear();
      qc.setQueryData(['me', nuovoToken], dati);
      setToken(nuovoToken);
      setTok(nuovoToken);
    },
    [qc],
  );

  const value: AuthState = {
    sessione: token ? (me.data ?? null) : null,
    caricamento: !!token && me.isPending,
    entra,
    esci,
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fuori da AuthProvider');
  return ctx;
}
