import { ApiError, Ctx, body, bust, cleanText, intParam, now, oneOf, randomHex, safeEqual, sha256, slugify, today } from './lib';
import { SELECT, hydrate } from './discoveries';
import { rateLimit, verifyTurnstile, validatePublicUrl } from './security';
import { cookie, readCookie } from './session';

// Admin auth is entirely server-side. Passwords live in Cloudflare secrets (ADMIN_PASSWORD,
// MODERATOR_PASSWORD); the browser only ever holds an HttpOnly, SameSite=Strict session cookie
// scoped to /api/v1/admin. Hiding the /admin route is NOT the security boundary.
type Role = 'admin' | 'moderator';
const COOKIE = 'sc_admin';
const TTL = 12 * 3600;

export async function adminLogin(ctx: Ctx) {
  await rateLimit(ctx, 'admin_login', ctx.ipHash, 6, 900);
  const b = await body(ctx);
  await verifyTurnstile(ctx, b.turnstileToken);
  const pw = typeof b.password === 'string' ? b.password : '';
  const given = await sha256('adm|' + pw);
  let role: Role | null = null;
  const { ADMIN_PASSWORD, MODERATOR_PASSWORD } = ctx.env;
  if (ADMIN_PASSWORD && ADMIN_PASSWORD.length >= 12 && safeEqual(given, await sha256('adm|' + ADMIN_PASSWORD))) role = 'admin';
  else if (MODERATOR_PASSWORD && MODERATOR_PASSWORD.length >= 12 && safeEqual(given, await sha256('adm|' + MODERATOR_PASSWORD))) role = 'moderator';
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) throw new ApiError(503, 'admin_disabled', 'Admin is not configured. Set the ADMIN_PASSWORD secret (12+ characters).');
  if (!role) throw new ApiError(401, 'bad_password', 'Wrong password.');
  const token = randomHex(32);
  await ctx.env.DB.prepare('INSERT INTO admin_sessions (id, role, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), role, now(), now() + TTL).run();
  cookie(ctx, COOKIE, token, TTL, { path: '/api/v1/admin', sameSite: 'Strict' });
  await logAction(ctx, role, 'login');
  return { role };
}

export async function requireAdmin(ctx: Ctx, need: Role = 'moderator'): Promise<Role> {
  const token = readCookie(ctx.req, COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new ApiError(401, 'admin_auth', 'Admin login required.');
  const s = await ctx.env.DB.prepare('SELECT role FROM admin_sessions WHERE id = ? AND expires_at > ?').bind(await sha256(token), now()).first<{ role: Role }>();
  if (!s) throw new ApiError(401, 'admin_auth', 'Admin session expired.');
  if (need === 'admin' && s.role !== 'admin') throw new ApiError(403, 'forbidden', 'This action needs the admin role.');
  return s.role;
}
export async function adminLogout(ctx: Ctx) {
  const token = readCookie(ctx.req, COOKIE);
  if (token) await ctx.env.DB.prepare('DELETE FROM admin_sessions WHERE id = ?').bind(await sha256(token)).run();
  cookie(ctx, COOKIE, '', 0, { path: '/api/v1/admin', sameSite: 'Strict' });
  return { ok: true };
}
export async function adminMe(ctx: Ctx) { return { role: await requireAdmin(ctx) }; }

async function logAction(ctx: Ctx, role: string, action: string, target = '') {
  await ctx.env.DB.prepare('INSERT INTO admin_log (role, action, target, created_at) VALUES (?, ?, ?, ?)').bind(role, action, target, now()).run();
}
const short = (id: string | null) => id ? id.slice(0, 10) : null; // admins see a stable short id, never IPs.

export async function overview(ctx: Ctx) {
  await requireAdmin(ctx);
  const t = now(); const d7 = t - 7 * 86400;
  const counts = await ctx.env.DB.prepare(`SELECT
    (SELECT COUNT(*) FROM users WHERE status != 'system') users,
    (SELECT COUNT(*) FROM users WHERE visit_days > 1) returning_users,
    (SELECT COUNT(*) FROM users WHERE created_at > ?1) new_users_7d,
    (SELECT COUNT(*) FROM discoveries WHERE status = 'approved') approved,
    (SELECT COUNT(*) FROM discoveries WHERE status = 'pending') pending,
    (SELECT COUNT(*) FROM unsent_messages WHERE moderation_status = 'pending') unsent_pending,
    (SELECT COUNT(*) FROM same_thought_answers WHERE moderation_status IN ('pending','hidden')) answers_pending,
    (SELECT COUNT(*) FROM reports WHERE status = 'open') open_reports,
    (SELECT COUNT(*) FROM events WHERE type = 'stumble' AND created_at > ?1) stumbles_7d,
    (SELECT COUNT(*) FROM events WHERE type = 'open' AND created_at > ?1) opens_7d,
    (SELECT COUNT(*) FROM events WHERE type = 'share' AND created_at > ?1) shares_7d,
    (SELECT COUNT(*) FROM events WHERE type = 'referral_visit' AND created_at > ?1) referral_visits_7d,
    (SELECT COUNT(*) FROM events WHERE type = 'visit' AND created_at > ?1) visits_7d,
    (SELECT COUNT(*) FROM events WHERE type = 'submit' AND created_at > ?1) submits_7d`).bind(d7).first();
  const daily = await ctx.env.DB.prepare(`SELECT day, type, COUNT(*) n FROM events WHERE created_at > ? AND type IN ('visit','stumble','open','share','referral_visit','submit') GROUP BY day, type ORDER BY day`).bind(t - 14 * 86400).all();
  const refHosts = await ctx.env.DB.prepare(`SELECT ref_host, COUNT(*) n FROM events WHERE type = 'visit' AND ref_host IS NOT NULL AND created_at > ? GROUP BY ref_host ORDER BY n DESC LIMIT 12`).bind(d7 - 23 * 86400).all();
  const topShares = await ctx.env.DB.prepare(`SELECT target_type, target_id, channel, COUNT(*) shares, SUM(visits) visits FROM shares WHERE created_at > ? GROUP BY target_type, target_id ORDER BY visits DESC, shares DESC LIMIT 12`).bind(t - 30 * 86400).all();
  const channels = await ctx.env.DB.prepare(`SELECT channel, COUNT(*) shares, SUM(visits) visits FROM shares GROUP BY channel`).all();
  const topOpened = await ctx.env.DB.prepare(`SELECT slug, title, open_count, reaction_count, save_count FROM discoveries WHERE status = 'approved' ORDER BY open_count DESC LIMIT 10`).all();
  const log = await ctx.env.DB.prepare('SELECT role, action, target, created_at FROM admin_log ORDER BY id DESC LIMIT 20').all();
  return { counts, daily: daily.results, refHosts: refHosts.results, topShares: topShares.results, channels: channels.results, topOpened: topOpened.results, log: log.results, config: { turnstile: !!ctx.env.TURNSTILE_SECRET, kv: !!ctx.env.CACHE, r2: !!ctx.env.MEDIA, safeBrowsing: !!ctx.env.SAFE_BROWSING_KEY, moderatorRole: !!ctx.env.MODERATOR_PASSWORD } };
}

export async function listAdminDiscoveries(ctx: Ctx) {
  await requireAdmin(ctx);
  const status = oneOf(ctx.url.searchParams.get('status') || 'pending', ['pending', 'approved', 'rejected', 'removed'] as const, 'status');
  const q = (ctx.url.searchParams.get('q') || '').trim().slice(0, 80);
  const args: unknown[] = [status]; let extra = '';
  if (q) { extra = " AND (d.title LIKE ? ESCAPE '\\' OR d.url LIKE ? ESCAPE '\\')"; const l = `%${q.replace(/[%_\\]/g, m => '\\' + m)}%`; args.push(l, l); }
  const rows = await ctx.env.DB.prepare(`${SELECT} WHERE d.status = ?${extra} ORDER BY d.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 100`).bind(...args).all<{ id: number }>();
  const extraInfo = await ctx.env.DB.prepare(`SELECT id, created_by, safety_status, meta_status, report_count, moderation_note, open_count FROM discoveries WHERE id IN (${rows.results.map(() => '?').join(',') || 'NULL'})`).bind(...rows.results.map(r => r.id)).all<{ id: number; created_by: string | null }>();
  const items = await hydrate(ctx, rows.results as never, null);
  return { items: items.map(i => { const x = extraInfo.results.find(e => e.id === i.id)!; return { ...i, ...x, created_by: short(x.created_by) }; }) };
}

export async function moderateDiscovery(ctx: Ctx) {
  const role = await requireAdmin(ctx);
  const id = intParam(ctx.params.id, 'id');
  const b = await body(ctx);
  const action = oneOf(b.action, ['approve', 'reject', 'remove', 'feature', 'unfeature', 'edit'] as const, 'action');
  if ((action === 'feature' || action === 'unfeature') && role !== 'admin') throw new ApiError(403, 'forbidden', 'Featuring needs the admin role.');
  const note = cleanText(b.note, 'note', { max: 300 });
  const t = now();
  const DB = ctx.env.DB;
  if (action === 'approve') {
    await DB.batch([
      DB.prepare("UPDATE discoveries SET status = 'approved', approved_at = COALESCE(approved_at, ?), moderation_note = ?, report_count = 0 WHERE id = ?").bind(t, note, id),
      DB.prepare("UPDATE quest_submissions SET status = 'approved' WHERE discovery_id = ? AND status = 'pending'").bind(id),
      DB.prepare("UPDATE reports SET status = 'resolved' WHERE target_type = 'discovery' AND target_id = ? AND status = 'open'").bind(id),
    ]);
  } else if (action === 'reject' || action === 'remove') {
    await DB.batch([
      DB.prepare('UPDATE discoveries SET status = ?, featured = 0, moderation_note = ? WHERE id = ?').bind(action === 'reject' ? 'rejected' : 'removed', note, id),
      DB.prepare("UPDATE quest_submissions SET status = 'rejected' WHERE discovery_id = ?").bind(id),
      DB.prepare("UPDATE reports SET status = 'resolved' WHERE target_type = 'discovery' AND target_id = ? AND status = 'open'").bind(id),
    ]);
  } else if (action === 'feature' || action === 'unfeature') {
    await DB.prepare("UPDATE discoveries SET featured = ? WHERE id = ? AND status = 'approved'").bind(action === 'feature' ? 1 : 0, id).run();
  } else if (action === 'edit') {
    const title = cleanText(b.title, 'title', { min: 3, max: 100 });
    const description = cleanText(b.description, 'description', { min: 10, max: 400, multiline: true });
    const cat = await DB.prepare('SELECT id FROM categories WHERE slug = ?').bind(String(b.category || '')).first<{ id: number }>();
    if (!cat) throw new ApiError(400, 'invalid_category', 'Unknown category.');
    let image: string | null = null;
    if (b.imageUrl) { const u = validatePublicUrl(b.imageUrl); if (u.protocol !== 'https:') throw new ApiError(400, 'invalid_imageUrl', 'Image must be https.'); image = u.href; }
    await DB.prepare('UPDATE discoveries SET title = ?, description = ?, category_id = ?, image_url = ? WHERE id = ?').bind(title, description, cat.id, image, id).run();
  }
  await bust(ctx.env, 'pool:random', 'categories', 'activity');
  if (ctx.env.CACHE) { const l = await ctx.env.CACHE.list({ prefix: 'pool:' }); for (const k of l.keys) await ctx.env.CACHE.delete(k.name); }
  await logAction(ctx, role, `discovery:${action}`, String(id));
  return { ok: true };
}

export async function questSubmissionAction(ctx: Ctx) {
  const role = await requireAdmin(ctx);
  const id = intParam(ctx.params.id, 'id');
  const b = await body(ctx);
  const status = oneOf(b.status, ['approved', 'featured', 'rejected'] as const, 'status');
  await ctx.env.DB.prepare('UPDATE quest_submissions SET status = ? WHERE id = ?').bind(status, id).run();
  await logAction(ctx, role, `quest_submission:${status}`, String(id));
  return { ok: true };
}
export async function listQuestSubmissions(ctx: Ctx) {
  await requireAdmin(ctx);
  const r = await ctx.env.DB.prepare(`SELECT qs.id, qs.status, q.title AS quest, q.active_date, d.title, d.slug, d.url, d.status AS discovery_status FROM quest_submissions qs JOIN daily_quests q ON q.id = qs.quest_id JOIN discoveries d ON d.id = qs.discovery_id ORDER BY qs.created_at DESC LIMIT 100`).all();
  return { items: r.results };
}

export async function listText(ctx: Ctx) {
  await requireAdmin(ctx);
  const kind = oneOf(ctx.params.kind, ['unsent', 'answers'] as const, 'kind');
  const status = oneOf(ctx.url.searchParams.get('status') || 'pending', ['pending', 'approved', 'rejected', 'hidden'] as const, 'status');
  const r = kind === 'unsent'
    ? await ctx.env.DB.prepare('SELECT id, user_id, recipient_label AS toLabel, message AS text, moderation_status AS status, report_count, created_at FROM unsent_messages WHERE moderation_status = ? ORDER BY created_at ASC LIMIT 100').bind(status).all<{ user_id: string }>()
    : await ctx.env.DB.prepare('SELECT a.id, a.user_id, a.answer AS text, a.moderation_status AS status, a.report_count, a.created_at, q.question FROM same_thought_answers a JOIN same_thought_questions q ON q.id = a.question_id WHERE a.moderation_status = ? ORDER BY a.created_at ASC LIMIT 100').bind(status).all<{ user_id: string }>();
  return { items: r.results.map(x => ({ ...x, user_id: short(x.user_id) })) };
}
export async function moderateText(ctx: Ctx) {
  const role = await requireAdmin(ctx);
  const kind = oneOf(ctx.params.kind, ['unsent', 'answers'] as const, 'kind');
  const id = intParam(ctx.params.id, 'id');
  const b = await body(ctx);
  const status = oneOf(b.status, ['approved', 'rejected', 'hidden'] as const, 'status');
  const table = kind === 'unsent' ? 'unsent_messages' : 'same_thought_answers';
  await ctx.env.DB.batch([
    ctx.env.DB.prepare(`UPDATE ${table} SET moderation_status = ?, report_count = CASE WHEN ? = 'approved' THEN 0 ELSE report_count END WHERE id = ?`).bind(status, status, id),
    ctx.env.DB.prepare("UPDATE reports SET status = 'resolved' WHERE target_type = ? AND target_id = ? AND status = 'open'").bind(kind === 'unsent' ? 'unsent' : 'answer', id),
  ]);
  await logAction(ctx, role, `${kind}:${status}`, String(id));
  return { ok: true };
}

export async function listReports(ctx: Ctx) {
  await requireAdmin(ctx);
  const status = oneOf(ctx.url.searchParams.get('status') || 'open', ['open', 'resolved', 'dismissed'] as const, 'status');
  const r = await ctx.env.DB.prepare(`SELECT r.id, r.target_type, r.target_id, r.reason, r.details, r.created_at, r.status, substr(r.reporter_id, 1, 10) AS reporter,
      CASE r.target_type
        WHEN 'discovery' THEN (SELECT title || ' — ' || url FROM discoveries WHERE id = r.target_id)
        WHEN 'unsent' THEN (SELECT message FROM unsent_messages WHERE id = r.target_id)
        WHEN 'answer' THEN (SELECT answer FROM same_thought_answers WHERE id = r.target_id)
        WHEN 'trail' THEN (SELECT title FROM trails WHERE id = r.target_id)
        WHEN 'collection' THEN (SELECT name FROM collections WHERE id = r.target_id) END AS preview,
      CASE r.target_type
        WHEN 'discovery' THEN (SELECT substr(created_by,1,10) FROM discoveries WHERE id = r.target_id)
        WHEN 'unsent' THEN (SELECT substr(user_id,1,10) FROM unsent_messages WHERE id = r.target_id)
        WHEN 'answer' THEN (SELECT substr(user_id,1,10) FROM same_thought_answers WHERE id = r.target_id)
        WHEN 'trail' THEN (SELECT substr(user_id,1,10) FROM trails WHERE id = r.target_id)
        WHEN 'collection' THEN (SELECT substr(user_id,1,10) FROM collections WHERE id = r.target_id) END AS author
    FROM reports r WHERE r.status = ? ORDER BY r.created_at DESC LIMIT 100`).bind(status).all();
  return { items: r.results };
}
export async function resolveReport(ctx: Ctx) {
  const role = await requireAdmin(ctx);
  const id = intParam(ctx.params.id, 'id');
  const b = await body(ctx);
  const status = oneOf(b.status, ['resolved', 'dismissed'] as const, 'status');
  const rep = await ctx.env.DB.prepare('SELECT target_type, target_id FROM reports WHERE id = ?').bind(id).first<{ target_type: string; target_id: number }>();
  if (!rep) throw new ApiError(404, 'not_found', 'Report not found.');
  const stmts = [ctx.env.DB.prepare('UPDATE reports SET status = ? WHERE id = ?').bind(status, id)];
  if (b.removeTarget === true) {
    if (rep.target_type === 'trail') stmts.push(ctx.env.DB.prepare("UPDATE trails SET status = 'removed' WHERE id = ?").bind(rep.target_id));
    if (rep.target_type === 'collection') stmts.push(ctx.env.DB.prepare("UPDATE collections SET visibility = 'private' WHERE id = ?").bind(rep.target_id));
    if (rep.target_type === 'discovery') stmts.push(ctx.env.DB.prepare("UPDATE discoveries SET status = 'removed', featured = 0 WHERE id = ?").bind(rep.target_id));
    if (rep.target_type === 'unsent') stmts.push(ctx.env.DB.prepare("UPDATE unsent_messages SET moderation_status = 'rejected' WHERE id = ?").bind(rep.target_id));
    if (rep.target_type === 'answer') stmts.push(ctx.env.DB.prepare("UPDATE same_thought_answers SET moderation_status = 'rejected' WHERE id = ?").bind(rep.target_id));
  }
  await ctx.env.DB.batch(stmts);
  await logAction(ctx, role, `report:${status}${b.removeTarget ? '+remove' : ''}`, String(id));
  return { ok: true };
}

/** Sessions with unusual volumes in the last 24h. Shows short ids, never IPs. */
export async function suspicious(ctx: Ctx) {
  await requireAdmin(ctx);
  const since = now() - 86400;
  const r = await ctx.env.DB.prepare(`SELECT u.id, u.anonymous_alias AS alias, u.status, u.created_at,
      (SELECT COUNT(*) FROM discoveries d WHERE d.created_by = u.id AND d.created_at > ?1) AS submits,
      (SELECT COUNT(*) FROM discoveries d WHERE d.created_by = u.id AND d.status IN ('rejected','removed')) AS rejected,
      (SELECT COUNT(*) FROM unsent_messages m WHERE m.user_id = u.id AND m.created_at > ?1) AS unsent,
      (SELECT COUNT(*) FROM reports r WHERE r.reporter_id = u.id AND r.created_at > ?1) AS reports_filed,
      (SELECT COUNT(*) FROM reactions x WHERE x.user_id = u.id AND x.created_at > ?1) AS reactions,
      (SELECT COUNT(*) FROM reports r JOIN discoveries d ON r.target_type = 'discovery' AND d.id = r.target_id WHERE d.created_by = u.id) +
      (SELECT COUNT(*) FROM reports r JOIN unsent_messages m ON r.target_type = 'unsent' AND m.id = r.target_id WHERE m.user_id = u.id) AS reports_against
    FROM users u WHERE u.status != 'system' AND (u.status = 'banned' OR u.id IN (
      SELECT created_by FROM discoveries WHERE created_at > ?1 OR status IN ('rejected','removed')
      UNION SELECT user_id FROM unsent_messages WHERE created_at > ?1 UNION SELECT reporter_id FROM reports WHERE created_at > ?1
      UNION SELECT user_id FROM reactions WHERE created_at > ?1 GROUP BY user_id HAVING COUNT(*) > 100))
    ORDER BY u.status = 'banned', (rejected * 3 + reports_against * 2 + submits + unsent) DESC LIMIT 50`).bind(since).all<{ id: string }>();
  return { items: r.results.map(x => ({ ...x, id: short(x.id) })) };
}

export async function banUser(ctx: Ctx) {
  const role = await requireAdmin(ctx, 'admin');
  const shortId = String(ctx.params.id || '');
  if (!/^[a-f0-9]{10}$/.test(shortId)) throw new ApiError(400, 'invalid_id', 'Invalid id.');
  const b = await body(ctx);
  const banned = b.banned === true;
  const u = await ctx.env.DB.prepare("SELECT id FROM users WHERE substr(id, 1, 10) = ? AND status != 'system'").bind(shortId).all<{ id: string }>();
  if (u.results.length !== 1) throw new ApiError(404, 'not_found', 'Identity not found.');
  const id = u.results[0].id;
  const stmts = [ctx.env.DB.prepare('UPDATE users SET status = ? WHERE id = ?').bind(banned ? 'banned' : 'active', id)];
  if (banned) {
    stmts.push(ctx.env.DB.prepare("UPDATE discoveries SET status = 'rejected' WHERE created_by = ? AND status = 'pending'").bind(id));
    stmts.push(ctx.env.DB.prepare("UPDATE unsent_messages SET moderation_status = 'rejected' WHERE user_id = ? AND moderation_status = 'pending'").bind(id));
    stmts.push(ctx.env.DB.prepare("UPDATE same_thought_answers SET moderation_status = 'hidden' WHERE user_id = ?").bind(id));
    // Sessions are kept on purpose: the ban sticks to the browser instead of handing out a fresh identity.
  }
  await ctx.env.DB.batch(stmts);
  await logAction(ctx, role, banned ? 'ban' : 'unban', shortId);
  return { ok: true };
}

export async function upsertCategory(ctx: Ctx) {
  const role = await requireAdmin(ctx, 'admin');
  const b = await body(ctx);
  const name = cleanText(b.name, 'name', { min: 2, max: 40 });
  const description = cleanText(b.description, 'description', { max: 200 });
  const sort = Number.isInteger(b.sort) ? Number(b.sort) : 0;
  if (ctx.params.id) {
    await ctx.env.DB.prepare('UPDATE categories SET name = ?, description = ?, sort = ? WHERE id = ?').bind(name, description, sort, intParam(ctx.params.id, 'id')).run();
  } else {
    await ctx.env.DB.prepare('INSERT INTO categories (name, slug, description, sort) VALUES (?, ?, ?, ?)').bind(name, slugify(name), description, sort).run();
  }
  await bust(ctx.env, 'categories');
  await logAction(ctx, role, 'category:save', name);
  return { ok: true };
}
export async function adminCategories(ctx: Ctx) {
  await requireAdmin(ctx);
  const r = await ctx.env.DB.prepare('SELECT c.*, (SELECT COUNT(*) FROM discoveries d WHERE d.category_id = c.id) AS count FROM categories c ORDER BY sort, id').all();
  return { items: r.results };
}

export async function adminQuests(ctx: Ctx) {
  await requireAdmin(ctx);
  const [q, s] = await Promise.all([
    ctx.env.DB.prepare('SELECT * FROM daily_quests WHERE active_date >= ? ORDER BY active_date LIMIT 30').bind(today(Date.now() - 7 * 86400000)).all(),
    ctx.env.DB.prepare('SELECT * FROM same_thought_questions WHERE active_date >= ? ORDER BY active_date LIMIT 30').bind(today(Date.now() - 7 * 86400000)).all(),
  ]);
  return { quests: q.results, questions: s.results };
}
export async function upsertQuest(ctx: Ctx) {
  const role = await requireAdmin(ctx, 'admin');
  const b = await body(ctx);
  const kind = oneOf(b.kind, ['quest', 'question'] as const, 'kind');
  const date = String(b.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError(400, 'invalid_date', 'Use YYYY-MM-DD.');
  if (kind === 'quest') {
    const title = cleanText(b.title, 'title', { min: 3, max: 100 });
    const description = cleanText(b.description, 'description', { max: 240 });
    await ctx.env.DB.prepare('INSERT INTO daily_quests (title, description, active_date) VALUES (?, ?, ?) ON CONFLICT(active_date) DO UPDATE SET title = excluded.title, description = excluded.description').bind(title, description, date).run();
  } else {
    const question = cleanText(b.title, 'question', { min: 5, max: 160 });
    await ctx.env.DB.prepare('INSERT INTO same_thought_questions (question, active_date) VALUES (?, ?) ON CONFLICT(active_date) DO UPDATE SET question = excluded.question').bind(question, date).run();
  }
  await logAction(ctx, role, `${kind}:save`, date);
  return { ok: true };
}

export async function blockDomain(ctx: Ctx) {
  const role = await requireAdmin(ctx, 'admin');
  const b = await body(ctx);
  const domain = cleanText(b.domain, 'domain', { min: 3, max: 253 }).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw new ApiError(400, 'invalid_domain', 'Invalid domain.');
  const reason = cleanText(b.reason, 'reason', { max: 200 });
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('INSERT OR REPLACE INTO domain_blocklist (domain, reason, created_at) VALUES (?, ?, ?)').bind(domain, reason, now()),
    ctx.env.DB.prepare("UPDATE discoveries SET status = 'removed', featured = 0, moderation_note = 'blocked domain' WHERE domain = ? OR domain LIKE ?").bind(domain, '%.' + domain),
  ]);
  if (ctx.env.CACHE) { const l = await ctx.env.CACHE.list({ prefix: 'pool:' }); for (const k of l.keys) await ctx.env.CACHE.delete(k.name); }
  await bust(ctx.env, 'pool:random');
  await logAction(ctx, role, 'blocklist:add', domain);
  return { ok: true };
}
export async function listBlocklist(ctx: Ctx) {
  await requireAdmin(ctx);
  return { items: (await ctx.env.DB.prepare('SELECT * FROM domain_blocklist ORDER BY created_at DESC').all()).results };
}
