import { ApiError, Ctx, Env, now, sha256, today } from './lib';

// --- CSRF ------------------------------------------------------------------------
// State-changing requests must carry a custom header (forces a CORS preflight that we never
// answer) and, when the browser sends Origin, it must be our own origin. Cookies are SameSite=Lax.
export function checkCsrf(ctx: Ctx) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(ctx.req.method)) return;
  if (ctx.req.headers.get('x-stumble') !== '1') throw new ApiError(403, 'csrf', 'Missing request header.');
  const origin = ctx.req.headers.get('origin');
  if (origin && origin !== ctx.url.origin) throw new ApiError(403, 'csrf', 'Cross-origin request blocked.');
}

// --- IP hashing --------------------------------------------------------------------
// IPs are never stored. A salted, daily-rotating hash is used only as a rate-limit subject.
export async function ipHashFor(req: Request, env: Env) {
  const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || '0.0.0.0';
  return (await sha256(`${env.IP_HASH_SALT || 'stumble-dev-salt'}|${today()}|${ip}`)).slice(0, 32);
}

// --- Rate limiting -------------------------------------------------------------------
export async function rateLimit(ctx: Ctx, action: string, subject: string, limit: number, windowSec: number) {
  const t = now();
  const bucket = Math.floor(t / windowSec);
  const key = `${action}:${subject}:${bucket}`;
  const row = await ctx.env.DB.prepare(
    `INSERT INTO rate_limits (key, count, expires_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count`
  ).bind(key, (bucket + 1) * windowSec).first<{ count: number }>();
  if (Math.random() < 0.02) ctx.waitUntil(ctx.env.DB.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(t).run());
  if (row && row.count > limit) {
    throw new ApiError(429, 'rate_limited', 'Slow down a little. Try again soon.', { retryAfter: (bucket + 1) * windowSec - t });
  }
}

// --- Turnstile -----------------------------------------------------------------------
export async function verifyTurnstile(ctx: Ctx, token: unknown) {
  if (!ctx.env.TURNSTILE_SECRET) return; // not configured: reported as a deployment dependency
  if (typeof token !== 'string' || token.length < 10 || token.length > 4096) throw new ApiError(400, 'turnstile', 'Please complete the human check.');
  const form = new FormData();
  form.append('secret', ctx.env.TURNSTILE_SECRET);
  form.append('response', token);
  const ip = ctx.req.headers.get('cf-connecting-ip');
  if (ip) form.append('remoteip', ip);
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  const data = await r.json<{ success: boolean }>().catch(() => ({ success: false }));
  if (!data.success) throw new ApiError(400, 'turnstile', 'Human check failed. Please try again.');
}

// --- URL validation & SSRF protection -----------------------------------------------------
const BLOCKED_SUFFIXES = ['.local', '.localhost', '.internal', '.intranet', '.lan', '.home', '.corp', '.private', '.test', '.example', '.invalid', '.onion', '.arpa', '.home.arpa'];
// URL shorteners hide the real destination; we ask for the final link instead.
const SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly',
  'cutt.ly', 'shorturl.at', 'rb.gy', 'tiny.cc', 'v.gd', 'lnkd.in', 'trib.al', 's.id',
  'shorte.st', 'adf.ly', 'bl.ink', 'qr.ae', 't.ly', 'tiny.one', 'url.ie', 'x.co',
  'soo.gd', 'clck.ru', 'vk.cc', 'gg.gg', 'u.to', 'tr.im', 'mcaf.ee', 'su.pr', 'po.st',
  'snip.ly', 'dlvr.it', 'ift.tt', 'fb.me', 'amzn.to', 'youtu.be', 'short.io', 'dub.sh',
  'zpr.io', 'ity.im', 'q.gs', 'j.mp', 'bc.vc', 'sh.st', 'ouo.io', 'linkvertise.com',
]);

function ipv4Private(ip: string) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
}
function ipv6Private(ip: string) {
  const s = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (s === '::' || s === '::1') return true;
  const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Private(mapped[1]);
  if (/^::ffff:/.test(s)) return true;
  return /^(fc|fd|fe8|fe9|fea|feb|ff|64:ff9b|2001:db8|2001:0db8|100::)/.test(s);
}
const isIpv4 = (h: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h);
const isIpv6 = (h: string) => h.includes(':');

export function normalizeUrl(u: URL) {
  const host = u.hostname.replace(/^www\./, '');
  const path = u.pathname.replace(/\/+$/, '');
  const params = [...u.searchParams].filter(([k]) => !/^(utm_|fbclid|gclid|mc_|ref$|ref_src|igsh|si$|mkt_tok|yclid|_ga|spm$)/i.test(k));
  const qs = params.length ? '?' + new URLSearchParams(params).toString() : '';
  return `${host}${path}${qs}`.toLowerCase();
}

/** Validates a user-supplied URL. Throws ApiError on anything unsafe. */
export function validatePublicUrl(raw: unknown): URL {
  if (typeof raw !== 'string') throw new ApiError(400, 'invalid_url', 'A link is required.');
  let s = raw.trim();
  if (s.length > 2048) throw new ApiError(400, 'invalid_url', 'That link is too long.');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  let u: URL;
  try { u = new URL(s); } catch { throw new ApiError(400, 'invalid_url', 'That does not look like a valid link.'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new ApiError(400, 'invalid_url', 'Only http and https links are allowed.');
  if (u.username || u.password) throw new ApiError(400, 'invalid_url', 'Links with credentials are not allowed.');
  if (u.port && u.port !== '80' && u.port !== '443') throw new ApiError(400, 'invalid_url', 'Links on unusual ports are not allowed.');
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || BLOCKED_SUFFIXES.some(x => host === x.slice(1) || host.endsWith(x))) throw new ApiError(400, 'invalid_url', 'Local and internal addresses are not allowed.');
  if (isIpv4(host) || isIpv6(host)) {
    if ((isIpv4(host) && ipv4Private(host)) || (isIpv6(host) && ipv6Private(host))) throw new ApiError(400, 'invalid_url', 'Private network addresses are not allowed.');
    throw new ApiError(400, 'invalid_url', 'Please submit a link with a domain name, not a raw IP address.');
  }
  if (!host.includes('.') || !/^[a-z0-9.-]+$/.test(host) || host.split('.').some(l => !l || l.length > 63)) throw new ApiError(400, 'invalid_url', 'That domain does not look valid.');
  if (SHORTENERS.has(host.replace(/^www\./, ''))) throw new ApiError(422, 'shortener', 'Not allowed here');
  u.hash = '';
  return u;
}

/** Resolves a hostname via DNS-over-HTTPS and rejects private answers (defence in depth). */
async function assertResolvesPublic(host: string) {
  await Promise.all(['A', 'AAAA'].map(async type => {
    try {
      const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(2000),
      });
      if (!r.ok) return;
      const d = await r.json<{ Answer?: { type: number; data: string }[] }>();
      for (const a of d.Answer || []) {
        if (a.type === 1 && ipv4Private(a.data)) throw new ApiError(422, 'invalid_url', 'Not allowed here');
        if (a.type === 28 && ipv6Private(a.data)) throw new ApiError(422, 'invalid_url', 'Not allowed here');
      }
    } catch (e) {
      if (e instanceof ApiError) throw e;
    }
  }));
}

/**
 * Fetches a public URL safely: validates every redirect hop, re-checks DNS, caps time and size.
 * Returns the final URL and the first `maxBytes` of the body.
 */
export async function safeFetch(start: URL, { maxBytes = 512_000, timeoutMs = 8000, maxRedirects = 4, accept = 'text/html,application/xhtml+xml', rejectCrossDomainRedirect = false } = {}) {
  let current = start;
  const startBase = start.hostname.toLowerCase().replace(/^www\./, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      validatePublicUrl(current.href);
      await assertResolvesPublic(current.hostname);
      if (rejectCrossDomainRedirect && current.hostname.toLowerCase().replace(/^www\./, '') !== startBase) {
        throw new ApiError(422, 'cross_domain_redirect', 'Not allowed here');
      }
      const res = await fetch(current.href, {
        redirect: 'manual', signal: ctrl.signal,
        headers: { 'user-agent': 'StumbleClubBot/1.0 (+https://stumbleclub.pages.dev/about)', accept },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new ApiError(422, 'fetch_failed', "That site didn't load");
        current = new URL(loc, current);
        continue;
      }
      const reader = res.body?.getReader();
      const chunks: Uint8Array[] = []; let size = 0;
      if (reader) {
        while (size < maxBytes) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value); size += value.length;
        }
        reader.cancel().catch(() => {});
      }
      const buf = new Uint8Array(Math.min(size, maxBytes)); let off = 0;
      for (const c of chunks) { const take = Math.min(c.length, buf.length - off); buf.set(c.subarray(0, take), off); off += take; if (off >= buf.length) break; }
      return { finalUrl: current, status: res.status, contentType: res.headers.get('content-type') || '', bytes: buf, redirected: current.href !== start.href };
    }
    throw new ApiError(422, 'fetch_failed', "That site didn't load");
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(422, 'fetch_failed', "That site didn't load");
  } finally { clearTimeout(timer); }
}

/** Optional Google Safe Browsing lookup. Returns 'clean' | 'flagged' | 'unchecked'. */
export async function safeBrowsing(env: Env, url: string): Promise<'clean' | 'flagged' | 'unchecked'> {
  if (!env.SAFE_BROWSING_KEY) return 'unchecked';
  try {
    const r = await fetch(`https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${env.SAFE_BROWSING_KEY}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client: { clientId: 'stumbleclub', clientVersion: '1.0' },
        threatInfo: {
          threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'],
          platformTypes: ['ANY_PLATFORM'], threatEntryTypes: ['URL'], threatEntries: [{ url }],
        },
      }),
    });
    if (!r.ok) return 'unchecked';
    const d = await r.json<{ matches?: unknown[] }>();
    return d.matches?.length ? 'flagged' : 'clean';
  } catch { return 'unchecked'; }
}

export async function assertDomainAllowed(env: Env, host: string) {
  const parts = host.replace(/^www\./, '').split('.');
  const candidates = parts.map((_, i) => parts.slice(i).join('.')).filter(d => d.includes('.'));
  const ph = candidates.map(() => '?').join(',');
  const hit = await env.DB.prepare(`SELECT domain FROM domain_blocklist WHERE domain IN (${ph}) LIMIT 1`).bind(...candidates).first();
  if (hit) throw new ApiError(422, 'blocked_domain', 'Not allowed here');
}
