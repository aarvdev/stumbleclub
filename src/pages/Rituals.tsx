import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { api, ApiErr, ago, type Discovery } from '../lib/api';
import { useApi, useSeo } from '../lib/hooks';
import { useSession } from '../lib/session';
import { Page, PageHead } from '../components/Layout';
import { DiscoveryCard, Empty, ErrorBox, Loading, ReportButton, SectionHead, ShareButton } from '../components/UI';
import { Turnstile, useTurnstileRequired } from '../components/Turnstile';
import { SubmitForm } from './Create';

// ================================================================ DAILY QUEST
interface QuestRes { quest: { id: number; title: string; description: string; date: string }; items: Discovery[]; pendingCount: number; mine: { title: string; slug: string; status: string }[] }
export function Daily() {
  const { date } = useParams();
  const isArchive = !!date;
  const { data, error, loading, reload, setData } = useApi<QuestRes>(isArchive ? `/api/v1/quests/day/${date}` : '/api/v1/quests/today', [date]);
  const archive = useApi<{ items: { id: number; title: string; date: string; entries: number }[] }>('/api/v1/quests/archive');
  useSeo(data ? `Daily quest: ${data.quest.title}` : 'Daily internet quest', data?.quest.description || 'A new internet discovery challenge every day.');
  const [open, setOpen] = useState(false);
  if (loading && !data) return <Loading />;
  return (
    <Page>
      <ErrorBox error={error} retry={reload} />
      {data && (
        <>
          <div className="border-b border-line pb-10 pt-10 md:pt-16">
            <p className="mono-label"><span className="text-acid">●</span> {isArchive ? 'From the archive' : 'Daily internet quest'} · {data.quest.date} (UTC)</p>
            <h1 className="display mt-6 text-[clamp(2.8rem,9vw,8rem)]">{data.quest.title}</h1>
            <p className="mt-5 max-w-2xl text-lg text-mute">{data.quest.description}</p>
            <div className="mt-8 flex flex-wrap gap-2">
              {!isArchive && <button onClick={() => setOpen(o => !o)} className="btn-acid flex items-center gap-2 px-6 py-4 text-xs">{open ? 'Close' : 'Answer the quest'} <ArrowRight size={16} /></button>}
              <ShareButton target={{ type: 'quest', id: data.quest.date, path: `/daily/${data.quest.date}`, text: `Today's internet quest: ${data.quest.title}\n\nWhat would you submit?`, card: { kicker: `Daily internet quest · ${data.quest.date}`, title: data.quest.title, sub: data.quest.description, seed: data.quest.date } }} />
            </div>
            {data.mine.length > 0 && (
              <ul className="mt-6 space-y-1 text-sm">
                {data.mine.map(m => <li key={m.slug} className="font-mono text-xs"><span className="text-acid">Your entry:</span> <Link to={`/d/${m.slug}`} className="link-u">{m.title}</Link> — {m.status === 'pending' ? 'waiting for review' : m.status}</li>)}
              </ul>
            )}
          </div>
          {open && !isArchive && (
            <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="border-b border-line py-10">
              <SubmitForm endpoint={`/api/v1/quests/${data.quest.id}/submit`} cta="Submit to today's quest" onDone={() => reload()} />
            </motion.div>
          )}
          <section className="pt-12">
            <SectionHead index="Community entries" title={`${data.items.length} approved`} note={data.pendingCount ? `${data.pendingCount} waiting for review` : undefined} />
            {data.items.length === 0 ? <Empty title="No entries yet">{isArchive ? 'Nobody answered this one.' : 'Approved entries appear here. Yours could be first.'}</Empty> : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.items.map((d, i) => (
                  <div key={d.id} className="relative">
                    {d.questFeatured && <span className="absolute -top-2 left-3 z-10 bg-acid px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-ink">Featured pick</span>}
                    <DiscoveryCard d={d} index={i + 1} onChange={n => setData(s => s && { ...s, items: s.items.map(x => x.id === n.id ? { ...n, questFeatured: x.questFeatured } : x) })} />
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
      <section className="pt-20">
        <SectionHead index="Archive" title="Past quests" />
        <ul className="divide-y divide-line border-y border-line">
          {archive.data?.items.map(q => (
            <li key={q.id}><Link to={q.date === new Date().toISOString().slice(0, 10) ? '/daily' : `/daily/${q.date}`} className="flex items-center gap-4 py-3 hover:text-acid">
              <span className="font-mono text-xs text-mute w-24 shrink-0">{q.date}</span><span className="flex-1 font-display font-bold">{q.title}</span><span className="mono-label">{q.entries} entries</span>
            </Link></li>
          ))}
        </ul>
      </section>
    </Page>
  );
}

// ================================================================ SAME THOUGHT
interface STRes {
  question: { id: number; text: string; date: string }; answered: boolean; totalAnswers: number;
  mine?: { answer: string; status: string } | null; answers?: { id: number; answer: string }[];
  themes?: { word: string; count: number }[]; closest?: { id: number; answer: string; shared: string[] }[];
}
function highlight(text: string, words: string[]) {
  if (!words.length) return text;
  const re = new RegExp(`\\b(${words.map(w => w.replace(/[^a-z]/g, '')).filter(Boolean).join('|')})\\w*`, 'gi');
  const parts = text.split(re);
  return parts.map((p, i) => (i % 2 === 1 ? <mark key={i} className="bg-acid/90 text-ink px-0.5">{p}</mark> : p));
}
export function SameThought() {
  const { data, error, loading, reload } = useApi<STRes>('/api/v1/same-thought/today');
  const { toast } = useSession();
  const [answer, setAnswer] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const needTs = useTurnstileRequired();
  useSeo('Same Thought', 'Strangers answer the same question every day. Answer first, then see who thought the same thing.');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { const r = await api<{ status: string }>('/api/v1/same-thought/answer', { body: { answer, turnstileToken: token } }); if (r.status === 'pending') toast('Held for a quick human check'); await reload(); }
    catch (e) { setErr((e as ApiErr).message); } finally { setBusy(false); }
  };
  if (loading && !data) return <Loading />;
  return (
    <Page>
      <ErrorBox error={error} retry={reload} />
      {data && (
        <>
          <div className="pt-10 md:pt-16 pb-10 border-b border-line">
            <p className="mono-label"><span className="text-acid">●</span> Same Thought · {data.question.date} · {data.totalAnswers} {data.totalAnswers === 1 ? 'stranger has' : 'strangers have'} answered</p>
            <h1 className="mt-6 font-display text-[clamp(2.4rem,6.5vw,6rem)] font-bold leading-[.95] tracking-tight">“{data.question.text}”</h1>
          </div>
          {!data.answered ? (
            <form onSubmit={submit} className="max-w-3xl py-10">
              <label htmlFor="st" className="mono-label">Answer first. Everyone else's answers unlock after yours.</label>
              <textarea id="st" value={answer} onChange={e => setAnswer(e.target.value)} maxLength={280} rows={4} placeholder="Type honestly. It's anonymous." className="field mt-3 text-xl font-display" />
              <div className="mt-2 flex justify-between mono-label"><span>No names, links or personal details.</span><span>{answer.length}/280</span></div>
              <div className="mt-4"><Turnstile onToken={setToken} /></div>
              {err && <p role="alert" className="mt-4 border border-warn/60 px-4 py-3 text-sm text-warn">{err}</p>}
              <button disabled={answer.trim().length < 3 || busy || (needTs && !token)} className="btn-acid mt-6 flex items-center gap-2 px-6 py-4 text-xs disabled:opacity-40">Reveal the others <ArrowRight size={16} /></button>
            </form>
          ) : (
            <div className="py-10 space-y-14">
              {data.mine && (
                <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
                  <div className="border border-acid p-6">
                    <p className="mono-label text-acid">You said</p>
                    <p className="mt-3 font-display text-2xl font-bold leading-tight">{data.mine.answer}</p>
                    {data.mine.status !== 'approved' && <p className="mt-3 text-xs text-mute">Only you can see this until a moderator approves it.</p>}
                    <div className="mt-5"><ShareButton target={{ type: 'same_thought', id: data.question.date, path: '/same-thought', text: `Strangers are all answering: "${data.question.text}"\n\nAdd yours on STUMBLE CLUB.`, card: { kicker: `Same Thought · ${data.question.date}`, title: data.question.text, sub: `${data.totalAnswers} strangers answered`, seed: data.question.date, quote: true } }} /></div>
                  </div>
                  <div>
                    <p className="mono-label mb-3">Closest real answers to yours</p>
                    {data.closest && data.closest.length > 0 ? (
                      <ul className="space-y-2">{data.closest.map(c => <li key={c.id} className="border border-line p-4"><p>{highlight(c.answer, c.shared)}</p><p className="mono-label mt-2">shared words: {c.shared.join(', ')}</p></li>)}</ul>
                    ) : <p className="text-mute border border-dashed border-line-hi p-5">Nobody has used the same words as you yet. You might be the only one who thought of it. Check back later today.</p>}
                  </div>
                </div>
              )}
              {data.themes && data.themes.length > 0 && (
                <div>
                  <p className="mono-label mb-4">Words strangers keep repeating (counted from real answers)</p>
                  <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
                    {data.themes.map((t, i) => <span key={t.word} className="font-display font-bold tracking-tight" style={{ fontSize: `${Math.max(1.2, 3.4 - i * .3)}rem`, color: i === 0 ? '#C8FF45' : undefined }}>{t.word}<sup className="font-mono text-xs text-mute ml-1">{t.count}</sup></span>)}
                  </div>
                </div>
              )}
              <div>
                <SectionHead index="Side by side" title="What everyone else said" />
                {data.answers && data.answers.length > 0 ? (
                  <div className="columns-1 gap-3 md:columns-2 lg:columns-3">
                    {data.answers.map(a => (
                      <div key={a.id} className="mb-3 break-inside-avoid border border-line p-5">
                        <p className="text-lg leading-snug">{a.answer}</p>
                        <div className="mt-3 flex justify-end"><ReportButton type="answer" id={a.id} small /></div>
                      </div>
                    ))}
                  </div>
                ) : <Empty title="You're early">No other answers have been approved yet today. Come back later to see who thought the same.</Empty>}
              </div>
            </div>
          )}
        </>
      )}
    </Page>
  );
}

// ================================================================ UNSENT
interface UnsentMsg { id: number; toLabel: string; message: string; reactions: number; created_at: number; myReactions: string[] }
const UREACT = [['felt', 'Felt this'], ['same', 'Same'], ['hope', 'Hope they know']] as const;
function UnsentCard({ m, onReact }: { m: UnsentMsg; onReact: (m: UnsentMsg) => void }) {
  const { toast } = useSession();
  const react = async (k: string) => {
    try { const r = await api<{ active: boolean; reactions: number }>(`/api/v1/unsent/${m.id}/react`, { body: { type: k } }); onReact({ ...m, reactions: r.reactions, myReactions: r.active ? [...m.myReactions, k] : m.myReactions.filter(x => x !== k) }); }
    catch (e) { toast((e as Error).message); }
  };
  return (
    <article className="mb-3 break-inside-avoid border border-line bg-surface/30 p-6">
      <p className="mono-label">to: <span className="text-paper normal-case tracking-normal font-sans text-sm">{m.toLabel || 'someone'}</span></p>
      <p className="mt-4 whitespace-pre-line font-display text-xl leading-snug">{m.message}</p>
      <div className="mt-5 flex flex-wrap items-center gap-1.5">
        {UREACT.map(([k, l]) => <button key={k} onClick={() => react(k)} aria-pressed={m.myReactions.includes(k)} className="btn-ghost px-2 py-1 text-[10px]">{l}</button>)}
        {m.reactions > 0 && <span className="mono-label ml-1">{m.reactions}</span>}
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
        <span className="mono-label">{ago(m.created_at)}</span>
        <div className="flex items-center gap-4">
          <ShareButton className="!px-2 !py-1 !text-[10px]" target={{ type: 'unsent', id: String(m.id), path: `/unsent#m${m.id}`, text: 'Someone wrote something they never said.\n\nRead it on STUMBLE CLUB.', card: { kicker: `Unsent · to ${m.toLabel || 'someone'}`, title: m.message.length > 220 ? m.message.slice(0, 217) + '…' : m.message, seed: 'unsent' + m.id, quote: true, footer: 'Things people never said.' } }} />
          <ReportButton type="unsent" id={m.id} small />
        </div>
      </div>
    </article>
  );
}
export function Unsent() {
  useSeo('Unsent', 'Anonymous messages people never sent. Moderated, kind, and never about identifiable people.');
  const { data, setData, error, loading, reload } = useApi<{ items: UnsentMsg[]; nextCursor: string | null }>('/api/v1/unsent');
  const [msg, setMsg] = useState('');
  const [to, setTo] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [tsKey, setTsKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const needTs = useTurnstileRequired();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { const r = await api<{ message: string }>('/api/v1/unsent', { body: { message: msg, toLabel: to, turnstileToken: token } }); setSent(r.message); setMsg(''); setTo(''); }
    catch (e) { setErr((e as ApiErr).message); setTsKey(k => k + 1); setToken(null); } finally { setBusy(false); }
  };
  const more = async () => {
    if (!data?.nextCursor) return;
    const r = await api<{ items: UnsentMsg[]; nextCursor: string | null }>(`/api/v1/unsent?cursor=${data.nextCursor}`);
    setData({ items: [...data.items, ...r.items], nextCursor: r.nextCursor });
  };
  return (
    <Page>
      <PageHead kicker="Anonymous · moderated" title={<>Unsent<span className="text-acid">.</span></>}>
        Write the thing you never said to someone. It's released anonymously, read by a human moderator first, and never points at an identifiable person.
      </PageHead>
      <div className="grid gap-10 pt-10 lg:grid-cols-[1fr_2fr]">
        <div className="lg:sticky lg:top-24 self-start">
          {sent ? (
            <div className="border border-acid p-6"><p className="display text-3xl">Released.</p><p className="mt-3 text-sm text-mute">{sent}</p><button onClick={() => setSent(null)} className="btn-ghost mt-5 px-4 py-2 text-[11px]">Write another</button></div>
          ) : (
            <form onSubmit={submit} className="border border-line p-5 space-y-4">
              <div>
                <label htmlFor="u-to" className="mono-label">To (a role, never a name)</label>
                <input id="u-to" value={to} onChange={e => setTo(e.target.value)} maxLength={40} placeholder="my younger self" className="field mt-2 text-sm" />
              </div>
              <div>
                <label htmlFor="u-msg" className="mono-label flex justify-between"><span>The message</span><span>{msg.length}/600</span></label>
                <textarea id="u-msg" value={msg} onChange={e => setMsg(e.target.value)} maxLength={600} rows={7} placeholder="I never told you…" className="field mt-2 font-display text-lg" />
              </div>
              <Turnstile onToken={setToken} resetKey={tsKey} />
              {err && <p role="alert" className="border border-warn/60 px-3 py-2 text-sm text-warn">{err}</p>}
              <button disabled={msg.trim().length < 10 || busy || (needTs && !token)} className="btn-acid w-full py-4 text-xs disabled:opacity-40">Release it</button>
              <p className="text-xs text-mute">No names, handles, contact details or anything that could identify someone. Messages that target people are rejected. <Link to="/guidelines" className="link-u text-paper">Guidelines</Link>.</p>
            </form>
          )}
        </div>
        <div>
          <ErrorBox error={error} retry={reload} />
          {loading && !data && <Loading />}
          {data && data.items.length === 0 && <Empty title="Nothing released yet">Messages appear here after a moderator reads them. The first one could be yours.</Empty>}
          <div className="columns-1 gap-3 md:columns-2">
            {data?.items.map(m => <div key={m.id} id={`m${m.id}`}><UnsentCard m={m} onReact={n => setData(s => s && { ...s, items: s.items.map(x => x.id === n.id ? n : x) })} /></div>)}
          </div>
          {data?.nextCursor && <div className="mt-6 flex justify-center"><button onClick={more} className="btn-ghost px-6 py-3 text-xs">Load more</button></div>}
        </div>
      </div>
    </Page>
  );
}
