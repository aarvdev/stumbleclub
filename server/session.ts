import { ApiError, Ctx, now, randInt, randomCode, randomHex, sha256, today } from './lib';
import { rateLimit } from './security';

export interface User { id: string; anonymous_alias: string; status: string; created_at: number; recovery_hash: string | null; last_seen_day: string | null; visit_days: number }

const COOKIE = 'sc_sid';
const MAX_AGE = 400 * 86400;

const ADJ = ['curious', 'midnight', 'pixel', 'quiet', 'electric', 'wandering', 'velvet', 'static', 'lunar', 'hidden', 'paper', 'neon', 'restless', 'distant', 'golden', 'feral', 'analog', 'cosmic', 'sleepy', 'secret', 'tiny', 'hollow', 'drifting', 'lucky', 'odd', 'glass', 'amber', 'silver', 'wild', 'rogue', 'gentle', 'misty'];
const NOUN = ['fox', 'explorer', 'ghost', 'moth', 'signal', 'cartographer', 'wanderer', 'owl', 'comet', 'pilgrim', 'diver', 'archivist', 'raccoon', 'sailor', 'heron', 'nomad', 'lantern', 'satellite', 'otter', 'scout', 'tourist', 'collector', 'crow', 'drifter', 'beacon', 'whale', 'surfer', 'rabbit', 'stranger', 'detective', 'gardener', 'astronaut'];
export const makeAlias = () => `${ADJ[randInt(ADJ.length)]}-${NOUN[randInt(NOUN.length)]}-${100 + randInt(900)}`;

function readCookie(req: Request, name: string) {
  const c = req.headers.get('cookie') || '';
  for (const part of c.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}
export function cookie(ctx: Ctx, name: string, value: string, maxAge: number, opts: { path?: string; sameSite?: 'Lax' | 'Strict' } = {}) {
  const secure = ctx.url.protocol === 'https:' ? '; Secure' : '';
  ctx.setCookies.push(`${name}=${encodeURIComponent(value)}; Path=${opts.path || '/'}; Max-Age=${maxAge}; HttpOnly; SameSite=${opts.sameSite || 'Lax'}${secure}`);
}
export { readCookie };

async function startSession(ctx: Ctx, userId: string) {
  const token = randomHex(32);
  const t = now();
  await ctx.env.DB.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), userId, t, t + MAX_AGE).run();
  cookie(ctx, COOKIE, token, MAX_AGE);
}

/** Returns the current anonymous user, or null. Never creates one. */
export async function currentUser(ctx: Ctx): Promise<User | null> {
  const token = readCookie(ctx.req, COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const u = await ctx.env.DB.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?`
  ).bind(await sha256(token), now()).first<User>();
  if (!u) return null;
  const d = today();
  if (u.last_seen_day !== d) {
    ctx.waitUntil(ctx.env.DB.prepare('UPDATE users SET last_seen_day = ?, visit_days = visit_days + 1 WHERE id = ?').bind(d, u.id).run());
  }
  return u;
}

/** Gets or creates the anonymous identity: random id, random alias, HttpOnly session cookie. */
export async function ensureUser(ctx: Ctx): Promise<{ user: User; created: boolean }> {
  const existing = await currentUser(ctx);
  if (existing) return { user: existing, created: false };
  await rateLimit(ctx, 'session_create', ctx.ipHash, 30, 3600);
  const id = randomHex(16);
  const t = now();
  for (let i = 0; i < 5; i++) {
    const alias = makeAlias();
    const r = await ctx.env.DB.prepare(
      'INSERT OR IGNORE INTO users (id, anonymous_alias, status, created_at, last_seen_day, visit_days) VALUES (?, ?, \'active\', ?, ?, 1)'
    ).bind(id, alias, t, today()).run();
    if (r.meta.changes) {
      await startSession(ctx, id);
      return { user: { id, anonymous_alias: alias, status: 'active', created_at: t, recovery_hash: null, last_seen_day: today(), visit_days: 1 }, created: true };
    }
  }
  throw new ApiError(500, 'alias_exhausted', 'Could not create an identity. Please retry.');
}

export async function requireUser(ctx: Ctx, { allowBanned = false } = {}) {
  const u = await currentUser(ctx);
  if (!u) throw new ApiError(401, 'no_session', 'Your anonymous session is missing. Reload the page to get a new one.');
  if (u.status === 'banned' && !allowBanned) throw new ApiError(403, 'banned', 'This anonymous identity has been suspended for breaking the guidelines.');
  return u;
}

export const formatRecovery = (raw: string) => `SC-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
const normRecovery = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^SC/, '');

export async function newRecoveryCode(ctx: Ctx, user: User) {
  const raw = randomCode(16); // 16 chars of a 32-symbol alphabet = 80 bits
  await ctx.env.DB.prepare('UPDATE users SET recovery_hash = ? WHERE id = ?').bind(await sha256('rc|' + raw), user.id).run();
  return formatRecovery(raw);
}

export async function recover(ctx: Ctx, code: unknown) {
  await rateLimit(ctx, 'recover', ctx.ipHash, 10, 3600);
  if (typeof code !== 'string') throw new ApiError(400, 'invalid_code', 'Enter your recovery code.');
  const raw = normRecovery(code);
  if (raw.length !== 16) throw new ApiError(400, 'invalid_code', 'That recovery code is not the right length.');
  const u = await ctx.env.DB.prepare("SELECT * FROM users WHERE recovery_hash = ? AND status != 'system'").bind(await sha256('rc|' + raw)).first<User>();
  if (!u) throw new ApiError(404, 'invalid_code', 'No identity matches that recovery code.');
  // End the current session (if any) and start a new one for the recovered identity.
  const token = readCookie(ctx.req, COOKIE);
  if (token) await ctx.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256(token)).run();
  await startSession(ctx, u.id);
  return u;
}

export async function endSession(ctx: Ctx) {
  const token = readCookie(ctx.req, COOKIE);
  if (token) await ctx.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256(token)).run();
  cookie(ctx, COOKIE, '', 0);
}
