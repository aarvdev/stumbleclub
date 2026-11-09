import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Search as SearchIcon } from 'lucide-react';
import { api, catNo, fmtDate, MODES, type Discovery } from '../lib/api';
import { useApi, useSeo } from '../lib/hooks';
import { Page, PageHead } from '../components/Layout';
import { Avatar, Preview } from '../components/Art';
import { DiscoveryCard, Empty, ErrorBox, KeepButton, Loading, OpenLink, ReactionBar, ReportButton, SaveButton, SectionHead, ShareButton, TagChip } from '../components/UI';

type List = { items: Discovery[]; nextCursor: string | null; basis?: string };

/** Paged list with an explicit "load more" button (no infinite scroll). */
function useList(base: string) {
  const [items, setItems] = useState<Discovery[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [basis, setBasis] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [done, setDone] = useState(false);
  const fetchPage = async (c: string | null, reset: boolean) => {
    setLoading(true);
    try {
      const r = await api<List>(`${base}${base.includes('?') ? '&' : '?'}${c ? `cursor=${encodeURIComponent(c)}` : ''}`);
      setItems(s => (reset ? r.items : [...s, ...r.items])); setCursor(r.nextCursor); setDone(!r.nextCursor); setBasis(r.basis); setError(null);
    } catch (e) { setError(e as Error); } finally { setLoading(false); }
  };
  useEffect(() => { setItems([]); setDone(false); fetchPage(null, true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [base]);
  const update = (d: Discovery) => setItems(s => s.map(x => (x.id === d.id ? d : x)));
  return { items, more: () => fetchPage(cursor, false), loading, error, done, basis, update, retry: () => fetchPage(null, true) };
}

function Grid({ l, empty }: { l: ReturnType<typeof useList>; empty?: string }) {
  return (
    <>
      <ErrorBox error={l.error} retry={l.retry} />
      {!l.loading && !l.error && l.items.length === 0 && <Empty title={empty || 'Nothing here yet'}>Be the first to <Link to="/create" className="text-acid link-u">submit something</Link>.</Empty>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {l.items.map((d, i) => <DiscoveryCard key={d.id} d={d} index={i + 1} onChange={l.update} />)}
      </div>
      {l.loading && <Loading />}
      {!l.loading && !l.done && l.items.length > 0 && (
        <div className="mt-8 flex justify-center"><button onClick={l.more} className="btn-ghost px-6 py-3 text-xs">Load more</button></div>
      )}
    </>
  );
}

// ================================================================ EXPLORE
const SECTIONS = [
  { key: 'fresh', label: 'Fresh finds' },
  { key: 'trending', label: 'Trending' },
  { key: 'weird-internet', label: 'Weird internet', cat: true },
  { key: 'hidden-gems', label: 'Hidden gems', cat: true },
  { key: 'recent', label: 'Recently submitted' },
  { key: 'favorites', label: 'Community favorites' },
  { key: 'forgotten-internet', label: 'Forgotten internet', cat: true },
  { key: 'random', label: 'Random' },
];
function Shelf({ s, i }: { s: typeof SECTIONS[number]; i: number }) {
  const path = s.cat ? `/api/v1/discoveries?section=fresh&category=${s.key}&limit=4` : `/api/v1/discoveries?section=${s.key}&limit=4`;
  const { data, setData } = useApi<List>(path);
  if (data && data.items.length === 0) return null;
  return (
    <section className="pt-16">
      <SectionHead index={String(i + 1).padStart(2, '0')} title={s.label} href={s.cat ? `/explore?category=${s.key}` : s.key === 'trending' ? '/trending' : `/explore?section=${s.key}`} note={s.key === 'trending' && data?.basis === 'fallback' ? 'Not enough activity this week yet' : undefined} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data?.items.map(d => <DiscoveryCard key={d.id} d={d} size="sm" onChange={n => setData(x => x && { ...x, items: x.items.map(y => (y.id === n.id ? n : y)) })} />)}
        {!data && Array.from({ length: 4 }, (_, k) => <div key={k} className="aspect-[4/3] border border-line bg-surface animate-pulse" />)}
      </div>
    </section>
  );
}

export function Explore() {
  const [sp, setSp] = useSearchParams();
  const category = sp.get('category'); const tag = sp.get('tag'); const q = sp.get('q') || ''; const section = sp.get('section');
  const filtered = !!(category || tag || q || section);
  const [input, setInput] = useState(q);
  useEffect(() => setInput(q), [q]);
  const cats = useApi<{ items: { name: string; slug: string; count: number }[] }>('/api/v1/categories');
  const catName = cats.data?.items.find(c => c.slug === category)?.name;
  useSeo(catName || (tag ? `#${tag}` : 'Explore'), 'Browse the Stumble Club index: fresh finds, weird internet, hidden gems, forgotten corners and community favorites.');
  const qs = new URLSearchParams({ section: section || 'fresh', limit: '12' });
  if (category) qs.set('category', category); if (tag) qs.set('tag', tag); if (q) qs.set('q', q);
  const l = useList(`/api/v1/discoveries?${qs}`);
  const set = (k: string, v: string | null) => setSp(p => { const n = new URLSearchParams(p); v ? n.set(k, v) : n.delete(k); return n; });
  return (
    <Page>
      <PageHead kicker="The index" title={<>Explore{catName && <span className="text-acid"> / {catName}</span>}{tag && <span className="text-acid"> / #{tag}</span>}</>}>
        An editorial index of the strange, useful and beautiful web. Every entry was submitted by someone and approved by a human.
      </PageHead>
      <div className="sticky top-14 z-30 -mx-4 md:-mx-8 border-b border-line bg-ink/90 backdrop-blur px-4 md:px-8 py-3 flex flex-col gap-3 md:flex-row md:items-center">
        <form onSubmit={e => { e.preventDefault(); set('q', input.trim() || null); }} className="flex md:w-80 shrink-0" role="search">
          <label className="sr-only" htmlFor="exq">Search the index</label>
          <input id="exq" value={input} onChange={e => setInput(e.target.value)} placeholder="Filter by keyword…" className="field py-2 text-sm" />
          <button className="border border-l-0 border-line px-3 text-mute hover:text-acid" aria-label="Search"><SearchIcon size={16} /></button>
        </form>
        <div className="flex gap-1 overflow-x-auto no-scrollbar">
          <button onClick={() => setSp({})} aria-pressed={!filtered} className="btn-ghost shrink-0 px-3 py-1.5 text-[10px]">All</button>
          {cats.data?.items.map(c => <button key={c.slug} onClick={() => set('category', category === c.slug ? null : c.slug)} aria-pressed={category === c.slug} className="btn-ghost shrink-0 px-3 py-1.5 text-[10px]">{c.name} <span className="text-mute">{c.count}</span></button>)}
        </div>
        {filtered && (
          <select value={section || 'fresh'} onChange={e => set('section', e.target.value === 'fresh' ? null : e.target.value)} className="field py-2 text-xs font-mono uppercase md:ml-auto md:w-48 bg-ink" aria-label="Sort">
            <option value="fresh">Newest</option><option value="trending">Trending</option><option value="favorites">Most loved</option><option value="recent">Community submitted</option><option value="random">Random</option>
          </select>
        )}
      </div>
      {filtered ? <div className="pt-8"><Grid l={l} empty="No matches" /></div> : SECTIONS.map((s, i) => <Shelf key={s.key} s={s} i={i} />)}
    </Page>
  );
}

// ================================================================ TRENDING
export function Trending() {
  useSeo('Trending', 'What people are reacting to, saving and opening on Stumble Club this week.');
  const l = useList('/api/v1/discoveries?section=trending&limit=12');
  return (
    <Page>
      <PageHead kicker="Last 7 days" title={<>Trending <span className="text-acid">now</span></>}>
        Ranked by real activity this week: reactions, saves and people opening the site. No paid boosts, no follower counts.
      </PageHead>
      {l.basis === 'fallback' && <p className="mt-6 border border-line px-4 py-3 text-sm text-mute">Not enough activity this week to rank by yet, so this shows the newest discoveries. React and save to shape it.</p>}
      <div className="pt-8 space-y-px">
        {l.items.map((d, i) => (
          <article key={d.id} className="group grid grid-cols-[auto_1fr] md:grid-cols-[80px_200px_1fr_auto] gap-4 md:gap-6 items-center border-t border-line py-5">
            <p className="display text-4xl md:text-6xl text-mute group-hover:text-acid transition-colors">{String(i + 1).padStart(2, '0')}</p>
            <Link to={`/d/${d.slug}`} className="hidden md:block border border-line overflow-hidden"><Preview src={d.imageUrl} seed={d.slug} className="aspect-[16/10] w-full" /></Link>
            <div className="min-w-0">
              <p className="mono-label">{d.category.name} · {d.domain}</p>
              <h2 className="mt-1 font-display text-2xl md:text-3xl font-bold tracking-tight leading-tight"><Link to={`/d/${d.slug}`} className="link-u">{d.title}</Link></h2>
              <p className="mt-1 text-sm text-mute line-clamp-1">{d.description}</p>
            </div>
            <div className="col-span-2 md:col-span-1 flex items-center gap-3 md:justify-end">
              {d.trendScore ? <span className="mono-label text-acid">+{d.trendScore} this week</span> : null}
              <SaveButton d={d} onChange={l.update} label={false} />
              <OpenLink d={d} className="btn-ghost flex items-center gap-1 px-3 py-2 text-[11px]">Open <ArrowUpRight size={14} /></OpenLink>
            </div>
          </article>
        ))}
      </div>
      {l.loading && <Loading />}
      <ErrorBox error={l.error} retry={l.retry} />
      {!l.loading && !l.done && <div className="mt-8 flex justify-center"><button onClick={l.more} className="btn-ghost px-6 py-3 text-xs">Load more</button></div>}
    </Page>
  );
}

// ================================================================ DETAIL
interface DetailRes { item: Discovery; related: Discovery[]; trails: { slug: string; title: string; alias: string; steps: number }[] }
export function DiscoveryDetail() {
  const { slug } = useParams();
  const nav = useNavigate();
  const { data, setData, error, loading, reload } = useApi<DetailRes>(`/api/v1/discoveries/${slug}`, [slug]);
  const d = data?.item;
  useSeo(d?.title || 'Discovery', d?.description, { noindex: d?.status !== 'approved' && !!d });
  if (loading && !data) return <Loading />;
  if (error) return <Page><ErrorBox error={error} retry={reload} /><div className="text-center"><Link to="/discover" className="btn-acid inline-block px-6 py-4 text-xs">Find something else</Link></div></Page>;
  if (!d) return null;
  const setD = (n: Discovery) => setData(s => s && { ...s, item: n });
  return (
    <>
      <Page className="pt-8">
        <nav className="mono-label mb-6 flex gap-2" aria-label="Breadcrumb"><Link to="/explore" className="hover:text-acid">Index</Link>/<Link to={`/explore?category=${d.category.slug}`} className="hover:text-acid">{d.category.name}</Link>/<span className="text-paper">{catNo(d.id)}</span></nav>
        {d.status === 'pending' && <p className="mb-6 border border-acid px-4 py-3 text-sm">Only you can see this. It is waiting for a human moderator and will go public once approved.</p>}
        <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr] lg:gap-12">
          <OpenLink d={d} className="block border border-line overflow-hidden group">
            <Preview src={d.imageUrl} seed={d.slug} label={d.domain} eager className="aspect-[16/10] w-full transition-transform duration-700 group-hover:scale-[1.02]" />
          </OpenLink>
          <div>
            <p className="mono-label">{catNo(d.id)} · {d.category.name} · added {fmtDate(d.createdAt)}</p>
            <h1 className="display mt-4 text-[clamp(2.6rem,6vw,5.4rem)]">{d.title}</h1>
            <p className="mt-5 text-lg text-paper/85">{d.description}</p>
            <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 font-mono text-xs border-t border-line pt-5">
              <dt className="text-mute uppercase tracking-widest">Source</dt><dd><OpenLink d={d} className="link-u text-acid break-all inline-flex items-center gap-1">{d.domain}<ArrowUpRight size={12} /></OpenLink></dd>
              <dt className="text-mute uppercase tracking-widest">Found by</dt><dd className="flex items-center gap-2"><Avatar alias={d.submittedBy} size={14} />{d.submittedBy}</dd>
              <dt className="text-mute uppercase tracking-widest">Saved</dt><dd>{d.saveCount} {d.saveCount === 1 ? 'time' : 'times'}</dd>
            </dl>
            {d.tags.length > 0 && <div className="mt-5 flex flex-wrap gap-1.5">{d.tags.map(t => <TagChip key={t.slug} {...t} />)}</div>}
            <div className="mt-7 flex flex-wrap gap-2">
              <OpenLink d={d} className="btn-acid flex items-center gap-2 px-5 py-3.5 text-xs">Open original site <ArrowUpRight size={16} /></OpenLink>
              {d.status === 'approved' && <><SaveButton d={d} onChange={setD} /><KeepButton d={d} />
                <ShareButton target={{ type: 'discovery', id: String(d.id), path: `/d/${d.slug}`, text: `I just stumbled into something I didn't know existed: ${d.title}\n\nFound on STUMBLE CLUB.`, card: { kicker: `${catNo(d.id)} · ${d.category.name}`, title: d.title, sub: d.domain, seed: d.slug } }} /></>}
            </div>
            {d.status === 'approved' && <div className="mt-7 border-t border-line pt-5"><p className="mono-label mb-3">Community reactions</p><ReactionBar d={d} onChange={setD} /></div>}
            <div className="mt-6"><ReportButton type="discovery" id={d.id} /></div>
          </div>
        </div>
      </Page>

      {data.trails.length > 0 && (
        <Page className="pt-16">
          <SectionHead index="Appears on" title="Trails through here" />
          <div className="grid gap-2 md:grid-cols-3">
            {data.trails.map(t => <Link key={t.slug} to={`/t/${t.slug}`} className="border border-line p-4 hover:border-acid"><p className="font-display text-xl font-bold">{t.title}</p><p className="mono-label mt-2">{t.alias} · {t.steps} stops</p></Link>)}
          </div>
        </Page>
      )}

      <Page className="pt-16">
        <button onClick={() => nav('/discover', { state: { go: true } })} className="group w-full border border-acid py-10 md:py-16 hover:bg-acid hover:text-ink transition-colors">
          <span className="display text-[clamp(2.4rem,8vw,7rem)] inline-flex items-center gap-4">Find something else <ArrowRight className="h-[.7em] w-[.7em] transition-transform group-hover:translate-x-3" /></span>
        </button>
      </Page>

      {data.related.length > 0 && (
        <Page className="pt-16">
          <SectionHead index="Nearby" title="Related discoveries" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.related.map(r => <DiscoveryCard key={r.id} d={r} size="sm" />)}</div>
        </Page>
      )}
    </>
  );
}

// ================================================================ SEARCH
interface SearchRes { discoveries: Discovery[]; trails: { slug: string; title: string; description: string; alias: string }[]; tags: { name: string; slug: string; n: number }[] }
export function Search() {
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') || '';
  const [input, setInput] = useState(q);
  useSeo(q ? `Search: ${q}` : 'Search', undefined, { noindex: true });
  const { data, loading, error } = useApi<SearchRes>(q.length >= 2 ? `/api/v1/search?q=${encodeURIComponent(q)}` : null, [q]);
  useEffect(() => { const t = setTimeout(() => { if (input.trim() !== q) setSp(input.trim() ? { q: input.trim() } : {}, { replace: true }); }, 300); return () => clearTimeout(t); }, [input, q, setSp]);
  return (
    <Page>
      <div className="pt-10 md:pt-16 border-b border-line pb-6">
        <label htmlFor="sq" className="mono-label">Search the index</label>
        <div className="mt-3 flex items-center gap-3">
          <SearchIcon className="text-acid shrink-0" size={36} />
          <input id="sq" autoFocus value={input} onChange={e => setInput(e.target.value)} placeholder="maps, music, 90s, games…" className="w-full bg-transparent display text-[clamp(2rem,6vw,5rem)] outline-none placeholder:text-line-hi" />
        </div>
      </div>
      {q.length < 2 && (
        <div className="pt-8">
          <p className="mono-label mb-4">Or jump into a mode</p>
          <div className="flex flex-wrap gap-2">{MODES.map(m => <Link key={m.slug} to={`/discover?mode=${m.slug}`} state={{ go: true }} className="btn-ghost px-3 py-2 text-[11px]">{m.label}</Link>)}</div>
        </div>
      )}
      {loading && <Loading label="Searching" />}
      <ErrorBox error={error} />
      {data && q.length >= 2 && (
        <div className="pt-8 space-y-12">
          {data.tags.length > 0 && <div className="flex flex-wrap gap-2">{data.tags.map(t => <TagChip key={t.slug} slug={t.slug} name={`${t.name} (${t.n})`} />)}</div>}
          {data.trails.length > 0 && (
            <div><SectionHead index="Trails" title={`${data.trails.length} trail${data.trails.length > 1 ? 's' : ''}`} />
              <div className="grid gap-2 md:grid-cols-3">{data.trails.map(t => <Link key={t.slug} to={`/t/${t.slug}`} className="border border-line p-4 hover:border-acid"><p className="font-display text-xl font-bold">{t.title}</p><p className="text-sm text-mute line-clamp-2 mt-1">{t.description}</p></Link>)}</div>
            </div>
          )}
          <div>
            <SectionHead index="Discoveries" title={`${data.discoveries.length} match${data.discoveries.length === 1 ? '' : 'es'}`} />
            {data.discoveries.length === 0 ? <Empty title="Nothing matched">Try a broader word, or <Link to="/create" className="text-acid link-u">submit the thing you were looking for</Link>.</Empty> :
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.discoveries.map(d => <DiscoveryCard key={d.id} d={d} size="sm" />)}</div>}
          </div>
        </div>
      )}
    </Page>
  );
}
