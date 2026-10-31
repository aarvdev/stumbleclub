import { ApiError, Ctx, body, cleanText, decodeCursor, encodeCursor, intParam, now, oneOf, randomCode, randomHex, sha256, slugify, today } from './lib';
import { SELECT, createDiscovery, hydrate } from './discoveries';
import { checkPersonalText, closestTo, rejectIf, sharedThemes } from './moderation';
import { rateLimit, verifyTurnstile } from './security';
import { currentUser, ensureUser, requireUser, User } from './session';

// ============================== TRAILS ==============================
const VIS = ['public', 'unlisted', 'private'] as const;

async function trailRow(ctx: Ctx, where: string, arg: unknown) {
  return ctx.env.DB.prepare(`SELECT t.*, u.anonymous_alias AS alias, u.status AS user_status FROM trails t JOIN users u ON u.id = t.user_id WHERE ${where}`).bind(arg)
    .first<{ id: number; user_id: string; title: string; description: string; slug: string; visibility: string; status: string; save_count: number; created_at: number; alias: string; user_status: string }>();
}

export async function listTrails(ctx: Ctx) {
  const cur = decodeCursor<{ t: number; id: number }>(ctx.url.searchParams.get('cursor'));
  const args: unknown[] = []; let extra = '';
  if (cur) { extra = 'AND (t.created_at < ? OR (t.created_at = ? AND t.id < ?))'; args.push(cur.t, cur.t, cur.id); }
  const r = await ctx.env.DB.prepare(
    `SELECT t.id, t.slug, t.title, t.description, t.save_count, t.created_at, u.anonymous_alias AS alias,
      (SELECT COUNT(*) FROM trail_items i JOIN discoveries d ON d.id = i.discovery_id AND d.status = 'approved' WHERE i.trail_id = t.id) AS steps,
      (SELECT d.image_url FROM trail_items i JOIN discoveries d ON d.id = i.discovery_id WHERE i.trail_id = t.id AND d.image_url IS NOT NULL ORDER BY i.position LIMIT 1) AS cover,
      (SELECT group_concat(d.domain, ' · ') FROM (SELECT d.domain FROM trail_items i JOIN discoveries d ON d.id = i.discovery_id WHERE i.trail_id = t.id ORDER BY i.position LIMIT 4) d) AS domains
     FROM trails t JOIN users u ON u.id = t.user_id
     WHERE t.visibility = 'public' AND t.status = 'active' AND u.status != 'banned' ${extra}
       AND (SELECT COUNT(*) FROM trail_items i WHERE i.trail_id = t.id) >= 2
     ORDER BY t.created_at DESC, t.id DESC LIMIT 21`
  ).bind(...args).all<{ id: number; created_at: number }>();
  const items = r.results.slice(0, 20);
  const last = items[items.length - 1];
  return { items, nextCursor: r.results.length > 20 && last ? encodeCursor({ t: last.created_at, id: last.id }) : null };
}

export async function getTrail(ctx: Ctx) {
  const user = await currentUser(ctx);
  const t = await trailRow(ctx, 't.slug = ?', ctx.params.slug);
  const isOwner = !!(t && user && t.user_id === user.id);
  if (!t || t.status !== 'active' || t.user_status === 'banned' || (t.visibility === 'private' && !isOwner)) throw new ApiError(404, 'not_found', 'This trail does not exist or is private.');
  const rows = await ctx.env.DB.prepare(`${SELECT} JOIN trail_items ti ON ti.discovery_id = d.id WHERE ti.trail_id = ? AND d.status = 'approved' ORDER BY ti.position`).bind(t.id).all();
  const notes = await ctx.env.DB.prepare('SELECT discovery_id, note FROM trail_items WHERE trail_id = ?').bind(t.id).all<{ discovery_id: number; note: string }>();
  const items = await hydrate(ctx, rows.results as never, user);
  const saved = user ? !!(await ctx.env.DB.prepare('SELECT 1 FROM trail_saves WHERE trail_id = ? AND user_id = ?').bind(t.id, user.id).first()) : false;
  return {
    trail: { id: t.id, slug: t.slug, title: t.title, description: t.description, visibility: t.visibility, alias: t.alias, saveCount: t.save_count, createdAt: t.created_at, isOwner, saved, curated: t.user_id === '00000000000000000000000000000000' },
    items: items.map(i => ({ ...i, note: notes.results.find(n => n.discovery_id === i.id)?.note || '' })),
  };
}

export async function createTrail(ctx: Ctx) {
  const user = await requireUser(ctx);
  await rateLimit(ctx, 'trail_create', user.id, 10, 86400);
  const b = await body(ctx);
  const title = cleanText(b.title, 'title', { min: 3, max: 80 });
  const description = cleanText(b.description, 'description', { max: 280, multiline: true });
  const visibility = b.visibility ? oneOf(b.visibility, VIS, 'visibility') : 'public';
  const v = checkPersonalText(ctx.env, `${title} ${description}`);
  if (v.verdict === 'reject') rejectIf(v);
  const slug = `${slugify(title)}-${randomCode(4).toLowerCase()}`;
  const r = await ctx.env.DB.prepare('INSERT INTO trails (user_id, title, description, slug, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(user.id, title, description, slug, visibility, now()).first<{ id: number }>();
  // Optionally start from a discovery the user explicitly chose ("continue from this discovery").
  if (b.discoveryId) {
    const did = intParam(b.discoveryId, 'discoveryId');
    await ctx.env.DB.prepare("INSERT INTO trail_items (trail_id, discovery_id, position) SELECT ?, id, 0 FROM discoveries WHERE id = ? AND status = 'approved'").bind(r!.id, did).run();
  }
  return { id: r!.id, slug };
}

async function ownTrail(ctx: Ctx, user: User) {
  const id = intParam(ctx.params.id, 'id');
  const t = await ctx.env.DB.prepare("SELECT id, user_id FROM trails WHERE id = ? AND status = 'active'").bind(id).first<{ id: number; user_id: string }>();
  if (!t || t.user_id !== user.id) throw new ApiError(404, 'not_found', 'Trail not found.');
  return t.id;
}

export async function addTrailItem(ctx: Ctx) {
  const user = await requireUser(ctx);
  await rateLimit(ctx, 'trail_item', user.id, 120, 3600);
  const id = await ownTrail(ctx, user);
  const b = await body(ctx);
  const did = intParam(b.discoveryId, 'discoveryId');
  const note = cleanText(b.note, 'note', { max: 200 });
  if (note) rejectIf(checkPersonalText(ctx.env, note));
  const count = await ctx.env.DB.prepare('SELECT COUNT(*) n, COALESCE(MAX(position), -1) m FROM trail_items WHERE trail_id = ?').bind(id).first<{ n: number; m: number }>();
  if (count!.n >= 30) throw new ApiError(400, 'trail_full', 'A trail can hold up to 30 stops.');
  const r = await ctx.env.DB.prepare("INSERT OR IGNORE INTO trail_items (trail_id, discovery_id, position, note) SELECT ?, id, ?, ? FROM discoveries WHERE id = ? AND status = 'approved'")
    .bind(id, count!.m + 1, note, did).run();
  if (!r.meta.changes) throw new ApiError(409, 'exists', 'Already on this trail (or not an approved discovery).');
  return { ok: true };
}
export async function removeTrailItem(ctx: Ctx) {
  const user = await requireUser(ctx);
  const id = await ownTrail(ctx, user);
  await ctx.env.DB.prepare('DELETE FROM trail_items WHERE trail_id = ? AND discovery_id = ?').bind(id, intParam(ctx.params.did, 'discoveryId')).run();
  return { ok: true };
}
export async function moveTrailItem(ctx: Ctx) {
  const user = await requireUser(ctx);
  const id = await ownTrail(ctx, user);
  const b = await body(ctx);
  const order = Array.isArray(b.order) ? b.order.slice(0, 30).map((x: unknown) => intParam(x, 'order')) : null;
  if (!order) throw new ApiError(400, 'invalid_order', 'Order is required.');
  await ctx.env.DB.batch(order.map((did: number, i: number) => ctx.env.DB.prepare('UPDATE trail_items SET position = ? WHERE trail_id = ? AND discovery_id = ?').bind(i, id, did)));
  return { ok: true };
}
export async function updateTrail(ctx: Ctx) {
  const user = await requireUser(ctx);
  const id = await ownTrail(ctx, user);
  const b = await body(ctx);
  const title = cleanText(b.title, 'title', { min: 3, max: 80 });
  const description = cleanText(b.description, 'description', { max: 280, multiline: true });
  const visibility = oneOf(b.visibility, VIS, 'visibility');
  rejectIf(checkPersonalText(ctx.env, `${title} ${description}`));
  await ctx.env.DB.prepare('UPDATE trails SET title = ?, description = ?, visibility = ? WHERE id = ?').bind(title, description, visibility, id).run();
  return { ok: true };
}
export async function deleteTrail(ctx: Ctx) {
  const user = await requireUser(ctx);
  const id = await ownTrail(ctx, user);
  await ctx.env.DB.prepare('DELETE FROM trails WHERE id = ?').bind(id).run();
  return { ok: true };
}
export async function saveTrail(ctx: Ctx) {
  const user = await requireUser(ctx);
  const id = intParam(ctx.params.id, 'id');
  const t = await ctx.env.DB.prepare("SELECT id FROM trails WHERE id = ? AND status = 'active' AND visibility != 'private'").bind(id).first();
  if (!t) throw new ApiError(404, 'not_found', 'Trail not found.');
  const del = await ctx.env.DB.prepare('DELETE FROM trail_saves WHERE trail_id = ? AND user_id = ?').bind(id, user.id).run();
  if (del.meta.changes) return { saved: false };
  await ctx.env.DB.prepare('INSERT INTO trail_saves (trail_id, user_id, created_at) VALUES (?, ?, ?)').bind(id, user.id, now()).run();
  return { saved: true };
}

// ============================== ME / SAVED / COLLECTIONS ==============================
export async function me(ctx: Ctx) {
  const { user, created } = await ensureUser(ctx);
  const stats = await ctx.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM views WHERE user_id = ?1) AS stumbles,
            (SELECT COUNT(*) FROM bookmarks WHERE user_id = ?1) AS saved,
            (SELECT COUNT(*) FROM discoveries WHERE created_by = ?1) AS submitted,
            (SELECT COUNT(*) FROM discoveries WHERE created_by = ?1 AND status = 'approved') AS published,
            (SELECT COUNT(*) FROM trails WHERE user_id = ?1) AS trails`
  ).bind(user.id).first();
  return { user: { alias: user.anonymous_alias, createdAt: user.created_at, hasRecovery: !!user.recovery_hash, status: user.status, visitDays: user.visit_days }, created, stats };
}

export async function rerollAlias(ctx: Ctx) {
  const user = await requireUser(ctx);
  await rateLimit(ctx, 'alias', user.id, 10, 86400);
  const { makeAlias } = await import('./session');
  for (let i = 0; i < 5; i++) {
    const alias = makeAlias();
    const r = await ctx.env.DB.prepare('UPDATE OR IGNORE users SET anonymous_alias = ? WHERE id = ?').bind(alias, user.id).run();
    if (r.meta.changes) return { alias };
  }
  throw new ApiError(500, 'alias', 'Try again.');
}

export async function mySaved(ctx: Ctx) {
  const user = await requireUser(ctx, { allowBanned: true });
  const rows = await ctx.env.DB.prepare(`${SELECT} JOIN bookmarks b ON b.discovery_id = d.id WHERE b.user_id = ? AND d.status = 'approved' ORDER BY b.created_at DESC LIMIT 200`).bind(user.id).all();
  const trails = await ctx.env.DB.prepare(`SELECT t.slug, t.title, u.anonymous_alias AS alias FROM trail_saves s JOIN trails t ON t.id = s.trail_id JOIN users u ON u.id = t.user_id WHERE s.user_id = ? AND t.status = 'active' AND t.visibility != 'private' ORDER BY s.created_at DESC`).bind(user.id).all();
  return { items: await hydrate(ctx, rows.results as never, user), trails: trails.results };
}
export async function myTrails(ctx: Ctx) {
  const user = await requireUser(ctx, { allowBanned: true });
  const r = await ctx.env.DB.prepare(`SELECT t.id, t.slug, t.title, t.description, t.visibility, t.save_count, t.created_at, (SELECT COUNT(*) FROM trail_items i WHERE i.trail_id = t.id) AS steps FROM trails t WHERE t.user_id = ? AND t.status = 'active' ORDER BY t.created_at DESC`).bind(user.id).all();
  return { items: r.results };
}
export async function mySubmissions(ctx: Ctx) {
  const user = await requireUser(ctx, { allowBanned: true });
  const r = await ctx.env.DB.prepare(`SELECT slug, title, domain, status, created_at FROM discoveries WHERE created_by = ? ORDER BY created_at DESC LIMIT 100`).bind(user.id).all();
  const unsent = await ctx.env.DB.prepare(`SELECT id, moderation_status AS status, created_at FROM unsent_messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`).bind(user.id).all();
  return { discoveries: r.results, unsent: unsent.results };
}

export async function myCollections(ctx: Ctx) {
  const user = await requireUser(ctx, { allowBanned: true });
  const r = await ctx.env.DB.prepare(`SELECT c.id, c.name, c.slug, c.visibility, c.created_at, (SELECT COUNT(*) FROM collection_items i WHERE i.collection_id = c.id) AS count,
    (SELECT group_concat(discovery_id) FROM collection_items i WHERE i.collection_id = c.id) AS ids FROM collections c WHERE c.user_id = ? ORDER BY c.created_at`).bind(user.id).all<{ ids: string | null }>();
  return { items: r.results.map(c => ({ ...c, ids: c.ids ? c.ids.split(',').map(Number) : [] })) };
}
export async function createCollection(ctx: Ctx) {
  const user = await requireUser(ctx);
  await rateLimit(ctx, 'collection', user.id, 30, 86400);
  const b = await body(ctx);
  const name = cleanText(b.name, 'name', { min: 1, max: 50 });
  const n = await ctx.env.DB.prepare('SELECT COUNT(*) n FROM collections WHERE user_id = ?').bind(user.id).first<{ n: number }>();
  if (n!.n >= 50) throw new ApiError(400, 'limit', 'You can have up to 50 collections.');
  const slug = randomHex(8);
  const r = await ctx.env.DB.prepare("INSERT INTO collections (user_id, name, slug, visibility, created_at) VALUES (?, ?, ?, 'private', ?) RETURNING id").bind(user.id, name, slug, now()).first<{ id: number }>();
  return { id: r!.id, slug, name, visibility: 'private' };
}
async function ownCollection(ctx: Ctx, user: User) {
  const id = intParam(ctx.params.id, 'id');
  const c = await ctx.env.DB.prepare('SELECT id FROM collections WHERE id = ? AND user_id = ?').bind(id, user.id).first<{ id: number }>();
  if (!c) throw new ApiError(404, 'not_found', 'Collection not found.');
  return id;
}
export async function updateCollection(ctx: Ctx) {
  const user = await requireUser(ctx);
  const id = await ownCollection(ctx, user);
  const b = await body(ctx);
  const name = cleanText(b.name, 'name', { min: 1, max: 50 });
  const visibility = oneOf(b.visibility, ['private', 'public'] as const, 'visibility');
  if (visibility === 'public') rejectIf(checkPersonalText(ctx.env, name));
  await ctx.env.DB.prepare('UPDATE collections SET name = ?, visibility = ? WHERE id = ?').bind(name, visibility, id).run();
  return { ok: true };
}
export async function deleteCollection(ctx: Ctx) {
  const user = await requireUser(ctx);
  const id = await ownCollection(ctx, user);
  await ctx.env.DB.prepare('DELETE FROM collections WHERE id = ?').bind(id).run();
  return { ok: true };
}
export async function toggleCollectionItem(ctx: Ctx) {
  const user = await requireUser(ctx);
  await rateLimit(ctx, 'collection_item', user.id, 300, 3600);
  const id = await ownCollection(ctx, user);
  const b = await body(ctx);
  const did = intParam(b.discoveryId, 'discoveryId');
  const del = await ctx.env.DB.prepare('DELETE FROM collection_items WHERE collection_id = ? AND discovery_id = ?').bind(id, did).run();
  if (del.meta.changes) return { inCollection: false };
  const r = await ctx.env.DB.prepare("INSERT OR IGNORE INTO collection_items (collection_id, discovery_id, added_at) SELECT ?, id, ? FROM discoveries WHERE id = ? AND status = 'approved'").bind(id, now(), did).run();
  if (!r.meta.changes) throw new ApiError(404, 'not_found', 'Discovery not found.');
  // Adding to a collection also bookmarks it, so Saved stays the single source of truth.
  await ctx.env.DB.prepare('INSERT OR IGNORE INTO bookmarks (discovery_id, user_id, created_at) VALUES (?, ?, ?)').bind(did, user.id, now()).run();
  return { inCollection: true };
}
export async function getCollection(ctx: Ctx) {
  const user = await currentUser(ctx);
  const c = await ctx.env.DB.prepare('SELECT c.*, u.anonymous_alias AS alias, u.status AS user_status FROM collections c JOIN users u ON u.id = c.user_id WHERE c.slug = ?').bind(ctx.params.slug)
    .first<{ id: number; user_id: string; name: string; visibility: string; alias: string; user_status: string }>();
  const isOwner = !!(c && user && c.user_id === user.id);
  if (!c || (c.visibility !== 'public' && !isOwner) || (c.user_status === 'banned' && !isOwner)) throw new ApiError(404, 'not_found', 'This collection is private or does not exist.');
  const rows = await ctx.env.DB.prepare(`${SELECT} JOIN collection_items ci ON ci.discovery_id = d.id WHERE ci.collection_id = ? AND d.status = 'approved' ORDER BY ci.added_at DESC`).bind(c.id).all();
  return { collection: { id: c.id, name: c.name, visibility: c.visibility, alias: c.alias, isOwner }, items: await hydrate(ctx, rows.results as never, user) };
}

// ============================== DAILY QUEST ==============================
async function questFor(ctx: Ctx, date: string) {
  return ctx.env.DB.prepare('SELECT * FROM daily_quests WHERE active_date = ?').bind(date).first<{ id: number; title: string; description: string; active_date: string }>();
}
async function questPayload(ctx: Ctx, q: { id: number; title: string; description: string; active_date: string }) {
  const user = await currentUser(ctx);
  const rows = await ctx.env.DB.prepare(`${SELECT} JOIN quest_submissions qs ON qs.discovery_id = d.id WHERE qs.quest_id = ? AND qs.status IN ('approved','featured') AND d.status = 'approved' ORDER BY qs.status = 'featured' DESC, d.reaction_count DESC, qs.created_at LIMIT 30`).bind(q.id).all();
  const featuredIds = await ctx.env.DB.prepare("SELECT discovery_id FROM quest_submissions WHERE quest_id = ? AND status = 'featured'").bind(q.id).all<{ discovery_id: number }>();
  const pending = await ctx.env.DB.prepare("SELECT COUNT(*) n FROM quest_submissions WHERE quest_id = ? AND status = 'pending'").bind(q.id).first<{ n: number }>();
  const mine = user ? await ctx.env.DB.prepare('SELECT d.title, d.slug, qs.status FROM quest_submissions qs JOIN discoveries d ON d.id = qs.discovery_id WHERE qs.quest_id = ? AND qs.user_id = ?').bind(q.id, user.id).all() : null;
  const fset = new Set(featuredIds.results.map(f => f.discovery_id));
  const items = (await hydrate(ctx, rows.results as never, user)).map(i => ({ ...i, questFeatured: fset.has(i.id) }));
  return { quest: { id: q.id, title: q.title, description: q.description, date: q.active_date }, items, pendingCount: pending!.n, mine: mine?.results || [] };
}
export async function questToday(ctx: Ctx) {
  const q = await questFor(ctx, today());
  if (!q) throw new ApiError(404, 'no_quest', 'No quest is scheduled for today yet.');
  return questPayload(ctx, q);
}
export async function questByDate(ctx: Ctx) {
  const date = ctx.params.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) throw new ApiError(404, 'not_found', 'No quest for that day.');
  const q = await questFor(ctx, date);
  if (!q) throw new ApiError(404, 'not_found', 'No quest for that day.');
  return questPayload(ctx, q);
}
export async function questArchive(ctx: Ctx) {
  const r = await ctx.env.DB.prepare(`SELECT q.id, q.title, q.description, q.active_date AS date,
      (SELECT COUNT(*) FROM quest_submissions s WHERE s.quest_id = q.id AND s.status IN ('approved','featured')) AS entries
    FROM daily_quests q WHERE q.active_date <= ? ORDER BY q.active_date DESC LIMIT 60`).bind(today()).all();
  return { items: r.results };
}
export async function questSubmit(ctx: Ctx) {
  const id = intParam(ctx.params.id, 'id');
  const q = await questFor(ctx, today());
  if (!q || q.id !== id) throw new ApiError(400, 'quest_closed', 'This quest is closed. Today\'s quest is open for entries.');
  return createDiscovery(ctx);
}

// ============================== SAME THOUGHT ==============================
export async function sameThoughtToday(ctx: Ctx) {
  const user = await currentUser(ctx);
  const date = ctx.url.searchParams.get('date') || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) throw new ApiError(404, 'not_found', 'No question for that day.');
  const q = await ctx.env.DB.prepare('SELECT * FROM same_thought_questions WHERE active_date = ?').bind(date).first<{ id: number; question: string; active_date: string }>();
  if (!q) throw new ApiError(404, 'no_question', 'No question is scheduled for today yet.');
  const mine = user ? await ctx.env.DB.prepare('SELECT id, answer, moderation_status FROM same_thought_answers WHERE question_id = ? AND user_id = ?').bind(q.id, user.id).first<{ id: number; answer: string; moderation_status: string }>() : null;
  const total = await ctx.env.DB.prepare("SELECT COUNT(*) n FROM same_thought_answers WHERE question_id = ? AND moderation_status = 'approved'").bind(q.id).first<{ n: number }>();
  const isPast = date < today();
  // Answers reveal only after you answer (or for past days), so nobody copies the crowd.
  if (!mine && !isPast) return { question: { id: q.id, text: q.question, date: q.active_date }, answered: false, totalAnswers: total!.n };
  const pool = await ctx.env.DB.prepare("SELECT id, answer FROM same_thought_answers WHERE question_id = ? AND moderation_status = 'approved' AND id != ? ORDER BY created_at DESC LIMIT 400").bind(q.id, mine?.id || 0).all<{ id: number; answer: string }>();
  const shuffled = [...pool.results].sort(() => Math.random() - 0.5);
  return {
    question: { id: q.id, text: q.question, date: q.active_date },
    answered: !!mine,
    mine: mine ? { answer: mine.answer, status: mine.moderation_status } : null,
    totalAnswers: total!.n,
    answers: shuffled.slice(0, 24),
    themes: sharedThemes(pool.results.concat(mine && mine.moderation_status === 'approved' ? [{ id: mine.id, answer: mine.answer }] : [])),
    closest: mine ? closestTo(mine.answer, pool.results).map(c => ({ id: c.id, answer: c.answer, shared: c.shared })) : [],
  };
}
export async function sameThoughtAnswer(ctx: Ctx) {
  const user = await requireUser(ctx);
  await rateLimit(ctx, 'answer', user.id, 10, 3600);
  const b = await body(ctx);
  await verifyTurnstile(ctx, b.turnstileToken);
  const q = await ctx.env.DB.prepare('SELECT id FROM same_thought_questions WHERE active_date = ?').bind(today()).first<{ id: number }>();
  if (!q) throw new ApiError(404, 'no_question', 'No question today.');
  const answer = cleanText(b.answer, 'answer', { min: 3, max: 280, multiline: true });
  const v = checkPersonalText(ctx.env, answer);
  rejectIf(v);
  const status = v.verdict === 'ok' ? 'approved' : 'pending';
  const r = await ctx.env.DB.prepare('INSERT OR IGNORE INTO same_thought_answers (question_id, user_id, answer, moderation_status, created_at) VALUES (?, ?, ?, ?, ?)').bind(q.id, user.id, answer, status, now()).run();
  if (!r.meta.changes) throw new ApiError(409, 'already_answered', 'You already answered today\'s question.');
  return { ok: true, status };
}

// ============================== UNSENT ==============================
export async function listUnsent(ctx: Ctx) {
  const user = await currentUser(ctx);
  const cur = decodeCursor<{ id: number }>(ctx.url.searchParams.get('cursor'));
  const r = await ctx.env.DB.prepare(`SELECT id, recipient_label AS toLabel, message, reaction_count AS reactions, created_at FROM unsent_messages WHERE moderation_status = 'approved' ${cur ? 'AND id < ?' : ''} ORDER BY id DESC LIMIT 25`).bind(...(cur ? [cur.id] : [])).all<{ id: number }>();
  const items = r.results.slice(0, 24);
  let mine: { message_id: number; reaction_type: string }[] = [];
  if (user && items.length) {
    const ph = items.map(() => '?').join(',');
    mine = (await ctx.env.DB.prepare(`SELECT message_id, reaction_type FROM unsent_reactions WHERE user_id = ? AND message_id IN (${ph})`).bind(user.id, ...items.map(i => i.id)).all<{ message_id: number; reaction_type: string }>()).results;
  }
  const last = items[items.length - 1];
  return { items: items.map(i => ({ ...i, myReactions: mine.filter(m => m.message_id === i.id).map(m => m.reaction_type) })), nextCursor: r.results.length > 24 && last ? encodeCursor({ id: last.id }) : null };
}
export async function getUnsent(ctx: Ctx) {
  const id = intParam(ctx.params.id, 'id');
  const m = await ctx.env.DB.prepare("SELECT id, recipient_label AS toLabel, message, reaction_count AS reactions, created_at FROM unsent_messages WHERE id = ? AND moderation_status = 'approved'").bind(id).first();
  if (!m) throw new ApiError(404, 'not_found', 'Message not found.');
  return { item: m };
}
export async function createUnsent(ctx: Ctx) {
  const user = await requireUser(ctx);
  await rateLimit(ctx, 'unsent', user.id, 5, 3600);
  await rateLimit(ctx, 'unsent_ip', ctx.ipHash, 12, 86400);
  const b = await body(ctx);
  await verifyTurnstile(ctx, b.turnstileToken);
  const message = cleanText(b.message, 'message', { min: 10, max: 600, multiline: true });
  const toLabel = cleanText(b.toLabel, 'toLabel', { max: 40 });
  // Recipient must be a role, not a name: "my dad", "my younger self", "you".
  if (toLabel && !/^(to\s+)?(my|our|the|a|an|you|someone|everyone|whoever|future|past|younger|older)\b/i.test(toLabel)) {
    throw new ApiError(422, 'moderation', 'Describe who it is for without naming them, like "my old best friend" or "my younger self".');
  }
  rejectIf(checkPersonalText(ctx.env, `${toLabel} ${message}`));
  const hash = await sha256(message.toLowerCase().replace(/\W+/g, ''));
  const dup = await ctx.env.DB.prepare('SELECT 1 FROM unsent_messages WHERE content_hash = ? AND created_at > ?').bind(hash, now() - 30 * 86400).first();
  if (dup) throw new ApiError(409, 'duplicate', 'This exact message was already sent here.');
  await ctx.env.DB.prepare("INSERT INTO unsent_messages (user_id, recipient_label, message, content_hash, moderation_status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)")
    .bind(user.id, toLabel.replace(/^to\s+/i, ''), message, hash, now()).run();
  return { ok: true, status: 'pending', message: 'Released. A human moderator reads every message before it appears.' };
}
export async function reactUnsent(ctx: Ctx) {
  const user = await requireUser(ctx);
  await rateLimit(ctx, 'unsent_react', user.id, 200, 3600);
  const id = intParam(ctx.params.id, 'id');
  const b = await body(ctx);
  const type = oneOf(b.type, ['felt', 'same', 'hope'] as const, 'reaction');
  const m = await ctx.env.DB.prepare("SELECT id FROM unsent_messages WHERE id = ? AND moderation_status = 'approved'").bind(id).first();
  if (!m) throw new ApiError(404, 'not_found', 'Message not found.');
  const del = await ctx.env.DB.prepare('DELETE FROM unsent_reactions WHERE message_id = ? AND user_id = ? AND reaction_type = ?').bind(id, user.id, type).run();
  if (!del.meta.changes) await ctx.env.DB.prepare('INSERT INTO unsent_reactions (message_id, user_id, reaction_type, created_at) VALUES (?, ?, ?, ?)').bind(id, user.id, type, now()).run();
  const c = await ctx.env.DB.prepare('SELECT reaction_count FROM unsent_messages WHERE id = ?').bind(id).first<{ reaction_count: number }>();
  return { active: !del.meta.changes, reactions: c!.reaction_count };
}

// ============================== REPORTS ==============================
const REPORT_TABLE: Record<string, { table: string; hideAt: number; hidden: string; col: string }> = {
  discovery: { table: 'discoveries', hideAt: 3, hidden: 'removed', col: 'status' },
  unsent: { table: 'unsent_messages', hideAt: 3, hidden: 'hidden', col: 'moderation_status' },
  answer: { table: 'same_thought_answers', hideAt: 3, hidden: 'hidden', col: 'moderation_status' },
};
export async function createReport(ctx: Ctx) {
  const { user } = await ensureUser(ctx);
  if (user.status === 'banned') throw new ApiError(403, 'banned', 'Not allowed here');
  await rateLimit(ctx, 'report', user.id, 30, 86400);
  const b = await body(ctx);
  const targetType = oneOf(b.targetType, ['discovery', 'trail', 'unsent', 'answer', 'collection'] as const, 'targetType');
  const targetId = intParam(b.targetId, 'targetId');
  const reason = oneOf(b.reason, ['unsafe', 'spam', 'harassment', 'personal_info', 'broken', 'other'] as const, 'reason');
  const details = cleanText(b.details, 'details', { max: 500, multiline: true });
  const r = await ctx.env.DB.prepare('INSERT OR IGNORE INTO reports (reporter_id, target_type, target_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(user.id, targetType, targetId, reason, details, now()).run();
  if (!r.meta.changes) return { ok: true, duplicate: true };
  const meta = REPORT_TABLE[targetType];
  if (meta) {
    // Auto-hide after 3 distinct reports from different sessions.
    await ctx.env.DB.prepare(`UPDATE ${meta.table} SET report_count = report_count + 1, ${meta.col} = CASE WHEN report_count + 1 >= ? AND ${meta.col} = 'approved' THEN ? ELSE ${meta.col} END WHERE id = ?`)
      .bind(meta.hideAt, meta.hidden, targetId).run();
    if (targetType === 'discovery') {
      const { bust } = await import('./lib');
      await bust(ctx.env, 'pool:random', 'activity');
    }
  }
  return { ok: true };
}

// ============================== SHARES & ANALYTICS ==============================
export async function createShare(ctx: Ctx) {
  const user = await currentUser(ctx);
  await rateLimit(ctx, 'share', user?.id || ctx.ipHash, 80, 3600);
  const b = await body(ctx);
  const targetType = oneOf(b.targetType, ['discovery', 'trail', 'quest', 'same_thought', 'unsent', 'collection', 'site'] as const, 'targetType');
  const targetId = cleanText(String(b.targetId ?? ''), 'targetId', { max: 80 });
  const channel = oneOf(b.channel || 'link', ['native', 'x', 'link', 'image'] as const, 'channel');
  const code = randomCode(8).toLowerCase();
  const t = now();
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('INSERT INTO shares (user_id, target_type, target_id, channel, referral_code, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(user?.id || null, targetType, targetId, channel, code, t),
    ctx.env.DB.prepare("INSERT INTO events (type, target_type, target_id, day, created_at) VALUES ('share', ?, ?, ?, ?)").bind(targetType, targetId, today(), t),
  ]);
  return { code };
}
export async function recordVisit(ctx: Ctx) {
  await rateLimit(ctx, 'visit', ctx.ipHash, 120, 3600);
  const b = await body(ctx);
  const code = typeof b.ref === 'string' && /^[a-z2-9]{8}$/.test(b.ref) ? b.ref : null;
  let refHost: string | null = null;
  if (typeof b.referrer === 'string' && b.referrer) {
    try { const h = new URL(b.referrer).hostname.replace(/^www\./, ''); if (h !== ctx.url.hostname) refHost = h.slice(0, 100); } catch { /* ignore */ }
  }
  const t = now(); const stmts = [];
  if (code) {
    const s = await ctx.env.DB.prepare('SELECT id FROM shares WHERE referral_code = ?').bind(code).first();
    if (s) {
      stmts.push(ctx.env.DB.prepare('UPDATE shares SET visits = visits + 1 WHERE referral_code = ?').bind(code));
      stmts.push(ctx.env.DB.prepare("INSERT INTO events (type, referral_code, ref_host, day, created_at) VALUES ('referral_visit', ?, ?, ?, ?)").bind(code, refHost, today(), t));
    }
  }
  stmts.push(ctx.env.DB.prepare("INSERT INTO events (type, ref_host, day, created_at) VALUES ('visit', ?, ?, ?)").bind(refHost, today(), t));
  await ctx.env.DB.batch(stmts);
  return { ok: true };
}
