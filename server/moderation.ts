import { ApiError, Env } from './lib';

// Automated first-pass moderation. Humans make final calls in /admin.
// verdict: 'reject' (never accepted, user told why) | 'review' (held for a human) | 'ok'.

const HARASSMENT = [
  'kill yourself', 'kys', 'go die', 'hope you die', 'you should die', 'end yourself', 'neck yourself',
  'i know where you live', 'doxx', 'dox him', 'dox her', 'swat',
];
const BLOCKED_DOMAINS = new Set([
  'pornhub.com', 'xvideos.com', 'xnxx.com', 'xhamster.com', 'redtube.com', 'youporn.com', 'chaturbate.com',
  'onlyfans.com', 'fansly.com', 'stripchat.com', 'bongacams.com', 'cam4.com', 'livejasmin.com',
  'bet365.com', 'draftkings.com', 'fanduel.com', 'stake.com', 'roobet.com', 'rollbit.com', '1xbet.com',
  'betway.com', 'bovada.lv', 'pokerstars.com', '888casino.com', 'williamhill.com', 'paddypower.com',
  'thepiratebay.org', '1337x.to', 'rarbg.to', 'yts.mx', 'nyaa.si', 'fitgirl-repacks.site', 'rutracker.org',
]);

const BLOCKED_KEYWORDS = [
  // Adult
  'porn', 'xxx', 'nsfw', 'hentai', 'xvideos', 'pornhub', 'xnxx', 'onlyfans', 'fansly', 'escort', 'camgirl', 'live cam', 'sex chat', 'nude', 'erotic',
  // Gambling / Betting
  'casino', 'gambling', 'sportsbook', 'betting', 'slot machine', 'online slots', 'poker bonus', 'jackpot', 'roulette', 'blackjack', 'baccarat', '1xbet', 'stake.com', 'roobet', 'bet365', 'free spins', 'no deposit bonus',
  // Crypto airdrop / drainer / scam
  'crypto giveaway', 'airdrop claim', 'claim airdrop', 'free airdrop', 'wallet drainer', 'connect wallet to claim', 'seed phrase', 'recovery phrase', 'free mint', 'presale token', 'guaranteed profit', 'investment opportunity', 'double your btc', 'double your eth',
  // Phishing / Malware
  'verify your wallet', 'account suspended', 'urgent security alert', 'keygen', 'crack download', 'warez', 'nulled',
  // Piracy
  'watch free movies', 'free torrent', 'pirate bay', 'torrent download', 'cracked software', 'free streaming',
];

const SPAM = ['free followers', 'buy now', 'click here', 'whatsapp me', 'telegram me', 'dm me for', 'viagra'];

const RE_EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const RE_PHONE = /(?:\+?\d[\s().-]?){9,}/;
const RE_HANDLE = /(^|\s)@[a-z0-9_.]{2,}/i;
const RE_URL = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|co|me|xyz|app|dev|ly|gg|tv|in)\b/i;
const RE_IP = /\b\d{1,3}(?:\.\d{1,3}){3}\b/;
const RE_STREET = /\b\d{1,5}\s+\w+(?:\s\w+)?\s(?:street|st\.|road|rd\.|avenue|ave\.|lane|ln\.|boulevard|blvd|drive|dr\.)\b/i;

export interface Verdict { verdict: 'ok' | 'review' | 'reject'; reason?: string }

function extraTerms(env: Env) {
  return (env.EXTRA_BLOCKED_TERMS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

/** For free-text personal content (Unsent, Same Thought). No links, no personal info. */
export function checkPersonalText(env: Env, text: string): Verdict {
  const lower = ' ' + text.toLowerCase().replace(/[^a-z0-9@.\s']/g, ' ') + ' ';
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if ([...HARASSMENT, ...extraTerms(env)].some(t => new RegExp(`\\s${esc(t)}(?=\\s)`).test(lower))) {
    return { verdict: 'reject', reason: 'This reads as targeting or threatening someone. Unsent is not for that.' };
  }
  if (RE_EMAIL.test(text) || RE_PHONE.test(text) || RE_IP.test(text) || RE_STREET.test(text)) {
    return { verdict: 'reject', reason: 'Please remove personal details like emails, phone numbers or addresses.' };
  }
  if (RE_HANDLE.test(text)) return { verdict: 'reject', reason: 'Please remove @handles. Messages here must not point at a real person.' };
  if (RE_URL.test(text)) return { verdict: 'reject', reason: 'Links are not allowed here.' };
  if (SPAM.some(t => lower.includes(t))) return { verdict: 'reject', reason: 'This looks like spam.' };
  if (/(.)\1{9,}/.test(text)) return { verdict: 'review', reason: 'repeated characters' };
  const letters = text.replace(/[^a-z]/gi, '');
  if (letters.length > 30 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.8) return { verdict: 'review', reason: 'all caps' };
  // Capitalised two-word sequences can be real names: let a human look.
  if (/\b[A-Z][a-z]{2,}\s[A-Z][a-z]{2,}\b/.test(text.replace(/^[A-Z]/, 'x').replace(/([.!?]\s+)[A-Z]/g, '$1x'))) return { verdict: 'review', reason: 'possible full name' };
  return { verdict: 'ok' };
}

/** For discovery domains, titles and descriptions: automated blocklist + EXTRA_BLOCKED_TERMS. */
export function checkDiscoveryText(env: Env, domain: string, ...parts: string[]): Verdict {
  const cleanDomain = domain.toLowerCase().replace(/^www\./, '');
  const domainParts = cleanDomain.split('.');
  for (let i = 0; i < domainParts.length - 1; i++) {
    if (BLOCKED_DOMAINS.has(domainParts.slice(i).join('.'))) {
      return { verdict: 'reject', reason: 'Not allowed here' };
    }
  }
  const t = `${cleanDomain} ${parts.join(' ')}`.toLowerCase();
  const terms = [...HARASSMENT, ...BLOCKED_KEYWORDS, ...SPAM, ...extraTerms(env)];
  if (terms.some(x => t.includes(x))) {
    return { verdict: 'reject', reason: 'Not allowed here' };
  }
  return { verdict: 'ok' };
}

export function rejectIf(v: Verdict) {
  if (v.verdict === 'reject') throw new ApiError(422, 'moderation', v.reason || 'This content is not allowed.');
}

// --- Same Thought: genuine overlap between real answers ---------------------------------------
const STOP = new Set('a an the and or but if then so to of in on at by for with from as is are was were be been being it its this that these those i me my mine we our you your he she they them their what which who whom when where why how all any both each few more most other some such no nor not only own same than too very can will just dont do does did have has had would could should into about over again once there here up down out off also like really still even much get got lot lots thing things something stuff used use'.split(' '));
export function tokens(s: string) {
  return [...new Set(s.toLowerCase().replace(/[^a-z\s']/g, ' ').split(/\s+/).map(w => w.replace(/'s$|'/g, '')).filter(w => w.length > 2 && !STOP.has(w)).map(w => w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w))];
}
export function sharedThemes(answers: { id: number; answer: string }[], top = 8) {
  const counts = new Map<string, number>();
  for (const a of answers) for (const t of tokens(a.answer)) counts.set(t, (counts.get(t) || 0) + 1);
  return [...counts].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, top).map(([word, count]) => ({ word, count }));
}
export function closestTo(mine: string, answers: { id: number; answer: string }[], n = 3) {
  const m = new Set(tokens(mine));
  if (!m.size) return [];
  return answers.map(a => {
    const t = tokens(a.answer); const shared = t.filter(w => m.has(w));
    return { ...a, shared, score: shared.length / Math.max(1, new Set([...m, ...t]).size) };
  }).filter(a => a.shared.length > 0).sort((a, b) => b.score - a.score).slice(0, n);
}
