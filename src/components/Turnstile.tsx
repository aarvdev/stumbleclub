import { useEffect, useRef } from 'react';
import { useSession } from '../lib/session';

declare global {
  interface Window { turnstile?: { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id: string) => void; remove: (id: string) => void } }
}
let loader: Promise<void> | null = null;
function load() {
  if (window.turnstile) return Promise.resolve();
  loader ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true; s.onload = () => res(); s.onerror = () => rej(new Error('turnstile'));
    document.head.appendChild(s);
  });
  return loader;
}

/** Renders Cloudflare Turnstile when the deployment has it configured; otherwise renders nothing. */
export function Turnstile({ onToken, resetKey = 0 }: { onToken: (t: string | null) => void; resetKey?: number }) {
  const { config } = useSession();
  const el = useRef<HTMLDivElement>(null);
  const id = useRef<string | null>(null);
  const key = config?.turnstileSiteKey;
  useEffect(() => {
    if (!key || !el.current) return;
    let dead = false;
    load().then(() => {
      if (dead || !el.current || !window.turnstile) return;
      id.current = window.turnstile.render(el.current, {
        sitekey: key, theme: 'dark', appearance: 'interaction-only',
        callback: (t: string) => onToken(t), 'expired-callback': () => onToken(null), 'error-callback': () => onToken(null),
      });
    }).catch(() => onToken(null));
    return () => { dead = true; if (id.current && window.turnstile) window.turnstile.remove(id.current); id.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, resetKey]);
  if (!key) return null;
  return <div ref={el} className="min-h-[1px]" />;
}
export const useTurnstileRequired = () => !!useSession().config?.turnstileSiteKey;
