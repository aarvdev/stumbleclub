import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, ArrowUpRight, Lock, Trash2 } from 'lucide-react';
import { api, ApiErr, catNo, fmtDate, type Discovery } from '../lib/api';
import { useApi, useKey, useSeo } from '../lib/hooks';
import { useSession } from '../lib/session';
import { Page, PageHead } from '../components/Layout';
import { Avatar, Preview } from '../components/Art';
import { CopyBox, DiscoveryCard, Empty, ErrorBox, Loading, Modal, OpenLink, ReportButton, SaveButton, SectionHead, ShareButton } from '../components/UI';

// ================================================================ TRAILS LIST
interface TrailSummary { id: number; slug: string; title: string; description: string; alias: string; steps: number; save_count: number; cover: string | null; domains: string; created_at: number }
export function Trails() {
  useSeo('Stranger trails', 'Follow the trail: sequences of discoveries strangers chose to make public.');
  const { data, error, loading, reload } = useApi<{ items: TrailSummary[]; nextCursor: string | null }>('/api/v1/trails');
  const mine = useApi<{ items: { id: number; slug: string; title: string; steps: number; visibility: string }[] }>('/api/v1/me/trails');
  const [title, setTitle] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const nav = useNavigate();
  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    try { const r = await api<{ slug: string }>('/api/v1/trails', { body: { title } }); nav(`/t/${r.slug}`); }
    catch (e) { setErr((e as ApiErr).message); }
  };
  return (
    <Page>
      <PageHead kicker="Follow the trail" title={<>Stranger <span className="text-acid">trails</span></>}>
        A trail is a path someone took through the internet, one stop at a time. You only see what they chose to publish, never their browsing.
      </PageHead>
      <div className="grid gap-10 pt-10 lg:grid-cols-[2fr_1fr]">
        <div>
          <ErrorBox error={error} retry={reload} />
          {loading && !data && <Loading />}
          {data?.items.length === 0 && <Empty title="No public trails yet">Start one from any discovery with the Keep button.</Empty>}
          <div className="space-y-px">
            {data?.items.map((t, i) => (
              <Link key={t.slug} to={`/t/${t.slug}`} className="group grid grid-cols-[1fr_auto] md:grid-cols-[160px_1fr_auto] gap-5 border-t border-line py-6 items-center">
                <div className="hidden md:block border border-line overflow-hidden"><Preview src={t.cover} seed={t.slug} className="aspect-[4/3] w-full" /></div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mono-label"><span>{String(i + 1).padStart(2, '0')}</span><Avatar alias={t.alias} size={16} /><span className="truncate">{t.alias}</span></div>
                  <p className="mt-2 font-display text-2xl md:text-3xl font-bold tracking-tight group-hover:text-acid transition-colors">{t.title}</p>
                  <p className="mt-1 text-sm text-mute line-clamp-2">{t.description}</p>
                  <p className="mt-3 font-mono text-[11px] text-mute truncate">{t.domains}</p>
                </div>
                <div className="text-right"><p className="display text-4xl">{t.steps}</p><p className="mono-label">stops</p></div>
              </Link>
            ))}
          </div>
        </div>
        <aside className="space-y-8 lg:sticky lg:top-24 self-start">
          <form onSubmit={create} className="border border-line p-5">
            <p className="mono-label mb-3">Create your own trail</p>
            <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. A night in the old web" maxLength={80} className="field text-sm" />
            {err && <p className="mt-2 text-sm text-warn">{err}</p>}
            <button disabled={title.trim().length < 3} className="btn-acid mt-3 w-full py-3 text-[11px] disabled:opacity-40">Start trail</button>
            <p className="mt-3 text-xs text-mute">Add stops from any discovery with <span className="text-paper">Keep</span>. Trails can be public, unlisted or private.</p>
          </form>
          {mine.data && mine.data.items.length > 0 && (
            <div><p className="mono-label mb-3">Your trails</p>
              <ul className="space-y-1">{mine.data.items.map(t => <li key={t.id}><Link to={`/t/${t.slug}`} className="flex justify-between border border-line px-3 py-2 text-sm hover:border-acid"><span className="truncate">{t.title}</span><span className="mono-label shrink-0">{t.visibility === 'public' ? '' : t.visibility + ' · '}{t.steps}</span></Link></li>)}</ul>
            </div>
          )}
        </aside>
      </div>
    </Page>
  );
}

// ================================================================ TRAIL DETAIL
interface TrailRes { trail: { id: number; slug: string; title: string; description: string; visibility: string; alias: string; saveCount: number; createdAt: number; isOwner: boolean; saved: boolean; curated: boolean }; items: Discovery[] }
export function TrailDetail() {
  const { slug } = useParams();
  const { toast } = useSession();
  const nav = useNavigate();
  const { data, setData, error, loading, reload } = useApi<TrailRes>(`/api/v1/trails/${slug}`, [slug]);
  const [step, setStep] = useState<number | null>(null);
  const [edit, setEdit] = useState(false);
  useSeo(data ? data.trail.title : 'Trail', data?.trail.description, { noindex: data ? data.trail.visibility !== 'public' : false });
  useKey(e => {
    if (step === null || !data) return;
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); setStep(s => Math.min((s ?? 0) + 1, data.items.length - 1)); }
    if (e.key === 'ArrowLeft') setStep(s => Math.max((s ?? 0) - 1, 0));
    if (e.key === 'Escape') setStep(null);
  }, [step, data]);
  if (loading && !data) return <Loading />;
  if (error) return <Page><ErrorBox error={error} retry={reload} /></Page>;
  if (!data) return null;
  const t = data.trail;
  const saveTrail = async () => {
    try { const r = await api<{ saved: boolean }>(`/api/v1/trails/${t.id}/save`, { body: {} }); setData(s => s && { ...s, trail: { ...s.trail, saved: r.saved, saveCount: s.trail.saveCount + (r.saved ? 1 : -1) } }); toast(r.saved ? 'Trail saved' : 'Trail unsaved'); }
    catch (e) { toast((e as Error).message); }
  };
  const remove = async (did: number) => {
    try { await api(`/api/v1/trails/${t.id}/items/${did}`, { method: 'DELETE' }); setData(s => s && { ...s, items: s.items.filter(i => i.id !== did) }); }
    catch (e) { toast((e as Error).message); }
  };
  const move = async (i: number, dir: -1 | 1) => {
    const items = [...data.items]; const j = i + dir; if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    setData(s => s && { ...s, items });
    await api(`/api/v1/trails/${t.id}/order`, { body: { order: items.map(x => x.id) } }).catch(e => toast(e.message));
  };
  const cur = step !== null ? data.items[step] : null;
  return (
    <Page>
      <div className="border-b border-line pb-10 pt-10 md:pt-16">
        <div className="flex items-center gap-2 mono-label"><Avatar alias={t.alias} size={18} />A trail by <span className="text-paper">{t.alias}</span>{t.curated && <span className="text-acid">· curated by the club</span>}{t.visibility !== 'public' && <span className="flex items-center gap-1"><Lock size={11} />{t.visibility}</span>}</div>
        <h1 className="display mt-6 text-[clamp(2.6rem,8vw,7rem)]">{t.title}</h1>
        {t.description && <p className="mt-5 max-w-2xl text-lg text-mute">{t.description}</p>}
        <div className="mt-8 flex flex-wrap gap-2">
          <button disabled={!data.items.length} onClick={() => setStep(0)} className="btn-acid flex items-center gap-2 px-6 py-4 text-xs disabled:opacity-40">Follow the trail <ArrowRight size={16} /></button>
          {!t.isOwner && t.visibility !== 'private' && <button onClick={saveTrail} aria-pressed={t.saved} className="btn-ghost px-4 py-3 text-[11px]">{t.saved ? 'Saved' : 'Save trail'}</button>}
          {t.visibility !== 'private' && <ShareButton target={{ type: 'trail', id: String(t.id), path: `/t/${t.slug}`, text: `Follow this trail through the internet: ${t.title}\n\nFound on STUMBLE CLUB.`, card: { kicker: `Stranger trail · ${data.items.length} stops · by ${t.alias}`, title: t.title, sub: data.items.slice(0, 3).map(i => i.domain).join(' → '), seed: t.slug } }} />}
          {t.isOwner && <button onClick={() => setEdit(true)} className="btn-ghost px-4 py-3 text-[11px]">Edit trail</button>}
          {!t.isOwner && <div className="self-center ml-2"><ReportButton type="trail" id={t.id} /></div>}
        </div>
      </div>
      {data.items.length === 0 ? (
        <div className="pt-10"><Empty title="No stops yet">{t.isOwner ? <>Open any discovery and press <span className="text-paper">Keep</span> to add it here. <Link to="/discover" state={{ go: true }} className="text-acid link-u">Start stumbling</Link>.</> : 'This trail is still being walked.'}</Empty></div>
      ) : (
        <ol className="relative pt-10">
          <span className="absolute left-[19px] md:left-[27px] top-10 bottom-0 w-px bg-line" aria-hidden />
          {data.items.map((d, i) => (
            <li key={d.id} className="relative grid grid-cols-[40px_1fr] md:grid-cols-[56px_1fr] gap-4 pb-8">
              <span className="relative z-10 grid h-10 w-10 md:h-14 md:w-14 place-items-center border border-line bg-ink font-mono text-sm">{String(i + 1).padStart(2, '0')}</span>
              <div className="grid gap-4 md:grid-cols-[260px_1fr] border border-line p-4">
                <Link to={`/d/${d.slug}`} className="block overflow-hidden border border-line"><Preview src={d.imageUrl} seed={d.slug} className="aspect-[16/10] w-full" /></Link>
                <div className="min-w-0">
                  <p className="mono-label">{catNo(d.id)} · {d.category.name} · {d.domain}</p>
                  <p className="mt-2 font-display text-2xl font-bold tracking-tight"><Link to={`/d/${d.slug}`} className="link-u">{d.title}</Link></p>
                  <p className="mt-1 text-sm text-mute line-clamp-2">{d.description}</p>
                  {d.note && <p className="mt-2 text-sm border-l-2 border-acid pl-3">{d.note}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <OpenLink d={d} className="btn-ghost flex items-center gap-1 px-3 py-1.5 text-[10px]">Open <ArrowUpRight size={13} /></OpenLink>
                    <SaveButton d={d} onChange={n => setData(s => s && { ...s, items: s.items.map(x => x.id === n.id ? { ...n, note: x.note } : x) })} />
                    <Link to={`/discover?at=${d.slug}`} className="btn-ghost px-3 py-1.5 text-[10px]">Continue from here</Link>
                    {t.isOwner && <><button onClick={() => move(i, -1)} disabled={i === 0} className="btn-ghost px-2 py-1.5 text-[10px] disabled:opacity-30" aria-label="Move up">↑</button><button onClick={() => move(i, 1)} disabled={i === data.items.length - 1} className="btn-ghost px-2 py-1.5 text-[10px] disabled:opacity-30" aria-label="Move down">↓</button><button onClick={() => remove(d.id)} className="btn-ghost px-2 py-1.5 text-[10px]" aria-label="Remove stop"><Trash2 size={12} /></button></>}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}

      {/* Follow mode: one stop at a time, full-screen. */}
      <AnimatePresence>
        {cur && step !== null && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[58] bg-ink overflow-y-auto" role="dialog" aria-modal="true" aria-label={`Trail stop ${step + 1}`}>
            <div className="flex items-center justify-between border-b border-line px-4 md:px-8 h-14">
              <p className="mono-label truncate">{t.title} · stop {step + 1} of {data.items.length}</p>
              <button onClick={() => setStep(null)} className="font-mono text-[11px] uppercase tracking-widest text-mute hover:text-paper">Close ✕</button>
            </div>
            <div className="h-0.5 bg-line"><motion.div className="h-full bg-acid" animate={{ width: `${((step + 1) / data.items.length) * 100}%` }} /></div>
            <motion.div key={cur.id} initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ease: [.2, .9, .1, 1], duration: .45 }} className="mx-auto grid max-w-[1440px] gap-8 p-4 md:p-8 lg:grid-cols-[1.2fr_1fr]">
              <OpenLink d={cur} className="block border border-line overflow-hidden"><Preview src={cur.imageUrl} seed={cur.slug} label={cur.domain} eager className="aspect-[16/10] w-full" /></OpenLink>
              <div>
                <p className="display text-7xl text-acid">{String(step + 1).padStart(2, '0')}</p>
                <p className="mono-label mt-4">{cur.category.name} · {cur.domain}</p>
                <h2 className="display mt-3 text-[clamp(2.2rem,5vw,4.5rem)]">{cur.title}</h2>
                <p className="mt-4 text-lg text-paper/85">{cur.description}</p>
                {cur.note && <p className="mt-4 border-l-2 border-acid pl-3">{cur.note}</p>}
                <div className="mt-8 flex flex-wrap gap-2">
                  <OpenLink d={cur} className="btn-acid flex items-center gap-2 px-5 py-4 text-xs">Open the site <ArrowUpRight size={16} /></OpenLink>
                  <button onClick={() => setStep(s => Math.max((s ?? 0) - 1, 0))} disabled={step === 0} className="btn-ghost flex items-center gap-2 px-4 py-3 text-[11px] disabled:opacity-30"><ArrowLeft size={14} />Back</button>
                  {step < data.items.length - 1
                    ? <button onClick={() => setStep(s => (s ?? 0) + 1)} className="btn-ghost flex items-center gap-2 px-4 py-3 text-[11px] border-paper">Next stop<ArrowRight size={14} /></button>
                    : <button onClick={() => { setStep(null); nav('/discover', { state: { go: true } }); }} className="btn-ghost flex items-center gap-2 px-4 py-3 text-[11px] border-acid text-acid">End of trail · keep stumbling<ArrowRight size={14} /></button>}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {edit && <EditTrail t={t} onClose={() => setEdit(false)} onSaved={reload} />}
    </Page>
  );
}
function EditTrail({ t, onClose, onSaved }: { t: TrailRes['trail']; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(t.title);
  const [desc, setDesc] = useState(t.description);
  const [vis, setVis] = useState(t.visibility);
  const [err, setErr] = useState<string | null>(null);
  const nav = useNavigate();
  const save = async () => {
    try { await api(`/api/v1/trails/${t.id}`, { method: 'PATCH', body: { title, description: desc, visibility: vis } }); onSaved(); onClose(); }
    catch (e) { setErr((e as Error).message); }
  };
  const del = async () => { if (!confirm('Delete this trail? This cannot be undone.')) return; await api(`/api/v1/trails/${t.id}`, { method: 'DELETE' }); nav('/trails'); };
  return (
    <Modal open onClose={onClose} title="Edit trail">
      <div className="space-y-4">
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={80} className="field" aria-label="Title" />
        <textarea value={desc} onChange={e => setDesc(e.target.value)} maxLength={280} rows={3} className="field text-sm" placeholder="What connects these stops?" aria-label="Description" />
        <fieldset className="grid grid-cols-3 gap-2">
          <legend className="mono-label mb-2">Visibility</legend>
          {['public', 'unlisted', 'private'].map(v => <button key={v} type="button" onClick={() => setVis(v)} aria-pressed={vis === v} className="btn-ghost py-2 text-[10px]">{v}</button>)}
        </fieldset>
        <p className="text-xs text-mute">Public trails are listed and indexed. Unlisted trails work by link only. Private trails are only visible to you.</p>
        {err && <p className="text-sm text-warn">{err}</p>}
        <button onClick={save} className="btn-acid w-full py-3 text-xs">Save</button>
        <button onClick={del} className="w-full font-mono text-[11px] uppercase tracking-widest text-mute hover:text-warn">Delete trail</button>
      </div>
    </Modal>
  );
}

// ================================================================ SAVED + COLLECTIONS
interface Coll { id: number; name: string; slug: string; visibility: string; count: number; ids: number[] }
export function Saved() {
  useSeo('Saved', undefined, { noindex: true });
  const { toast } = useSession();
  const saved = useApi<{ items: Discovery[]; trails: { slug: string; title: string; alias: string }[] }>('/api/v1/me/saved');
  const colls = useApi<{ items: Coll[] }>('/api/v1/me/collections');
  const [active, setActive] = useState<number | 'all'>('all');
  const [name, setName] = useState('');
  const create = async (n: string) => {
    try { await api('/api/v1/collections', { body: { name: n } }); setName(''); colls.reload(); } catch (e) { toast((e as Error).message); }
  };
  const ac = active === 'all' ? null : colls.data?.items.find(c => c.id === active);
  const items = saved.data?.items.filter(d => !ac || ac.ids.includes(d.id)) || [];
  const setVis = async (c: Coll, visibility: string) => {
    try { await api(`/api/v1/collections/${c.id}`, { method: 'PATCH', body: { name: c.name, visibility } }); colls.reload(); toast(visibility === 'public' ? 'Collection is now shareable' : 'Collection is private'); }
    catch (e) { toast((e as Error).message); }
  };
  const delColl = async (c: Coll) => { if (!confirm(`Delete "${c.name}"? Saved items stay saved.`)) return; await api(`/api/v1/collections/${c.id}`, { method: 'DELETE' }); setActive('all'); colls.reload(); };
  const suggestions = ['Weird Stuff', 'Things to Explore Later', 'Useful Websites', 'My Rabbit Holes'].filter(s => !colls.data?.items.some(c => c.name === s));
  return (
    <Page>
      <PageHead kicker="Private to this browser's identity" title={<>Saved<span className="text-acid">.</span></>}>
        Everything you bookmarked, sorted into collections. Collections are private unless you choose to share one.
      </PageHead>
      <div className="grid gap-10 pt-8 lg:grid-cols-[260px_1fr]">
        <aside className="space-y-6 lg:sticky lg:top-24 self-start">
          <ul className="space-y-1">
            <li><button onClick={() => setActive('all')} aria-pressed={active === 'all'} className="btn-ghost w-full flex justify-between px-3 py-2 text-[11px]"><span>All saved</span><span>{saved.data?.items.length ?? '·'}</span></button></li>
            {colls.data?.items.map(c => <li key={c.id}><button onClick={() => setActive(c.id)} aria-pressed={active === c.id} className="btn-ghost w-full flex justify-between px-3 py-2 text-[11px]"><span className="truncate">{c.name}</span><span>{c.visibility === 'public' ? '◉ ' : ''}{c.count}</span></button></li>)}
          </ul>
          <form onSubmit={e => { e.preventDefault(); if (name.trim()) create(name.trim()); }} className="flex gap-2">
            <input value={name} onChange={e => setName(e.target.value)} maxLength={50} placeholder="New collection" className="field py-2 text-sm" />
            <button className="btn-acid px-3 text-[11px]">Add</button>
          </form>
          {suggestions.length > 0 && <div className="flex flex-wrap gap-1">{suggestions.map(s => <button key={s} onClick={() => create(s)} className="border border-dashed border-line-hi px-2 py-1 text-[11px] text-mute hover:text-paper">+ {s}</button>)}</div>}
          {saved.data && saved.data.trails.length > 0 && (
            <div><p className="mono-label mb-2">Saved trails</p><ul className="space-y-1 text-sm">{saved.data.trails.map(t => <li key={t.slug}><Link to={`/t/${t.slug}`} className="link-u">{t.title}</Link></li>)}</ul></div>
          )}
        </aside>
        <div>
          {ac && (
            <div className="mb-6 flex flex-wrap items-center gap-3 border border-line p-4">
              <p className="font-display text-2xl font-bold mr-auto">{ac.name}</p>
              <button onClick={() => setVis(ac, ac.visibility === 'public' ? 'private' : 'public')} className="btn-ghost px-3 py-2 text-[11px]">{ac.visibility === 'public' ? 'Make private' : 'Make shareable'}</button>
              {ac.visibility === 'public' && <ShareButton target={{ type: 'collection', id: String(ac.id), path: `/c/${ac.slug}`, text: `My collection of internet finds: ${ac.name}\n\nOn STUMBLE CLUB.`, card: { kicker: `Collection · ${ac.count} finds`, title: ac.name, seed: ac.slug } }} />}
              <button onClick={() => delColl(ac)} className="text-mute hover:text-warn" aria-label="Delete collection"><Trash2 size={16} /></button>
            </div>
          )}
          {saved.loading && !saved.data && <Loading />}
          <ErrorBox error={saved.error} retry={saved.reload} />
          {saved.data && items.length === 0 && <Empty title={ac ? 'Empty collection' : 'Nothing saved yet'}>{ac ? 'Use Keep on any discovery to add it here.' : <>Hit save on anything that surprises you. <Link to="/discover" state={{ go: true }} className="text-acid link-u">Take me somewhere</Link>.</>}</Empty>}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {items.map(d => <DiscoveryCard key={d.id} d={d} size="sm" onChange={n => saved.setData(s => s && { ...s, items: n.viewer?.saved ? s.items.map(x => x.id === n.id ? n : x) : s.items.filter(x => x.id !== n.id) })} />)}
          </div>
        </div>
      </div>
    </Page>
  );
}

export function CollectionPage() {
  const { slug } = useParams();
  const { data, error, loading } = useApi<{ collection: { id: number; name: string; alias: string; visibility: string; isOwner: boolean }; items: Discovery[] }>(`/api/v1/collections/${slug}`, [slug]);
  useSeo(data?.collection.name || 'Collection', undefined, { noindex: true });
  if (loading) return <Loading />;
  if (error || !data) return <Page><ErrorBox error={error} /></Page>;
  return (
    <Page>
      <PageHead kicker={`A collection by ${data.collection.alias}${data.collection.visibility === 'private' ? ' · private' : ''}`} title={data.collection.name} />
      <div className="pt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.items.map(d => <DiscoveryCard key={d.id} d={d} size="sm" />)}</div>
      {data.items.length === 0 && <Empty title="Empty for now" />}
      {!data.collection.isOwner && <div className="mt-8"><ReportButton type="collection" id={data.collection.id} /></div>}
    </Page>
  );
}

// ================================================================ PROFILE
export function Profile() {
  useSeo('Your anonymous identity', undefined, { noindex: true });
  const { me, refresh, toast } = useSession();
  const subs = useApi<{ discoveries: { slug: string; title: string; domain: string; status: string; created_at: number }[]; unsent: { id: number; status: string; created_at: number }[] }>('/api/v1/me/submissions');
  const [code, setCode] = useState<string | null>(null);
  const [recoverInput, setRecover] = useState('');
  const [confirmForget, setConfirmForget] = useState(false);
  useEffect(() => { if (!me) refresh(); }, [me, refresh]);
  if (!me) return <Loading />;
  const u = me.user;
  const genCode = async () => {
    if (u.hasRecovery && !confirm('Generating a new code invalidates your old one. Continue?')) return;
    try { const r = await api<{ code: string }>('/api/v1/session/recovery-code', { body: {} }); setCode(r.code); refresh(); } catch (e) { toast((e as Error).message); }
  };
  const doRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    try { const r = await api<{ alias: string }>('/api/v1/session/recover', { body: { code: recoverInput } }); toast(`Welcome back, ${r.alias}`); setRecover(''); await refresh(); subs.reload(); }
    catch (e) { toast((e as Error).message); }
  };
  const reroll = async () => { try { await api('/api/v1/session/alias', { body: {} }); refresh(); } catch (e) { toast((e as Error).message); } };
  const forget = async () => { await api('/api/v1/session', { method: 'DELETE' }); try { localStorage.clear(); } catch { /* */ } location.href = '/'; };
  return (
    <Page>
      <div className="grid gap-10 border-b border-line pb-10 pt-10 md:pt-16 md:grid-cols-[auto_1fr] md:items-end">
        <Avatar alias={u.alias} size={128} />
        <div>
          <p className="mono-label">Anonymous identity · since {fmtDate(u.createdAt)} · {u.visitDays} {u.visitDays === 1 ? 'day' : 'days'} visited</p>
          <h1 className="display mt-3 text-[clamp(2.4rem,7vw,6rem)] break-all">{u.alias}</h1>
          <button onClick={reroll} className="mt-3 font-mono text-[11px] uppercase tracking-widest text-mute hover:text-acid">↻ Roll a new alias</button>
          {u.status === 'banned' && <p className="mt-4 border border-warn px-4 py-2 text-sm text-warn">This identity is suspended for breaking the guidelines.</p>}
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 border-b border-line">
        {([['Stumbles', me.stats.stumbles], ['Saved', me.stats.saved], ['Submitted', me.stats.submitted], ['Published', me.stats.published], ['Trails', me.stats.trails]] as const).map(([k, v]) => (
          <div key={k} className="border-r border-line p-5 last:border-r-0"><p className="display text-5xl">{v}</p><p className="mono-label mt-2">{k}</p></div>
        ))}
      </div>
      <p className="mt-3 text-xs text-mute">These numbers are only shown to you. There are no public profiles, followers or rankings here.</p>

      <div className="grid gap-10 pt-12 lg:grid-cols-2">
        <section>
          <SectionHead index="Keep your identity" title="Recovery code" />
          <p className="text-mute">You have no password. Your identity lives in a secure cookie in this browser. If you clear it or switch devices, a recovery code brings it back. We only store a hash of it.</p>
          {code ? (
            <div className="mt-5 space-y-3"><CopyBox value={code} /><p className="text-sm text-acid">Write this down now. It will not be shown again.</p></div>
          ) : (
            <button onClick={genCode} className="btn-acid mt-5 px-5 py-3 text-xs">{u.hasRecovery ? 'Generate a new code' : 'Create recovery code'}</button>
          )}
          <form onSubmit={doRecover} className="mt-8 border-t border-line pt-6">
            <label htmlFor="rc" className="mono-label">Restore an identity on this browser</label>
            <div className="mt-2 flex gap-2"><input id="rc" value={recoverInput} onChange={e => setRecover(e.target.value)} placeholder="SC-XXXX-XXXX-XXXX-XXXX" className="field font-mono text-sm uppercase" autoComplete="off" /><button disabled={recoverInput.length < 16} className="btn-ghost px-4 text-[11px] disabled:opacity-40">Restore</button></div>
          </form>
        </section>
        <section>
          <SectionHead index="Your contributions" title="Status" />
          {subs.data && subs.data.discoveries.length === 0 && subs.data.unsent.length === 0 && <p className="text-mute">Nothing submitted yet. <Link to="/create" className="text-acid link-u">Submit a discovery</Link>.</p>}
          <ul className="divide-y divide-line border-y border-line">
            {subs.data?.discoveries.map(s => (
              <li key={s.slug} className="flex items-center gap-3 py-3 text-sm">
                <span className={`font-mono text-[10px] uppercase tracking-widest w-20 shrink-0 ${s.status === 'approved' ? 'text-acid' : s.status === 'pending' ? 'text-paper' : 'text-mute'}`}>{s.status}</span>
                {s.status === 'approved' || s.status === 'pending' ? <Link to={`/d/${s.slug}`} className="link-u truncate">{s.title}</Link> : <span className="truncate text-mute">{s.title}</span>}
                <span className="ml-auto font-mono text-[11px] text-mute shrink-0">{s.domain}</span>
              </li>
            ))}
            {subs.data?.unsent.map(s => <li key={'u' + s.id} className="flex items-center gap-3 py-3 text-sm"><span className="font-mono text-[10px] uppercase tracking-widest w-20 shrink-0">{s.status}</span><span className="text-mute">Unsent message · {fmtDate(s.created_at)}</span></li>)}
          </ul>
        </section>
      </div>

      <section className="mt-16 border border-line p-6">
        <p className="mono-label text-warn">Forget me</p>
        <p className="mt-2 text-sm text-mute max-w-2xl">Deletes this anonymous identity with its saves, reactions, collections and trails. Approved discoveries stay public but lose any link to you. This cannot be undone.</p>
        {!confirmForget ? <button onClick={() => setConfirmForget(true)} className="mt-4 btn-ghost px-4 py-2 text-[11px] hover:!border-warn hover:text-warn">Delete my identity</button>
          : <div className="mt-4 flex gap-2"><button onClick={forget} className="bg-warn text-ink px-4 py-2 font-mono text-[11px] uppercase tracking-widest">Yes, delete everything</button><button onClick={() => setConfirmForget(false)} className="btn-ghost px-4 py-2 text-[11px]">Cancel</button></div>}
      </section>
    </Page>
  );
}

export function NotFound() {
  useSeo('Lost', undefined, { noindex: true });
  const nav = useNavigate();
  return (
    <Page className="py-24 text-center">
      <p className="mono-label">Error 404 · this corner is empty</p>
      <p className="display mt-6 text-[clamp(4rem,16vw,14rem)]">LOST<span className="text-acid">?</span></p>
      <p className="mt-4 text-mute">Good. That is half the point. Let us take you somewhere real.</p>
      <button onClick={() => nav('/discover', { state: { go: true } })} className="btn-acid mt-8 px-8 py-5 text-sm">Take me somewhere →</button>
    </Page>
  );
}
