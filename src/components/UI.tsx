import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, Bookmark, BookmarkCheck, Check, Copy, Download, Flag, Link2, Plus, Share2, X } from 'lucide-react';
import { api, ApiErr, catNo, REACTIONS, SITE, type Discovery, type ReactionType } from '../lib/api';
import { useSession } from '../lib/session';
import { renderShareCard } from '../lib/sharecard';
import { Preview } from './Art';

// ---------------------------------------------------------------- states
export function Loading({ label = 'Tuning in' }: { label?: string }) {
  return <div className="py-20 text-center mono-label"><span className="caret">{label}</span></div>;
}
export function ErrorBox({ error, retry }: { error: { message: string } | null; retry?: () => void }) {
  if (!error) return null;
  return (
    <div role="alert" className="my-10 border border-warn/50 p-6">
      <p className="mono-label text-warn mb-2">Signal lost</p>
      <p>{error.message}</p>
      {retry && <button onClick={retry} className="btn-ghost mt-4 px-4 py-2 text-xs">Try again</button>}
    </div>
  );
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="border border-dashed border-line-hi px-6 py-14 text-center">
      <p className="display text-3xl">{title}</p>
      {children && <div className="mt-3 text-mute max-w-md mx-auto">{children}</div>}
    </div>
  );
}
export function SectionHead({ index, title, href, note }: { index: string; title: string; href?: string; note?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-line pb-3 mb-6">
      <div className="min-w-0">
        <p className="mono-label mb-1">{index}</p>
        <h2 className="display text-3xl md:text-4xl">{title}</h2>
      </div>
      <div className="flex items-center gap-4">
        {note && <span className="hidden md:block mono-label">{note}</span>}
        {href && <Link to={href} className="font-mono text-xs uppercase tracking-widest text-acid link-u shrink-0">See all →</Link>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- modal
export function Modal({ open, onClose, title, children, wide = false }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    setTimeout(() => ref.current?.querySelector<HTMLElement>('button, input, textarea, select, a')?.focus(), 50);
    return () => { window.removeEventListener('keydown', h); prev?.focus?.(); };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-ink/80 backdrop-blur-sm p-0 sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
          <motion.div ref={ref} role="dialog" aria-modal="true" aria-label={title} initial={{ y: 40 }} animate={{ y: 0 }} exit={{ y: 40 }} transition={{ ease: [.2, .9, .1, 1], duration: .35 }}
            className={`w-full ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'} max-h-[90dvh] overflow-y-auto bg-ink border border-line-hi`}>
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <p className="mono-label text-paper">{title}</p>
              <button onClick={onClose} aria-label="Close" className="text-mute hover:text-paper"><X size={18} /></button>
            </div>
            <div className="p-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------- reactions & save
export function ReactionBar({ d, onChange, compact = false }: { d: Discovery; onChange?: (d: Discovery) => void; compact?: boolean }) {
  const { toast, refresh, me } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const toggle = async (k: ReactionType) => {
    if (busy) return; setBusy(k);
    try {
      if (!me) await refresh();
      const r = await api<{ active: boolean; reactions: Discovery['reactions'] }>(`/api/v1/discoveries/${d.id}/react`, { body: { type: k } });
      const mine = new Set(d.viewer?.reactions || []); r.active ? mine.add(k) : mine.delete(k);
      onChange?.({ ...d, reactions: r.reactions, viewer: { saved: d.viewer?.saved || false, reactions: [...mine] } });
    } catch (e) { toast((e as Error).message); } finally { setBusy(null); }
  };
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="React">
      {REACTIONS.map(r => {
        const on = d.viewer?.reactions.includes(r.key) || false;
        const n = d.reactions[r.key] || 0;
        return (
          <button key={r.key} onClick={() => toggle(r.key)} aria-pressed={on} disabled={busy === r.key}
            className={`btn-ghost ${compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-[11px]'} flex items-center gap-2`}>
            {r.label}{n > 0 && <span className={on ? 'text-acid' : 'text-mute'}>{n}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SaveButton({ d, onChange, label = true }: { d: Discovery; onChange?: (d: Discovery) => void; label?: boolean }) {
  const { toast } = useSession();
  const [busy, setBusy] = useState(false);
  const saved = d.viewer?.saved || false;
  const click = async () => {
    setBusy(true);
    try {
      const r = await api<{ saved: boolean }>(`/api/v1/discoveries/${d.id}/bookmark`, { body: {} });
      onChange?.({ ...d, saveCount: d.saveCount + (r.saved ? 1 : -1), viewer: { reactions: d.viewer?.reactions || [], saved: r.saved } });
      toast(r.saved ? 'Saved' : 'Removed from saved');
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <button onClick={click} disabled={busy} aria-pressed={saved} className="btn-ghost flex items-center gap-2 px-3 py-2 text-[11px]" aria-label={saved ? 'Saved — remove' : 'Save'}>
      {saved ? <BookmarkCheck size={15} className="text-acid" /> : <Bookmark size={15} />}{label && (saved ? 'Saved' : 'Save')}
    </button>
  );
}

// ---------------------------------------------------------------- share
export interface ShareTarget { type: 'discovery' | 'trail' | 'quest' | 'same_thought' | 'unsent' | 'collection' | 'site'; id: string; path: string; text: string; card: { kicker: string; title: string; sub?: string; footer?: string; seed: string; quote?: boolean } }

export function ShareButton({ target, className = '' }: { target: ShareTarget; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className={`btn-ghost flex items-center gap-2 px-3 py-2 text-[11px] ${className}`}><Share2 size={15} />Share</button>
      <ShareSheet open={open} onClose={() => setOpen(false)} target={target} />
    </>
  );
}

async function shareLink(target: ShareTarget, channel: string) {
  try {
    const r = await api<{ code: string }>('/api/v1/shares', { body: { targetType: target.type, targetId: target.id, channel } });
    return `${SITE}${target.path}${target.path.includes('?') ? '&' : '?'}r=${r.code}`;
  } catch { return `${SITE}${target.path}`; }
}

export function ShareSheet({ open, onClose, target }: { open: boolean; onClose: () => void; target: ShareTarget }) {
  const { toast } = useSession();
  const [card, setCard] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!open) return;
    let url: string | null = null;
    renderShareCard(target.card).then(b => { setBlob(b); url = URL.createObjectURL(b); setCard(url); });
    return () => { if (url) URL.revokeObjectURL(url); setCard(null); setCopied(false); };
  }, [open, target.card]);
  const native = async () => {
    const url = await shareLink(target, 'native');
    try {
      const file = blob ? new File([blob], 'stumble-club.png', { type: 'image/png' }) : null;
      if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ text: target.text, url, files: [file] });
      else await navigator.share({ text: target.text, url });
    } catch { /* cancelled */ }
  };
  const x = async () => {
    const w = window.open('', '_blank', 'noopener');
    const url = await shareLink(target, 'x');
    const intent = `https://x.com/intent/post?text=${encodeURIComponent(`${target.text}\n\n`)}&url=${encodeURIComponent(url)}`;
    if (w) w.location.href = intent; else location.href = intent;
  };
  const copy = async () => {
    const url = await shareLink(target, 'link');
    try { await navigator.clipboard.writeText(url); setCopied(true); toast('Link copied'); }
    catch { window.prompt('Copy this link', url); }
  };
  const download = async () => {
    if (!blob) return;
    await shareLink(target, 'image');
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `stumble-club-${target.id}.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  return (
    <Modal open={open} onClose={onClose} title="Share" wide>
      <div className="aspect-[1200/630] w-full border border-line bg-surface">
        {card ? <img src={card} alt="Share card preview" className="h-full w-full" /> : <Loading label="Printing card" />}
      </div>
      <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {typeof navigator !== 'undefined' && 'share' in navigator && <button onClick={native} className="btn-acid px-3 py-3 text-[11px] flex items-center justify-center gap-2"><Share2 size={14} />Share</button>}
        <button onClick={x} className="btn-ghost px-3 py-3 text-[11px] flex items-center justify-center gap-2"><span className="font-bold not-italic">𝕏</span>Post</button>
        <button onClick={copy} className="btn-ghost px-3 py-3 text-[11px] flex items-center justify-center gap-2">{copied ? <Check size={14} className="text-acid" /> : <Link2 size={14} />}{copied ? 'Copied' : 'Copy link'}</button>
        <button onClick={download} disabled={!blob} className="btn-ghost px-3 py-3 text-[11px] flex items-center justify-center gap-2"><Download size={14} />Image</button>
      </div>
      <p className="mt-4 text-xs text-mute">Links carry a short referral code so we can count which shares bring people here. It identifies the share, not you.</p>
    </Modal>
  );
}

// ---------------------------------------------------------------- report
export function ReportButton({ type, id, small = false }: { type: 'discovery' | 'trail' | 'unsent' | 'answer' | 'collection'; id: number; small?: boolean }) {
  const { toast } = useSession();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try { await api('/api/v1/reports', { body: { targetType: type, targetId: id, reason, details } }); toast('Report sent. Thank you.'); setOpen(false); }
    catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  const reasons = [['unsafe', 'Unsafe or malicious link'], ['spam', 'Spam or advertising'], ['harassment', 'Harassment or hate'], ['personal_info', 'Personal information'], ['broken', 'Broken or dead link'], ['other', 'Something else']];
  return (
    <>
      <button onClick={() => setOpen(true)} className={`flex items-center gap-1.5 text-mute hover:text-warn font-mono uppercase tracking-widest ${small ? 'text-[10px]' : 'text-[11px]'}`}><Flag size={12} />Report</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Report">
        <fieldset className="space-y-2">
          <legend className="mb-3 text-sm text-mute">What is wrong with it?</legend>
          {reasons.map(([k, l]) => (
            <label key={k} className={`flex cursor-pointer items-center gap-3 border px-3 py-2.5 text-sm ${reason === k ? 'border-acid' : 'border-line'}`}>
              <input type="radio" name="reason" value={k} checked={reason === k} onChange={() => setReason(k)} className="accent-[#C8FF45]" />{l}
            </label>
          ))}
        </fieldset>
        <textarea value={details} onChange={e => setDetails(e.target.value)} maxLength={500} rows={3} placeholder="Optional details" className="field mt-3 text-sm" />
        <button onClick={submit} disabled={!reason || busy} className="btn-acid mt-4 w-full py-3 text-xs disabled:opacity-40">Send report</button>
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------- add to trail / collection
interface MyTrail { id: number; slug: string; title: string; steps: number }
interface MyColl { id: number; name: string; ids: number[] }
export function KeepButton({ d }: { d: Discovery }) {
  const { toast } = useSession();
  const [open, setOpen] = useState(false);
  const [trails, setTrails] = useState<MyTrail[] | null>(null);
  const [colls, setColls] = useState<MyColl[] | null>(null);
  const [newTrail, setNewTrail] = useState('');
  const [newColl, setNewColl] = useState('');
  const load = () => {
    api<{ items: MyTrail[] }>('/api/v1/me/trails').then(r => setTrails(r.items)).catch(() => setTrails([]));
    api<{ items: MyColl[] }>('/api/v1/me/collections').then(r => setColls(r.items)).catch(() => setColls([]));
  };
  useEffect(() => { if (open) load(); }, [open]);
  const addTo = async (t: MyTrail) => {
    try { await api(`/api/v1/trails/${t.id}/items`, { body: { discoveryId: d.id } }); toast(`Added to "${t.title}"`); load(); }
    catch (e) { toast((e as ApiErr).message); }
  };
  const create = async () => {
    try { const r = await api<{ slug: string }>('/api/v1/trails', { body: { title: newTrail, discoveryId: d.id } }); toast('Trail started'); setNewTrail(''); load(); return r; }
    catch (e) { toast((e as ApiErr).message); }
  };
  const toggleColl = async (c: MyColl) => {
    try { const r = await api<{ inCollection: boolean }>(`/api/v1/collections/${c.id}/items`, { body: { discoveryId: d.id } }); toast(r.inCollection ? `Added to ${c.name}` : `Removed from ${c.name}`); load(); }
    catch (e) { toast((e as ApiErr).message); }
  };
  const createColl = async () => {
    try { const c = await api<{ id: number; name: string }>('/api/v1/collections', { body: { name: newColl } }); await api(`/api/v1/collections/${c.id}/items`, { body: { discoveryId: d.id } }); setNewColl(''); toast(`Added to ${c.name}`); load(); }
    catch (e) { toast((e as ApiErr).message); }
  };
  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-ghost flex items-center gap-2 px-3 py-2 text-[11px]"><Plus size={15} />Keep</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Keep this discovery" wide>
        <div className="grid gap-8 md:grid-cols-2">
          <div>
            <p className="mono-label mb-3">Add to a public trail</p>
            <p className="text-xs text-mute mb-3">Trails only contain what you add here. Your browsing is never shared.</p>
            {!trails ? <Loading /> : (
              <ul className="space-y-1.5 mb-3">
                {trails.map(t => <li key={t.id}><button onClick={() => addTo(t)} className="w-full text-left border border-line px-3 py-2 text-sm hover:border-acid flex justify-between"><span className="truncate">{t.title}</span><span className="mono-label">{t.steps} stops</span></button></li>)}
              </ul>
            )}
            <form onSubmit={e => { e.preventDefault(); create(); }} className="flex gap-2">
              <input value={newTrail} onChange={e => setNewTrail(e.target.value)} placeholder="New trail name" maxLength={80} className="field py-2 text-sm" />
              <button disabled={newTrail.trim().length < 3} className="btn-acid px-3 text-[11px] disabled:opacity-40">Start</button>
            </form>
          </div>
          <div>
            <p className="mono-label mb-3">Private collections</p>
            {!colls ? <Loading /> : (
              <ul className="space-y-1.5 mb-3">
                {colls.map(c => { const on = c.ids.includes(d.id); return <li key={c.id}><button onClick={() => toggleColl(c)} aria-pressed={on} className={`w-full text-left border px-3 py-2 text-sm flex justify-between ${on ? 'border-acid' : 'border-line hover:border-line-hi'}`}><span className="truncate">{c.name}</span>{on && <Check size={14} className="text-acid" />}</button></li>; })}
              </ul>
            )}
            <form onSubmit={e => { e.preventDefault(); createColl(); }} className="flex gap-2">
              <input value={newColl} onChange={e => setNewColl(e.target.value)} placeholder="e.g. Weird Stuff" maxLength={50} className="field py-2 text-sm" />
              <button disabled={!newColl.trim()} className="btn-acid px-3 text-[11px] disabled:opacity-40">Add</button>
            </form>
          </div>
        </div>
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------- outbound link
export function OpenLink({ d, className = '', children }: { d: Discovery; className?: string; children?: ReactNode }) {
  return (
    <a href={d.url} target="_blank" rel="noopener noreferrer nofollow ugc"
      onClick={() => { fetch(`/api/v1/discoveries/${d.id}/open`, { method: 'POST', headers: { 'x-stumble': '1' }, keepalive: true }).catch(() => {}); }}
      className={className}>
      {children || <>Open {d.domain} <ArrowUpRight size={16} /></>}
    </a>
  );
}

// ---------------------------------------------------------------- cards
export function DiscoveryCard({ d, index, size = 'md', onChange }: { d: Discovery; index?: number; size?: 'sm' | 'md' | 'lg'; onChange?: (d: Discovery) => void }) {
  const total = Object.values(d.reactions).reduce((a, b) => a + b, 0);
  return (
    <article className="group relative flex flex-col border border-line bg-ink transition-colors hover:border-line-hi">
      <Link to={`/d/${d.slug}`} className="block overflow-hidden border-b border-line" aria-label={d.title}>
        <Preview src={d.imageUrl} seed={d.slug} label={d.domain} className={`w-full ${size === 'lg' ? 'aspect-[16/10]' : 'aspect-[16/9]'} transition-transform duration-700 group-hover:scale-[1.03]`} />
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center justify-between gap-2 mono-label">
          <span>{index != null ? String(index).padStart(2, '0') + ' · ' : ''}{catNo(d.id)}</span>
          <Link to={`/explore?category=${d.category.slug}`} className="hover:text-acid truncate">{d.category.name}</Link>
        </div>
        <h3 className={`mt-3 font-display font-bold tracking-tight leading-[1.02] ${size === 'lg' ? 'text-3xl md:text-4xl' : size === 'sm' ? 'text-lg' : 'text-2xl'}`}>
          <Link to={`/d/${d.slug}`} className="link-u">{d.title}</Link>
        </h3>
        {size !== 'sm' && <p className="mt-2 text-sm text-mute line-clamp-3">{d.description}</p>}
        <div className="mt-auto pt-4 flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] text-paper/80 truncate flex items-center gap-1.5">
            {d.faviconUrl && <img src={d.faviconUrl} alt="" width={12} height={12} loading="lazy" referrerPolicy="no-referrer" className="opacity-80" onError={e => (e.currentTarget.style.display = 'none')} />}
            {d.domain}
          </span>
          <span className="mono-label shrink-0">{total > 0 ? `${total} reactions` : d.featured ? <span className="text-acid">Featured</span> : ''}</span>
        </div>
      </div>
      {onChange && <div className="absolute right-3 top-3 opacity-100 md:opacity-0 group-hover:opacity-100 transition-opacity bg-ink/80 backdrop-blur"><SaveButton d={d} onChange={onChange} label={false} /></div>}
    </article>
  );
}

export function TagChip({ slug, name }: { slug: string; name: string }) {
  return <Link to={`/explore?tag=${slug}`} className="border border-line px-2 py-1 font-mono text-[11px] text-mute hover:border-acid hover:text-acid">#{name}</Link>;
}

export function CopyBox({ value }: { value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="flex items-stretch border border-acid">
      <code className="flex-1 px-4 py-3 font-mono text-lg tracking-widest select-all break-all">{value}</code>
      <button onClick={async () => { try { await navigator.clipboard.writeText(value); setOk(true); } catch { /* ignore */ } }} className="bg-acid text-ink px-4" aria-label="Copy">{ok ? <Check size={18} /> : <Copy size={18} />}</button>
    </div>
  );
}
