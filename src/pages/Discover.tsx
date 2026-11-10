import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, Info } from 'lucide-react';
import { api, ApiErr, catNo, fmtDate, MODES, type Discovery } from '../lib/api';
import { useKey, useSeo } from '../lib/hooks';
import { Preview } from '../components/Art';
import { ErrorBox, KeepButton, OpenLink, ReactionBar, ReportButton, SaveButton, ShareButton, TagChip } from '../components/UI';

interface RandomRes { item: Discovery; cycled: boolean; remaining: number; poolSize: number }

// A pool of real domains from the index for the transit animation (fetched once).
let domainPool: string[] = [];
async function getDomains() {
  if (domainPool.length) return domainPool;
  try { const r = await api<{ items: Discovery[] }>('/api/v1/discoveries?section=random&limit=30'); domainPool = r.items.map(d => d.domain); } catch { /* fine */ }
  return domainPool;
}

/** Full-screen "transit" between discoveries: real domains flicker past like a departures board. */
function Transit({ show }: { show: boolean }) {
  const [txt, setTxt] = useState('');
  const [coords, setCoords] = useState('');
  useEffect(() => {
    if (!show) return;
    let i = 0; let alive = true;
    getDomains().then(list => {
      const tick = () => {
        if (!alive) return;
        const pick = list.length ? list[Math.floor(Math.random() * list.length)] : Math.random().toString(36).slice(2, 9) + '.net';
        setTxt(pick);
        setCoords(`${(Math.random() * 180 - 90).toFixed(4)}°  ${(Math.random() * 360 - 180).toFixed(4)}°  HOP ${String(++i).padStart(2, '0')}`);
        setTimeout(tick, 55 + i * 6);
      };
      tick();
    });
    return () => { alive = false; };
  }, [show]);
  return (
    <AnimatePresence>
      {show && (
        <motion.div className="fixed inset-0 z-[55] flex flex-col items-center justify-center bg-ink" initial={{ clipPath: 'inset(50% 0 50% 0)' }} animate={{ clipPath: 'inset(0% 0 0% 0)' }} exit={{ clipPath: 'inset(0 0 100% 0)' }} transition={{ duration: .45, ease: [.7, 0, .2, 1] }} aria-live="polite" aria-label="Finding somewhere">
          <div className="absolute inset-0 survey opacity-40" aria-hidden />
          <p className="relative mono-label mb-6">Routing you somewhere</p>
          <p className="relative display text-[clamp(2.2rem,8vw,7rem)] text-center px-4 break-all">{txt}<span className="text-acid">_</span></p>
          <p className="relative mt-6 font-mono text-xs text-mute tracking-widest">{coords}</p>
          <motion.div className="absolute bottom-0 left-0 h-1 bg-acid" initial={{ width: '0%' }} animate={{ width: '100%' }} transition={{ duration: 1.1, ease: 'easeInOut' }} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default function Discover() {
  const [sp, setSp] = useSearchParams();
  const loc = useLocation();
  const nav = useNavigate();
  const mode = sp.get('mode') || 'random';
  const at = sp.get('at');
  const [d, setD] = useState<Discovery | null>(null);
  const [meta, setMeta] = useState<Omit<RandomRes, 'item'> | null>(null);
  const [transit, setTransit] = useState(false);
  const [err, setErr] = useState<ApiErr | null>(null);
  const busy = useRef(false);
  const history = useRef<string[]>([]);
  useSeo(d ? d.title : 'Take me somewhere', d?.description, { noindex: true });

  const stumble = useCallback(async (m = mode, anim = true) => {
    if (busy.current) return; busy.current = true;
    setErr(null);
    if (anim) setTransit(true);
    const started = Date.now();
    try {
      const r = await api<RandomRes>(`/api/v1/discoveries/random?mode=${m}${d ? `&exclude=${d.id}` : ''}`);
      const wait = anim ? Math.max(0, 1050 - (Date.now() - started)) : 0;
      await new Promise(res => setTimeout(res, wait));
      if (d) history.current.push(d.slug);
      setD(r.item); setMeta({ cycled: r.cycled, remaining: r.remaining, poolSize: r.poolSize });
      setSp(p => { const n = new URLSearchParams(p); n.set('at', r.item.slug); if (m !== 'random') n.set('mode', m); else n.delete('mode'); return n; }, { replace: true });
      window.scrollTo(0, 0);
    } catch (e) { setErr(e as ApiErr); }
    finally { setTransit(false); busy.current = false; }
  }, [mode, d, setSp]);

  // First load: show the linked discovery if ?at= is present, otherwise stumble.
  useEffect(() => {
    getDomains();
    if (at && !(loc.state as { go?: boolean } | null)?.go) {
      api<{ item: Discovery }>(`/api/v1/discoveries/${at}`).then(r => setD(r.item)).catch(() => stumble(mode));
    } else stumble(mode, true);
    if ((loc.state as { go?: boolean } | null)?.go) nav(loc.pathname + loc.search, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useKey(e => {
    if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'n') { e.preventDefault(); stumble(); }
    if (e.key === 'ArrowLeft' && history.current.length) {
      const prev = history.current.pop()!;
      api<{ item: Discovery }>(`/api/v1/discoveries/${prev}`).then(r => { setD(r.item); setSp(p => { const n = new URLSearchParams(p); n.set('at', prev); return n; }, { replace: true }); });
    }
    if (e.key === 'o' && d) { document.getElementById('open-dest')?.click(); }
  }, [stumble, d]);

  const setMode = (m: string) => { setSp(p => { const n = new URLSearchParams(p); if (m === 'random') n.delete('mode'); else n.set('mode', m); return n; }, { replace: true }); stumble(m); };

  return (
    <div className="min-h-[calc(100dvh-3.5rem)] flex flex-col">
      <Transit show={transit} />
      <div className="border-b border-line">
        <div className="mx-auto max-w-[1440px] flex items-center gap-1 overflow-x-auto no-scrollbar px-4 md:px-8 py-2" role="tablist" aria-label="Discovery mode">
          {MODES.map(m => (
            <button key={m.slug} role="tab" aria-selected={m.slug === mode} onClick={() => setMode(m.slug)}
              className={`shrink-0 px-3 py-1.5 font-mono text-[11px] uppercase tracking-widest transition-colors ${m.slug === mode ? 'bg-acid text-ink' : 'text-mute hover:text-paper'}`}>{m.label}</button>
          ))}
        </div>
      </div>

      {err && <div className="mx-auto max-w-3xl px-4"><ErrorBox error={err} retry={() => stumble()} /></div>}

      {d && (
        <motion.div key={d.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: .4 }} className="mx-auto grid w-full max-w-[1440px] flex-1 lg:grid-cols-[1.2fr_1fr]">
          <div className="relative border-b border-line lg:border-b-0 lg:border-r">
            <OpenLink d={d} className="group block h-full">
              <Preview src={d.imageUrl} seed={d.slug} eager className="h-[42vh] w-full lg:h-full lg:min-h-[560px]" />
              <span className="absolute inset-0 bg-gradient-to-t from-ink/80 via-transparent to-transparent" aria-hidden />
              <span className="absolute left-4 bottom-4 md:left-6 md:bottom-6 flex items-center gap-2 font-mono text-xs uppercase tracking-widest">
                <span className="bg-ink/70 backdrop-blur px-2 py-1 border border-line">{d.domain}</span>
                <span className="bg-acid text-ink px-2 py-1 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">Open <ArrowUpRight size={13} /></span>
              </span>
            </OpenLink>
          </div>

          <div className="flex flex-col p-5 md:p-8 lg:p-10">
            <div className="flex items-center justify-between mono-label">
              <span>{catNo(d.id)} · <Link to={`/explore?category=${d.category.slug}`} className="hover:text-acid">{d.category.name}</Link></span>
              <span>{fmtDate(d.createdAt)}</span>
            </div>
            <h1 className="display mt-5 text-[clamp(2.4rem,5.2vw,4.8rem)]">{d.title}</h1>
            <p className="mt-5 text-lg text-paper/85 max-w-xl">{d.description}</p>
            <p className="mt-4 font-mono text-xs text-mute">found by <span className="text-paper">{d.submittedBy}</span></p>
            {d.tags.length > 0 && <div className="mt-4 flex flex-wrap gap-1.5">{d.tags.map(t => <TagChip key={t.slug} {...t} />)}</div>}

            <div className="mt-8 grid gap-2 sm:grid-cols-2">
              <OpenLink d={d} className="btn-acid flex items-center justify-center gap-2 px-5 py-4 text-xs"><span id="open-dest" className="contents">Open the site <ArrowUpRight size={16} /></span></OpenLink>
              <button onClick={() => stumble()} className="btn-ghost flex items-center justify-center gap-2 px-5 py-4 text-xs border-paper">Next stumble <ArrowRight size={16} /><kbd className="ml-1 hidden md:inline border border-line px-1.5 text-[10px] text-mute">space</kbd></button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <SaveButton d={d} onChange={setD} />
              <KeepButton d={d} />
              <ShareButton target={{ type: 'discovery', id: String(d.id), path: `/d/${d.slug}`, text: `I just stumbled into something I didn't know existed: ${d.title}\n\nFound on STUMBLE CLUB.`, card: { kicker: `${catNo(d.id)} · ${d.category.name}`, title: d.title, sub: d.domain, seed: d.slug } }} />
              <Link to={`/d/${d.slug}`} className="btn-ghost flex items-center gap-2 px-3 py-2 text-[11px]"><Info size={15} />Details</Link>
            </div>

            <div className="mt-8 border-t border-line pt-5">
              <p className="mono-label mb-3">How did it feel?</p>
              <ReactionBar d={d} onChange={setD} />
            </div>

            <div className="mt-auto pt-8 flex flex-wrap items-center justify-between gap-3 mono-label">
              <span>{meta ? (meta.cycled ? 'You have seen everything in this mode. Starting a new lap.' : `${meta.remaining} unseen left in this mode`) : 'Linked discovery'}</span>
              <span className="hidden md:inline">space / → next · ← back · o open</span>
              <ReportButton type="discovery" id={d.id} small />
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
}
