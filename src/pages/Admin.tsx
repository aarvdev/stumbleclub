import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { api, ApiErr, ago, type Discovery } from '../lib/api';
import { useApi, useSeo } from '../lib/hooks';
import { useSession } from '../lib/session';
import { Page } from '../components/Layout';
import { Preview } from '../components/Art';
import { Empty, ErrorBox, Loading } from '../components/UI';
import { Turnstile } from '../components/Turnstile';

type Role = 'admin' | 'moderator';
const TABS = ['Overview', 'Discoveries', 'Unsent', 'Answers', 'Quest entries', 'Reports', 'Suspicious', 'Categories', 'Quests', 'Blocklist'] as const;

export default function Admin() {
  useSeo('Admin', undefined, { noindex: true });
  const [role, setRole] = useState<Role | null | undefined>(undefined);
  const [tab, setTab] = useState<typeof TABS[number]>('Overview');
  useEffect(() => { api<{ role: Role }>('/api/v1/admin/me').then(r => setRole(r.role)).catch(() => setRole(null)); }, []);
  if (role === undefined) return <Loading />;
  if (!role) return <Login onLogin={setRole} />;
  return (
    <Page className="pt-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <h1 className="display text-4xl">Control room</h1>
        <div className="flex items-center gap-3 mono-label"><span>Signed in as <span className="text-acid">{role}</span></span><button onClick={async () => { await api('/api/v1/admin/logout', { body: {} }); setRole(null); }} className="link-u">Log out</button></div>
      </div>
      <nav className="flex gap-1 overflow-x-auto no-scrollbar border-b border-line py-2" aria-label="Admin sections">
        {TABS.map(t => <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t} className="btn-ghost shrink-0 px-3 py-1.5 text-[10px]">{t}</button>)}
      </nav>
      <div className="pt-6">
        {tab === 'Overview' && <Overview />}
        {tab === 'Discoveries' && <Discoveries role={role} />}
        {tab === 'Unsent' && <TextQueue kind="unsent" />}
        {tab === 'Answers' && <TextQueue kind="answers" />}
        {tab === 'Quest entries' && <QuestEntries />}
        {tab === 'Reports' && <Reports />}
        {tab === 'Suspicious' && <Suspicious role={role} />}
        {tab === 'Categories' && <Categories role={role} />}
        {tab === 'Quests' && <Quests role={role} />}
        {tab === 'Blocklist' && <Blocklist role={role} />}
      </div>
    </Page>
  );
}

function Login({ onLogin }: { onLogin: (r: Role) => void }) {
  const [pw, setPw] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    try { const r = await api<{ role: Role }>('/api/v1/admin/login', { body: { password: pw, turnstileToken: token } }); onLogin(r.role); }
    catch (e) { setErr((e as ApiErr).message); }
  };
  return (
    <Page className="py-20">
      <form onSubmit={submit} className="mx-auto max-w-sm border border-line p-6 space-y-4">
        <p className="mono-label">Restricted</p>
        <h1 className="display text-4xl">Admin login</h1>
        <input type="password" value={pw} onChange={e => setPw(e.target.value)} placeholder="Password" className="field" autoComplete="current-password" aria-label="Password" />
        <Turnstile onToken={setToken} />
        {err && <p className="text-sm text-warn" role="alert">{err}</p>}
        <button disabled={!pw} className="btn-acid w-full py-3 text-xs disabled:opacity-40">Enter</button>
      </form>
    </Page>
  );
}

function Stat({ k, v, hi }: { k: string; v: unknown; hi?: boolean }) {
  return <div className="border border-line p-4"><p className={`display text-4xl ${hi ? 'text-acid' : ''}`}>{String(v ?? 0)}</p><p className="mono-label mt-1">{k}</p></div>;
}
function Overview() {
  const { data, error, loading } = useApi<{ counts: Record<string, number>; daily: { day: string; type: string; n: number }[]; refHosts: { ref_host: string; n: number }[]; topShares: { target_type: string; target_id: string; shares: number; visits: number }[]; channels: { channel: string; shares: number; visits: number }[]; topOpened: { slug: string; title: string; open_count: number; reaction_count: number; save_count: number }[]; log: { role: string; action: string; target: string; created_at: number }[]; config: Record<string, boolean> }>('/api/v1/admin/overview');
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox error={error} />;
  const c = data.counts;
  const days = [...new Set(data.daily.map(d => d.day))];
  const types = ['visit', 'stumble', 'open', 'share', 'referral_visit', 'submit'];
  const max = Math.max(1, ...data.daily.map(d => d.n));
  return (
    <div className="space-y-10">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-7">
        <Stat k="Pending discoveries" v={c.pending} hi={c.pending > 0} /><Stat k="Unsent pending" v={c.unsent_pending} hi={c.unsent_pending > 0} /><Stat k="Answers held" v={c.answers_pending} /><Stat k="Open reports" v={c.open_reports} hi={c.open_reports > 0} />
        <Stat k="Approved" v={c.approved} /><Stat k="Identities" v={c.users} /><Stat k="Returning identities" v={c.returning_users} />
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-7">
        <Stat k="Visits 7d" v={c.visits_7d} /><Stat k="Stumbles 7d" v={c.stumbles_7d} /><Stat k="Opens 7d" v={c.opens_7d} /><Stat k="Shares 7d" v={c.shares_7d} /><Stat k="Referral visits 7d" v={c.referral_visits_7d} /><Stat k="Submissions 7d" v={c.submits_7d} /><Stat k="New identities 7d" v={c.new_users_7d} />
      </div>
      <div>
        <p className="mono-label mb-3">Last 14 days</p>
        {days.length === 0 ? <p className="text-mute text-sm">No events yet.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm font-mono">
            <thead><tr className="text-left text-mute"><th className="py-2 pr-4">Day</th>{types.map(t => <th key={t} className="pr-4">{t}</th>)}</tr></thead>
            <tbody>{days.map(d => <tr key={d} className="border-t border-line"><td className="py-2 pr-4">{d}</td>{types.map(t => { const n = data.daily.find(x => x.day === d && x.type === t)?.n || 0; return <td key={t} className="pr-4"><span className="inline-block h-2 bg-acid align-middle mr-2" style={{ width: `${(n / max) * 80}px` }} />{n}</td>; })}</tr>)}</tbody>
          </table></div>
        )}
      </div>
      <div className="grid gap-8 lg:grid-cols-3">
        <div><p className="mono-label mb-3">Referring sites (30d)</p><ul className="text-sm space-y-1">{data.refHosts.map(r => <li key={r.ref_host} className="flex justify-between border-b border-line py-1"><span>{r.ref_host}</span><span className="font-mono">{r.n}</span></li>)}{!data.refHosts.length && <li className="text-mute">None yet</li>}</ul></div>
        <div><p className="mono-label mb-3">Share channels (all time)</p><ul className="text-sm space-y-1">{data.channels.map(r => <li key={r.channel} className="flex justify-between border-b border-line py-1"><span>{r.channel}</span><span className="font-mono">{r.shares} shares · {r.visits || 0} visits</span></li>)}{!data.channels.length && <li className="text-mute">None yet</li>}</ul></div>
        <div><p className="mono-label mb-3">Top shared (30d)</p><ul className="text-sm space-y-1">{data.topShares.map(r => <li key={r.target_type + r.target_id} className="flex justify-between border-b border-line py-1"><span>{r.target_type} #{r.target_id}</span><span className="font-mono">{r.shares} / {r.visits || 0}</span></li>)}{!data.topShares.length && <li className="text-mute">None yet</li>}</ul></div>
      </div>
      <div className="grid gap-8 lg:grid-cols-2">
        <div><p className="mono-label mb-3">Most opened discoveries</p><ul className="text-sm">{data.topOpened.map(r => <li key={r.slug} className="flex justify-between border-b border-line py-1.5"><Link to={`/d/${r.slug}`} className="link-u truncate">{r.title}</Link><span className="font-mono shrink-0 ml-3">{r.open_count} opens · {r.reaction_count} react · {r.save_count} saves</span></li>)}</ul></div>
        <div><p className="mono-label mb-3">Moderation log</p><ul className="text-sm font-mono">{data.log.map((l, i) => <li key={i} className="flex justify-between border-b border-line py-1.5"><span>{l.role} · {l.action} {l.target}</span><span className="text-mute">{ago(l.created_at)}</span></li>)}</ul></div>
      </div>
      <div><p className="mono-label mb-3">Deployment bindings</p><div className="flex flex-wrap gap-2">{Object.entries(data.config).map(([k, v]) => <span key={k} className={`border px-3 py-1 font-mono text-xs ${v ? 'border-acid text-acid' : 'border-warn/60 text-warn'}`}>{k}: {v ? 'on' : 'not configured'}</span>)}</div></div>
    </div>
  );
}

type AdminDisc = Discovery & { created_by: string | null; safety_status: string; meta_status: string; report_count: number; moderation_note: string | null; open_count: number };
function Discoveries({ role }: { role: Role }) {
  const { toast } = useSession();
  const [status, setStatus] = useState('pending');
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useApi<{ items: AdminDisc[] }>(`/api/v1/admin/discoveries?status=${status}&q=${encodeURIComponent(q)}`, [status, q]);
  const cats = useApi<{ items: { slug: string; name: string }[] }>('/api/v1/categories');
  const [editing, setEditing] = useState<AdminDisc | null>(null);
  const act = async (id: number, action: string, extra: Record<string, unknown> = {}) => {
    try { await api(`/api/v1/admin/discoveries/${id}`, { body: { action, ...extra } }); toast(`${action} ✓`); reload(); setEditing(null); }
    catch (e) { toast((e as Error).message); }
  };
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-5">
        {['pending', 'approved', 'rejected', 'removed'].map(s => <button key={s} onClick={() => setStatus(s)} aria-pressed={status === s} className="btn-ghost px-3 py-1.5 text-[10px]">{s}</button>)}
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search title or URL" className="field py-1.5 text-sm max-w-xs ml-auto" />
      </div>
      {loading && <Loading />}<ErrorBox error={error} retry={reload} />
      {data?.items.length === 0 && <Empty title="Queue is clear" />}
      <div className="space-y-3">
        {data?.items.map(d => (
          <article key={d.id} className="grid gap-4 border border-line p-4 md:grid-cols-[200px_1fr_auto]">
            <Preview src={d.imageUrl} seed={d.slug} className="aspect-[16/10] w-full border border-line" />
            <div className="min-w-0">
              {editing?.id === d.id ? (
                <EditForm d={d} cats={cats.data?.items || []} onSave={x => act(d.id, 'edit', x)} onCancel={() => setEditing(null)} />
              ) : (<>
                <p className="mono-label">#{d.id} · {d.category.name} · by {d.submittedBy} ({d.created_by || 'seed'}) · {ago(d.createdAt)} · {d.source}</p>
                <p className="mt-1 font-display text-xl font-bold">{d.title}</p>
                <a href={d.url} target="_blank" rel="noopener noreferrer nofollow" className="font-mono text-xs text-acid break-all inline-flex items-center gap-1">{d.url}<ArrowUpRight size={12} /></a>
                <p className="mt-2 text-sm text-mute">{d.description}</p>
                <p className="mt-2 font-mono text-[11px] text-mute">safety: <span className={d.safety_status === 'flagged' ? 'text-warn' : ''}>{d.safety_status}</span> · meta: {d.meta_status} · reports: {d.report_count} · opens: {d.open_count}{d.tags.length ? ' · tags: ' + d.tags.map(t => t.name).join(', ') : ''}{d.featured ? ' · FEATURED' : ''}</p>
                {d.moderation_note && <p className="mt-1 text-xs">note: {d.moderation_note}</p>}
              </>)}
            </div>
            <div className="flex flex-row md:flex-col gap-1.5 flex-wrap">
              {d.status !== 'approved' && <button onClick={() => act(d.id, 'approve')} className="btn-acid px-3 py-2 text-[10px]">Approve</button>}
              {d.status === 'pending' && <button onClick={() => act(d.id, 'reject', { note: prompt('Reason (optional)') || '' })} className="btn-ghost px-3 py-2 text-[10px]">Reject</button>}
              {d.status === 'approved' && <button onClick={() => act(d.id, 'remove', { note: prompt('Reason (optional)') || '' })} className="btn-ghost px-3 py-2 text-[10px] hover:text-warn">Remove</button>}
              {d.status === 'approved' && role === 'admin' && <button onClick={() => act(d.id, d.featured ? 'unfeature' : 'feature')} className="btn-ghost px-3 py-2 text-[10px]">{d.featured ? 'Unfeature' : 'Feature'}</button>}
              <button onClick={() => setEditing(d)} className="btn-ghost px-3 py-2 text-[10px]">Edit</button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
function EditForm({ d, cats, onSave, onCancel }: { d: AdminDisc; cats: { slug: string; name: string }[]; onSave: (x: Record<string, unknown>) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(d.title); const [desc, setDesc] = useState(d.description); const [cat, setCat] = useState(d.category.slug); const [img, setImg] = useState(d.imageUrl || '');
  return (
    <div className="space-y-2">
      <input value={title} onChange={e => setTitle(e.target.value)} className="field py-2 text-sm" aria-label="Title" />
      <textarea value={desc} onChange={e => setDesc(e.target.value)} rows={3} className="field py-2 text-sm" aria-label="Description" />
      <select value={cat} onChange={e => setCat(e.target.value)} className="field py-2 text-sm bg-ink" aria-label="Category">{cats.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>
      <input value={img} onChange={e => setImg(e.target.value)} placeholder="https:// image URL (blank for plate)" className="field py-2 text-sm" aria-label="Image URL" />
      <div className="flex gap-2"><button onClick={() => onSave({ title, description: desc, category: cat, imageUrl: img || null })} className="btn-acid px-3 py-2 text-[10px]">Save</button><button onClick={onCancel} className="btn-ghost px-3 py-2 text-[10px]">Cancel</button></div>
    </div>
  );
}

function TextQueue({ kind }: { kind: 'unsent' | 'answers' }) {
  const { toast } = useSession();
  const [status, setStatus] = useState('pending');
  const { data, loading, error, reload } = useApi<{ items: { id: number; user_id: string; text: string; toLabel?: string; question?: string; status: string; report_count: number; created_at: number }[] }>(`/api/v1/admin/text/${kind}?status=${status}`, [kind, status]);
  const act = async (id: number, s: string) => { try { await api(`/api/v1/admin/text/${kind}/${id}`, { body: { status: s } }); reload(); } catch (e) { toast((e as Error).message); } };
  return (
    <div>
      <div className="flex gap-2 mb-5">{['pending', 'hidden', 'approved', 'rejected'].map(s => <button key={s} onClick={() => setStatus(s)} aria-pressed={status === s} className="btn-ghost px-3 py-1.5 text-[10px]">{s}</button>)}</div>
      {loading && <Loading />}<ErrorBox error={error} retry={reload} />
      {data?.items.length === 0 && <Empty title="Nothing here" />}
      <div className="grid gap-3 md:grid-cols-2">
        {data?.items.map(m => (
          <article key={m.id} className="border border-line p-4">
            <p className="mono-label">#{m.id} · {m.user_id} · {ago(m.created_at)} · reports {m.report_count}{m.toLabel ? ` · to: ${m.toLabel}` : ''}</p>
            {m.question && <p className="mt-1 text-xs text-mute">Q: {m.question}</p>}
            <p className="mt-2 whitespace-pre-line">{m.text}</p>
            <div className="mt-3 flex gap-1.5">
              {m.status !== 'approved' && <button onClick={() => act(m.id, 'approved')} className="btn-acid px-3 py-1.5 text-[10px]">Approve</button>}
              {m.status !== 'rejected' && <button onClick={() => act(m.id, 'rejected')} className="btn-ghost px-3 py-1.5 text-[10px]">Reject</button>}
              {m.status === 'approved' && <button onClick={() => act(m.id, 'hidden')} className="btn-ghost px-3 py-1.5 text-[10px]">Hide</button>}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function QuestEntries() {
  const { toast } = useSession();
  const { data, loading, reload } = useApi<{ items: { id: number; status: string; quest: string; active_date: string; title: string; slug: string; url: string; discovery_status: string }[] }>('/api/v1/admin/quest-submissions');
  const act = async (id: number, status: string) => { try { await api(`/api/v1/admin/quest-submissions/${id}`, { body: { status } }); reload(); } catch (e) { toast((e as Error).message); } };
  if (loading) return <Loading />;
  if (!data?.items.length) return <Empty title="No quest entries yet" />;
  return (
    <table className="w-full text-sm">
      <thead><tr className="text-left mono-label"><th className="py-2">Day</th><th>Entry</th><th>Discovery</th><th>Entry status</th><th /></tr></thead>
      <tbody>{data.items.map(q => (
        <tr key={q.id} className="border-t border-line align-top">
          <td className="py-2 font-mono text-xs">{q.active_date}</td>
          <td><Link to={`/d/${q.slug}`} className="link-u">{q.title}</Link><p className="text-xs text-mute">{q.quest}</p></td>
          <td className="font-mono text-xs">{q.discovery_status}</td><td className="font-mono text-xs">{q.status}</td>
          <td className="flex gap-1 py-2">{['approved', 'featured', 'rejected'].map(s => <button key={s} onClick={() => act(q.id, s)} disabled={q.status === s} className="btn-ghost px-2 py-1 text-[10px] disabled:opacity-30">{s}</button>)}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

function Reports() {
  const { toast } = useSession();
  const [status, setStatus] = useState('open');
  const { data, loading, reload } = useApi<{ items: { id: number; target_type: string; target_id: number; reason: string; details: string; created_at: number; preview: string | null; author: string | null; reporter: string | null }[] }>(`/api/v1/admin/reports?status=${status}`, [status]);
  const act = async (id: number, s: string, removeTarget = false) => { try { await api(`/api/v1/admin/reports/${id}`, { body: { status: s, removeTarget } }); reload(); } catch (e) { toast((e as Error).message); } };
  return (
    <div>
      <div className="flex gap-2 mb-5">{['open', 'resolved', 'dismissed'].map(s => <button key={s} onClick={() => setStatus(s)} aria-pressed={status === s} className="btn-ghost px-3 py-1.5 text-[10px]">{s}</button>)}</div>
      {loading && <Loading />}
      {data?.items.length === 0 && <Empty title="No reports" />}
      <div className="space-y-2">{data?.items.map(r => (
        <article key={r.id} className="border border-line p-4">
          <p className="mono-label">#{r.id} · {r.target_type} #{r.target_id} · <span className="text-warn">{r.reason}</span> · author {r.author || '—'} · reporter {r.reporter || '—'} · {ago(r.created_at)}</p>
          <p className="mt-2 text-sm whitespace-pre-line line-clamp-4">{r.preview || '(deleted)'}</p>
          {r.details && <p className="mt-1 text-xs text-mute">“{r.details}”</p>}
          {status === 'open' && <div className="mt-3 flex gap-1.5"><button onClick={() => act(r.id, 'resolved', true)} className="btn-acid px-3 py-1.5 text-[10px]">Remove content</button><button onClick={() => act(r.id, 'dismissed')} className="btn-ghost px-3 py-1.5 text-[10px]">Dismiss</button></div>}
        </article>
      ))}</div>
    </div>
  );
}

function Suspicious({ role }: { role: Role }) {
  const { toast } = useSession();
  const { data, loading, reload } = useApi<{ items: { id: string; alias: string; status: string; created_at: number; submits: number; rejected: number; unsent: number; reports_filed: number; reactions: number; reports_against: number }[] }>('/api/v1/admin/suspicious');
  const ban = async (id: string, banned: boolean) => { if (banned && !confirm('Suspend this identity? Their pending content is rejected.')) return; try { await api(`/api/v1/admin/users/${id}/ban`, { body: { banned } }); reload(); } catch (e) { toast((e as Error).message); } };
  if (loading) return <Loading />;
  if (!data?.items.length) return <Empty title="Nothing unusual in the last 24h" />;
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead><tr className="text-left mono-label"><th className="py-2">Identity</th><th>Status</th><th>Submits 24h</th><th>Rejected</th><th>Unsent 24h</th><th>Reports filed</th><th>Reports against</th><th>Reactions 24h</th><th /></tr></thead>
      <tbody>{data.items.map(u => (
        <tr key={u.id} className="border-t border-line font-mono text-xs">
          <td className="py-2">{u.alias}<br /><span className="text-mute">{u.id}</span></td><td className={u.status === 'banned' ? 'text-warn' : ''}>{u.status}</td>
          <td>{u.submits}</td><td>{u.rejected}</td><td>{u.unsent}</td><td>{u.reports_filed}</td><td>{u.reports_against}</td><td>{u.reactions}</td>
          <td>{role === 'admin' && <button onClick={() => ban(u.id, u.status !== 'banned')} className="btn-ghost px-2 py-1 text-[10px]">{u.status === 'banned' ? 'Unban' : 'Ban'}</button>}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

function Categories({ role }: { role: Role }) {
  const { toast } = useSession();
  const { data, reload } = useApi<{ items: { id: number; name: string; slug: string; description: string; sort: number; count: number }[] }>('/api/v1/admin/categories');
  const [name, setName] = useState(''); const [desc, setDesc] = useState('');
  const save = async (id: number | null, body: Record<string, unknown>) => { try { await api(`/api/v1/admin/categories${id ? '/' + id : ''}`, { body }); reload(); setName(''); setDesc(''); } catch (e) { toast((e as Error).message); } };
  return (
    <div className="space-y-6">
      <table className="w-full text-sm"><tbody>{data?.items.map(c => (
        <tr key={c.id} className="border-t border-line"><td className="py-2 font-mono text-xs">{c.sort}</td><td className="font-bold">{c.name}</td><td className="text-mute">{c.description}</td><td className="font-mono text-xs">{c.count}</td>
          <td>{role === 'admin' && <button onClick={() => { const n = prompt('Name', c.name); const d = prompt('Description', c.description); if (n) save(c.id, { name: n, description: d || '', sort: c.sort }); }} className="btn-ghost px-2 py-1 text-[10px]">Edit</button>}</td></tr>
      ))}</tbody></table>
      {role === 'admin' && <form onSubmit={e => { e.preventDefault(); save(null, { name, description: desc, sort: (data?.items.length || 0) }); }} className="flex flex-wrap gap-2 max-w-2xl"><input value={name} onChange={e => setName(e.target.value)} placeholder="New category" className="field py-2 text-sm flex-1" /><input value={desc} onChange={e => setDesc(e.target.value)} placeholder="Description" className="field py-2 text-sm flex-1" /><button className="btn-acid px-4 text-[10px]">Add</button></form>}
    </div>
  );
}

function Quests({ role }: { role: Role }) {
  const { toast } = useSession();
  const { data, reload } = useApi<{ quests: { id: number; title: string; description: string; active_date: string }[]; questions: { id: number; question: string; active_date: string }[] }>('/api/v1/admin/quests');
  const [kind, setKind] = useState<'quest' | 'question'>('quest'); const [date, setDate] = useState(new Date().toISOString().slice(0, 10)); const [title, setTitle] = useState(''); const [desc, setDesc] = useState('');
  const save = async (e: React.FormEvent) => { e.preventDefault(); try { await api('/api/v1/admin/quests', { body: { kind, date, title, description: desc } }); toast('Saved'); reload(); setTitle(''); setDesc(''); } catch (e) { toast((e as Error).message); } };
  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_1fr_340px]">
      <div><p className="mono-label mb-3">Daily quests (from 7 days ago)</p><ul className="text-sm">{data?.quests.map(q => <li key={q.id} className="border-b border-line py-2"><span className="font-mono text-xs text-mute mr-3">{q.active_date}</span>{q.title}</li>)}</ul></div>
      <div><p className="mono-label mb-3">Same Thought questions</p><ul className="text-sm">{data?.questions.map(q => <li key={q.id} className="border-b border-line py-2"><span className="font-mono text-xs text-mute mr-3">{q.active_date}</span>{q.question}</li>)}</ul></div>
      {role === 'admin' && (
        <form onSubmit={save} className="border border-line p-4 space-y-3 self-start">
          <p className="mono-label">Schedule or replace</p>
          <div className="grid grid-cols-2 gap-2">{(['quest', 'question'] as const).map(k => <button type="button" key={k} onClick={() => setKind(k)} aria-pressed={kind === k} className="btn-ghost py-1.5 text-[10px]">{k}</button>)}</div>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className="field py-2 text-sm" aria-label="Date" />
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder={kind === 'quest' ? 'Quest title' : 'Question'} className="field py-2 text-sm" />
          {kind === 'quest' && <input value={desc} onChange={e => setDesc(e.target.value)} placeholder="Short description" className="field py-2 text-sm" />}
          <button className="btn-acid w-full py-2 text-[10px]">Save</button>
        </form>
      )}
    </div>
  );
}

function Blocklist({ role }: { role: Role }) {
  const { toast } = useSession();
  const { data, reload } = useApi<{ items: { domain: string; reason: string; created_at: number }[] }>('/api/v1/admin/blocklist');
  const [domain, setDomain] = useState(''); const [reason, setReason] = useState('');
  const add = async (e: React.FormEvent) => { e.preventDefault(); if (!confirm(`Block ${domain}? All its discoveries are removed.`)) return; try { await api('/api/v1/admin/blocklist', { body: { domain, reason } }); setDomain(''); setReason(''); reload(); } catch (e) { toast((e as Error).message); } };
  return (
    <div className="space-y-6 max-w-3xl">
      <p className="text-sm text-mute">Blocking a domain removes every discovery on it (and its subdomains) and stops new submissions.</p>
      {role === 'admin' && <form onSubmit={add} className="flex flex-wrap gap-2"><input value={domain} onChange={e => setDomain(e.target.value)} placeholder="bad-domain.com" className="field py-2 text-sm flex-1" /><input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason" className="field py-2 text-sm flex-1" /><button className="btn-acid px-4 text-[10px]">Block</button></form>}
      <ul className="text-sm">{data?.items.map(b => <li key={b.domain} className="flex justify-between border-b border-line py-2"><span className="font-mono">{b.domain}</span><span className="text-mute">{b.reason} · {ago(b.created_at)}</span></li>)}{data?.items.length === 0 && <li className="text-mute">No blocked domains.</li>}</ul>
    </div>
  );
}
