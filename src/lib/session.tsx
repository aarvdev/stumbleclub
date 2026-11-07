import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type Me } from './api';

interface Config { turnstileSiteKey: string | null; uploads: boolean }
interface SessionCtx { me: Me | null; config: Config | null; refresh: () => Promise<void>; error: string | null; toast: (msg: string) => void; toastMsg: string | null }
const Ctx = createContext<SessionCtx>({ me: null, config: null, refresh: async () => {}, error: null, toast: () => {}, toastMsg: null });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toastMsg, setToast] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try { setMe(await api<Me>('/api/v1/session')); setError(null); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => {
    refresh();
    api<Config>('/api/v1/config').then(setConfig).catch(() => setConfig({ turnstileSiteKey: null, uploads: false }));
    // Privacy-friendly visit + referral attribution: no ids, only the referral code and referring host.
    const params = new URLSearchParams(location.search);
    const ref = params.get('r');
    const k = 'sc_visit_' + new Date().toISOString().slice(0, 10);
    try {
      if (!sessionStorage.getItem(k) || ref) {
        sessionStorage.setItem(k, '1');
        api('/api/v1/events/visit', { body: { ref, referrer: document.referrer } }).catch(() => {});
      }
    } catch { /* storage blocked */ }
    if (ref) { params.delete('r'); history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash); }
  }, [refresh]);
  const toast = useCallback((m: string) => { setToast(m); window.setTimeout(() => setToast(t => (t === m ? null : t)), 2600); }, []);
  return <Ctx.Provider value={{ me, config, refresh, error, toast, toastMsg }}>{children}</Ctx.Provider>;
}
export const useSession = () => useContext(Ctx);
