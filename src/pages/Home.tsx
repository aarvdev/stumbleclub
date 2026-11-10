import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Flag, Plus } from 'lucide-react';
import { api, ApiErr, type Discovery } from '../lib/api';
import { useSeo } from '../lib/hooks';
import { Page } from '../components/Layout';

export default function Home() {
  useSeo(undefined, 'One button. A random corner of the internet.');
  const [current, setCurrent] = useState<Discovery | null>(null);
  const [nextSite, setNextSite] = useState<Discovery | null>(null);
  const [loading, setLoading] = useState(false);
  const [stumbleErr, setStumbleErr] = useState<string | null>(null);
  const [reported, setReported] = useState(false);
  const fetchingRef = useRef(false);

  const [urlInput, setUrlInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const prefetch = useCallback(async (excludeId?: number) => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      const q = excludeId ? `?peek=1&exclude=${excludeId}` : '?peek=1';
      const r = await api<{ item: Discovery }>(`/api/v1/discoveries/random${q}`);
      setNextSite(r.item);
    } catch {
      // Will retry on demand if clicked
    } finally {
      fetchingRef.current = false;
    }
  }, []);

  useEffect(() => {
    prefetch();
  }, [prefetch]);

  const stumble = async () => {
    setStumbleErr(null);
    setReported(false);

    if (nextSite) {
      const chosen = nextSite;
      window.open(chosen.url, '_blank', 'noopener,noreferrer');
      setCurrent(chosen);
      setNextSite(null);
      api(`/api/v1/discoveries/${chosen.id}/open`, { body: {} }).catch(() => {});
      prefetch(chosen.id);
      return;
    }

    // Fallback if clicked before initial prefetch finished
    setLoading(true);
    const win = window.open('about:blank', '_blank');
    try {
      const q = current ? `?exclude=${current.id}` : '';
      const r = await api<{ item: Discovery }>(`/api/v1/discoveries/random${q}`);
      if (win) {
        try { win.opener = null; } catch { /* ignore */ }
        win.location.href = r.item.url;
      } else {
        window.open(r.item.url, '_blank', 'noopener,noreferrer');
      }
      setCurrent(r.item);
      prefetch(r.item.id);
    } catch (e) {
      if (win) win.close();
      setStumbleErr((e as ApiErr).message || 'Could not load a site. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const reportCurrent = async () => {
    if (!current || reported) return;
    setReported(true);
    try {
      await api('/api/v1/reports', { body: { targetType: 'discovery', targetId: current.id, reason: 'broken' } });
    } catch {
      // Keep UI quiet
    }
  };

  const submitSite = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw || submitting) return;
    setSubmitting(true);
    setSubmitMsg(null);
    try {
      const r = await api<{ message: string }>('/api/v1/discoveries', { body: { url: raw } });
      setSubmitMsg({ ok: true, text: r.message || "It's live! Thanks." });
      setUrlInput('');
    } catch (err) {
      setSubmitMsg({ ok: false, text: (err as ApiErr).message || "That site didn't load" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="relative overflow-hidden">
      <div className="absolute inset-0 survey survey-fade opacity-50 pointer-events-none" aria-hidden />
      <Page className="relative py-10 sm:py-16 md:py-20">
        <div className="space-y-8 sm:space-y-10">
          {/* Title & Tagline */}
          <div>
            <h1 className="display text-[clamp(2.75rem,12vw,5.5rem)] uppercase tracking-tight">
              STUMBLE <span className="text-acid">CLUB</span>
            </h1>
            <p className="mt-3 text-base sm:text-xl text-paper/85">
              One button. A random corner of the internet.
            </p>
          </div>

          {/* Current site (shown after first tap) + Main Action Button */}
          {current ? (
            <div className="corner border border-line bg-surface/90 p-5 sm:p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="mono-label truncate">{current.domain}</p>
                  <h2 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold leading-tight tracking-tight break-words">
                    <a href={current.url} target="_blank" rel="noopener noreferrer" className="link-u inline-flex items-baseline gap-1.5">
                      <span>{current.title}</span>
                      <ArrowUpRight size={18} className="shrink-0 text-acid translate-y-0.5" />
                    </a>
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={reportCurrent}
                  disabled={reported}
                  aria-label="Report broken or bad site"
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 font-mono text-[11px] uppercase tracking-wider text-mute hover:text-warn disabled:opacity-50"
                >
                  <Flag size={13} />
                  <span>{reported ? 'Reported' : 'Report'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={stumble}
                disabled={loading}
                className="btn-acid w-full min-h-[56px] flex items-center justify-center gap-3 px-6 py-4 text-sm sm:text-base disabled:opacity-60"
              >
                <span>{loading ? 'Finding...' : 'Next'}</span>
                <ArrowRight size={20} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={stumble}
              disabled={loading}
              className="btn-acid w-full min-h-[64px] flex items-center justify-center gap-3 px-7 py-5 text-base sm:text-lg disabled:opacity-60"
            >
              <span>{loading ? 'Finding...' : 'Take me somewhere'}</span>
              <ArrowRight size={22} />
            </button>
          )}

          {stumbleErr && (
            <p role="alert" className="font-mono text-xs text-warn">{stumbleErr}</p>
          )}

          {/* Small Add a site box */}
          <div className="border-t border-line pt-8">
            <form onSubmit={submitSite} className="space-y-3">
              <label htmlFor="add-site-url" className="mono-label block">Add a site</label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  id="add-site-url"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={urlInput}
                  onChange={e => setUrlInput(e.target.value)}
                  placeholder="https://example.com"
                  required
                  className="field flex-1 min-h-[48px] font-mono text-sm bg-ink/80"
                />
                <button
                  type="submit"
                  disabled={submitting || !urlInput.trim()}
                  className="btn-ghost min-h-[48px] px-5 py-3 text-xs inline-flex items-center justify-center gap-2 hover:bg-acid hover:text-ink hover:border-acid disabled:opacity-50"
                >
                  <Plus size={15} />
                  <span>{submitting ? 'Checking...' : 'Add'}</span>
                </button>
              </div>
              {submitMsg && (
                <p role="status" className={`font-mono text-xs ${submitMsg.ok ? 'text-acid' : 'text-warn'}`}>
                  {submitMsg.text}
                </p>
              )}
            </form>
          </div>
        </div>
      </Page>
    </section>
  );
}
