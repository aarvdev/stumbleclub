import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Loader2, Upload } from 'lucide-react';
import { api, ApiErr } from '../lib/api';
import { useApi, useSeo } from '../lib/hooks';
import { useSession } from '../lib/session';
import { Page, PageHead } from '../components/Layout';
import { Preview } from '../components/Art';
import { Turnstile, useTurnstileRequired } from '../components/Turnstile';

interface Meta { url: string; domain: string; title: string | null; description: string | null; image: string | null; favicon: string | null; redirected: boolean }

/** Shared submission form, used by /create and the daily quest. */
export function SubmitForm({ endpoint = '/api/v1/discoveries', cta = 'Submit for review', onDone }: { endpoint?: string; cta?: string; onDone?: (r: { slug: string; status: string; message: string }) => void }) {
  const { config } = useSession();
  const cats = useApi<{ items: { name: string; slug: string }[] }>('/api/v1/categories');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [cat, setCat] = useState('');
  const [tags, setTags] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [existing, setExisting] = useState<{ slug: string; status: string } | null>(null);
  const [fetching, setFetching] = useState(false);
  const [warn, setWarn] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [tsKey, setTsKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ slug: string; status: string; message: string } | null>(null);
  const needTs = useTurnstileRequired();
  const lastUrl = useRef('');

  const lookup = async () => {
    const u = url.trim();
    if (!u || u === lastUrl.current) return;
    lastUrl.current = u; setFetching(true); setWarn(null); setErr(null); setExisting(null);
    try {
      const r = await api<{ meta: Meta | null; existing: { slug: string; status: string } | null; warning?: string }>('/api/v1/discoveries/preview', { body: { url: u } });
      setExisting(r.existing);
      if (r.meta) {
        setMeta(r.meta);
        if (!title && r.meta.title) setTitle(r.meta.title.slice(0, 100));
        if (!desc && r.meta.description) setDesc(r.meta.description.slice(0, 400));
        if (!image && r.meta.image) setImage(r.meta.image);
      } else setWarn(r.warning || 'We could not read that page, but you can still fill it in yourself.');
    } catch (e) { setErr((e as ApiErr).message); lastUrl.current = ''; }
    finally { setFetching(false); }
  };

  const upload = async (f: File) => {
    if (f.size > 2_000_000) return setErr('Images must be under 2 MB.');
    try { const r = await api<{ url: string }>('/api/v1/uploads', { raw: f, headers: { 'content-type': f.type } }); setImage(r.url); }
    catch (e) { setErr((e as ApiErr).message); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      const r = await api<{ slug: string; status: string; message: string }>(endpoint, { body: { url, title, description: desc, category: cat, tags: tags.split(',').map(t => t.trim()).filter(Boolean), imageUrl: image, turnstileToken: token } });
      setDone(r); onDone?.(r);
    } catch (e) { setErr((e as ApiErr).message); setTsKey(k => k + 1); setToken(null); }
    finally { setBusy(false); }
  };

  if (done) return (
    <div className="border border-acid p-8 md:p-12">
      <Check className="text-acid" size={40} />
      <p className="display mt-6 text-5xl">Received.</p>
      <p className="mt-4 max-w-xl text-mute">{done.message}</p>
      <div className="mt-8 flex flex-wrap gap-2">
        <Link to={`/d/${done.slug}`} className="btn-ghost px-4 py-3 text-xs">View your submission</Link>
        <Link to="/profile" className="btn-ghost px-4 py-3 text-xs">Track status</Link>
        <button onClick={() => { setDone(null); setUrl(''); setTitle(''); setDesc(''); setTags(''); setImage(null); setMeta(null); lastUrl.current = ''; }} className="btn-acid px-4 py-3 text-xs">Submit another</button>
      </div>
    </div>
  );

  const valid = url.trim() && title.trim().length >= 3 && desc.trim().length >= 10 && cat && (!needTs || token);
  return (
    <form onSubmit={submit} className="grid gap-10 lg:grid-cols-[1.2fr_1fr]" noValidate>
      <div className="space-y-6">
        <div>
          <label htmlFor="f-url" className="mono-label">01 · Website URL</label>
          <div className="mt-2 flex">
            <input id="f-url" type="url" inputMode="url" required value={url} onChange={e => setUrl(e.target.value)} onBlur={lookup} placeholder="https://somewhere-strange.net" className="field font-mono text-sm" autoComplete="off" />
            <button type="button" onClick={lookup} className="border border-l-0 border-line px-4 font-mono text-[11px] uppercase tracking-widest hover:text-acid shrink-0">{fetching ? <Loader2 size={16} className="animate-spin" /> : 'Fetch'}</button>
          </div>
          {existing && <p className="mt-2 text-sm text-acid">{existing.status === 'approved' ? <>Already in the index: <Link to={`/d/${existing.slug}`} className="link-u">see it here</Link>.</> : 'This link was already submitted and is waiting for review.'}</p>}
          {warn && <p className="mt-2 text-sm text-mute">{warn}</p>}
          {meta?.redirected && <p className="mt-2 text-sm text-mute">It redirects to <span className="font-mono text-paper">{meta.url}</span>. Consider submitting that address instead.</p>}
        </div>
        <div>
          <label htmlFor="f-title" className="mono-label">02 · Title</label>
          <input id="f-title" required value={title} onChange={e => setTitle(e.target.value)} maxLength={100} placeholder="What is it called?" className="field mt-2" />
        </div>
        <div>
          <label htmlFor="f-desc" className="mono-label flex justify-between"><span>03 · Why is it worth a stranger's time?</span><span>{desc.length}/400</span></label>
          <textarea id="f-desc" required value={desc} onChange={e => setDesc(e.target.value)} maxLength={400} rows={4} placeholder="Describe it in your own words. What happens when you open it?" className="field mt-2" />
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label htmlFor="f-cat" className="mono-label">04 · Category</label>
            <select id="f-cat" required value={cat} onChange={e => setCat(e.target.value)} className="field mt-2 bg-ink">
              <option value="">Choose…</option>
              {cats.data?.items.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="f-tags" className="mono-label">05 · Tags <span className="normal-case tracking-normal">(comma separated, up to 5)</span></label>
            <input id="f-tags" value={tags} onChange={e => setTags(e.target.value)} placeholder="maps, music, 90s" className="field mt-2" />
          </div>
        </div>
        <Turnstile onToken={setToken} resetKey={tsKey} />
        {err && <p role="alert" className="border border-warn/60 px-4 py-3 text-sm text-warn">{err}</p>}
        <button disabled={!valid || busy} className="btn-acid flex w-full items-center justify-center gap-3 py-5 text-sm disabled:opacity-40 disabled:pointer-events-none">{busy ? 'Sending…' : cta} <ArrowRight size={18} /></button>
        <p className="text-xs text-mute">No account needed. Submissions are rate limited and every link is checked by a human before it goes public. Read the <Link to="/guidelines" className="link-u text-paper">guidelines</Link>.</p>
      </div>

      <div className="lg:sticky lg:top-24 self-start">
        <p className="mono-label mb-3">Preview</p>
        <div className="border border-line">
          <Preview src={image} seed={url || 'new'} label={meta?.domain || 'your discovery'} className="aspect-[16/10] w-full" />
          <div className="p-5">
            <p className="mono-label">{cats.data?.items.find(c => c.slug === cat)?.name || 'Category'}</p>
            <p className="mt-2 font-display text-3xl font-bold leading-none tracking-tight">{title || 'Untitled discovery'}</p>
            <p className="mt-3 text-sm text-mute">{desc || 'Your description appears here.'}</p>
            <p className="mt-3 font-mono text-xs">{meta?.domain || (url && url.replace(/^https?:\/\//, '').split('/')[0]) || 'domain.tld'}</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
          {config?.uploads && (
            <label className="btn-ghost cursor-pointer px-3 py-2 text-[11px] flex items-center gap-2"><Upload size={14} />Upload image
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
          )}
          {image && <button type="button" onClick={() => setImage(null)} className="text-mute hover:text-paper font-mono uppercase tracking-widest text-[11px]">Remove image</button>}
          {!image && <span className="text-mute">No image? We draw a survey plate for it.</span>}
        </div>
      </div>
    </form>
  );
}

export default function Create() {
  useSeo('Submit a discovery', 'Know a strange, beautiful or useful corner of the internet? Share it with strangers. No account needed.');
  return (
    <Page>
      <PageHead kicker="Contribute to the index" title={<>Submit a <span className="text-acid">discovery</span></>}>
        Found something most people have never seen? Drop the link. We fetch the basics, you tell strangers why it matters.
      </PageHead>
      <div className="pt-10"><SubmitForm /></div>
    </Page>
  );
}
