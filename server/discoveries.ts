import { ApiError, Ctx, body, bust, cached, cleanText, decodeCursor, encodeCursor, intParam, now, oneOf, randInt, randomCode, slugify, today, log, Env } from './lib';
import { extractMeta } from './meta';
import { checkDiscoveryText, rejectIf } from './moderation';
import { assertDomainAllowed, normalizeUrl, rateLimit, safeBrowsing, safeFetch, validatePublicUrl } from './security';
import { currentUser, ensureUser, User } from './session';

export const REACTIONS = ['interesting', 'weird', 'beautiful', 'useful', 'mind_blowing'] as const;
export const MODES = ['random', 'weird-internet', 'hidden-gems', 'creative-experiments', 'useful-tools', 'forgotten-internet', 'art-design', 'games', 'interesting-stories', 'rabbit-holes'] as const;

interface Row {
  id: number; slug: string; title: string; description: string; url: string; domain: string;
  image_url: string | null; favicon_url: string | null; category_id: number; cat_slug: string; cat_name: string;
  status: string; featured: number; source: string; reaction_count: number; save_count: number; open_count: number;
  created_at: number; approved_at: number | null; alias: string | null; user_status: string | null;
}

export const SELECT = `SELECT d.id, d.slug, d.title, d.description, d.url, d.domain, d.image_url, d.favicon_url, d.category_id,
  c.slug AS cat_slug, c.name AS cat_name, d.status, d.featured, d.source, d.reaction_count, d.save_count, d.open_count,
  d.created_at, d.approved_at, u.anonymous_alias AS alias, u.status AS user_status
  FROM discoveries d JOIN categories c ON c.id = d.category_id LEFT JOIN users u ON u.id = d.created_by`;

/** Attaches tags, reaction breakdowns and (optionally) the viewer's own state to rows. */
export async function hydrate(ctx: Ctx, rows: Row[], user?: User | null) {
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const ph = ids.map(() => '?').join(',');
  const [tags, reacts, mine, saved] = await Promise.all([
    ctx.env.DB.prepare(`SELECT dt.discovery_id, t.name, t.slug FROM discovery_tags dt JOIN tags t ON t.id = dt.tag_id WHERE dt.discovery_id IN (${ph})`).bind(...ids).all<{ discovery_id: number; name: string; slug: string }>(),
    ctx.env.DB.prepare(`SELECT discovery_id, reaction_type, COUNT(*) n FROM reactions WHERE discovery_id IN (${ph}) GROUP BY discovery_id, reaction_type`).bind(...ids).all<{ discovery_id: number; reaction_type: string; n: number }>(),
    user ? ctx.env.DB.prepare(`SELECT discovery_id, reaction_type FROM reactions WHERE user_id = ? AND discovery_id IN (${ph})`).bind(user.id, ...ids).all<{ discovery_id: number; reaction_type: string }>() : null,
    user ? ctx.env.DB.prepare(`SELECT discovery_id FROM bookmarks WHERE user_id = ? AND discovery_id IN (${ph})`).bind(user.id, ...ids).all<{ discovery_id: number }>() : null,
  ]);
  const savedSet = new Set(saved?.results.map(s => s.discovery_id));
  return rows.map(r => ({
    id: r.id, slug: r.slug, title: r.title, description: r.description, url: r.url, domain: r.domain,
    imageUrl: r.image_url, faviconUrl: r.favicon_url,
    category: { slug: r.cat_slug, name: r.cat_name },
    tags: tags.results.filter(t => t.discovery_id === r.id).map(t => ({ name: t.name, slug: t.slug })),
    submittedBy: r.source === 'seed' ? 'stumble-club-curators' : (r.user_status === 'banned' ? 'removed-identity' : (r.alias || 'a stranger')),
    source: r.source, featured: !!r.featured, status: r.status,
    createdAt: r.approved_at || r.created_at,
    reactions: Object.fromEntries(REACTIONS.map(k => [k, reacts.results.find(x => x.discovery_id === r.id && x.reaction_type === k)?.n || 0])),
    saveCount: r.save_count,
    viewer: user ? { reactions: mine!.results.filter(m => m.discovery_id === r.id).map(m => m.reaction_type), saved: savedSet.has(r.id) } : null,
  }));
}
export type Discovery = Awaited<ReturnType<typeof hydrate>>[number];

// --- listing ------------------------------------------------------------------------------
const SECTIONS = ['fresh', 'trending', 'favorites', 'recent', 'featured', 'random'] as const;

export async function listDiscoveries(ctx: Ctx) {
  const sp = ctx.url.searchParams;
  const section = sp.get('section') ? oneOf(sp.get('section'), SECTIONS, 'section') : 'fresh';
  const category = sp.get('category');
  const tag = sp.get('tag');
  const q = sp.get('q')?.trim().slice(0, 80) || '';
  const limit = Math.min(Math.max(Number(sp.get('limit')) || 12, 1), 30);
  const user = await currentUser(ctx);
  const where: string[] = ["d.status = 'approved'"]; const args: unknown[] = [];
  if (category) { where.push('c.slug = ?'); args.push(category); }
  if (tag) { where.push('d.id IN (SELECT dt.discovery_id FROM discovery_tags dt JOIN tags t ON t.id = dt.tag_id WHERE t.slug = ?)'); args.push(tag); }
  if (q) {
    where.push(`(d.title LIKE ?1x OR d.description LIKE ?1x OR d.domain LIKE ?1x OR d.id IN (SELECT dt.discovery_id FROM discovery_tags dt JOIN tags t ON t.id = dt.tag_id WHERE t.name LIKE ?1x))`);
  }
  // Positional binding: rewrite ?1x placeholders into ordinary ? with repeated args.
  let whereSql = where.join(' AND ');
  if (q) { const like = `%${q.replace(/[%_\\]/g, m => '\\' + m)}%`; whereSql = whereSql.replace(/LIKE \?1x/g, "LIKE ? ESCAPE '\\'"); args.push(like, like, like, like); }

  if (section === 'trending') return trending(ctx, user, whereSql, args, limit, sp.get('cursor'));
  if (section === 'random') {
    const rows = await ctx.env.DB.prepare(`${SELECT} WHERE ${whereSql} ORDER BY RANDOM() LIMIT ?`).bind(...args, limit).all<Row>();
    return { items: await hydrate(ctx, rows.results, user), nextCursor: null };
  }
  const order = section === 'favorites' ? { col: '(d.reaction_count + d.save_count)', dir: 'DESC' } : { col: 'COALESCE(d.approved_at, d.created_at)', dir: 'DESC' };
  if (section === 'recent') whereSql += " AND d.source != 'seed'";
  if (section === 'featured') whereSql += ' AND d.featured = 1';
  const cur = decodeCursor<{ v: number; id: number }>(sp.get('cursor'));
  if (cur) { whereSql += ` AND (${order.col} < ? OR (${order.col} = ? AND d.id < ?))`; args.push(cur.v, cur.v, cur.id); }
  const rows = await ctx.env.DB.prepare(`${SELECT} WHERE ${whereSql} ORDER BY ${order.col} ${order.dir}, d.id DESC LIMIT ?`).bind(...args, limit + 1).all<Row & { sortv?: number }>();
  const page = rows.results.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor = rows.results.length > limit && last ? encodeCursor({ v: section === 'favorites' ? last.reaction_count + last.save_count : (last.approved_at || last.created_at), id: last.id }) : null;
  return { items: await hydrate(ctx, page, user), nextCursor };
}

async function trending(ctx: Ctx, user: User | null, whereSql: string, args: unknown[], limit: number, cursor: string | null) {
  const since = now() - 7 * 86400;
  const offset = decodeCursor<{ o: number }>(cursor)?.o || 0;
  const key = `trending:${whereSql}:${JSON.stringify(args)}`;
  const ranked = await cached(ctx.env, key, 300, async () => {
    const r = await ctx.env.DB.prepare(
      `SELECT d.id,
        (SELECT COUNT(*) FROM reactions r WHERE r.discovery_id = d.id AND r.created_at > ?) * 3 +
        (SELECT COUNT(*) FROM bookmarks b WHERE b.discovery_id = d.id AND b.created_at > ?) * 4 +
        (SELECT COUNT(*) FROM events e WHERE e.type = 'open' AND e.target_type = 'discovery' AND e.target_id = CAST(d.id AS TEXT) AND e.created_at > ?) AS score
       FROM discoveries d JOIN categories c ON c.id = d.category_id WHERE ${whereSql}
       ORDER BY score DESC, d.reaction_count DESC, COALESCE(d.approved_at, d.created_at) DESC LIMIT 200`
    ).bind(since, since, since, ...args).all<{ id: number; score: number }>();
    return r.results;
  });
  const slice = ranked.slice(offset, offset + limit);
  if (!slice.length) return { items: [], nextCursor: null, basis: 'activity' };
  const ph = slice.map(() => '?').join(',');
  const rows = await ctx.env.DB.prepare(`${SELECT} WHERE d.id IN (${ph})`).bind(...slice.map(s => s.id)).all<Row>();
  const byId = new Map(rows.results.map(r => [r.id, r]));
  const items = await hydrate(ctx, slice.map(s => byId.get(s.id)!).filter(Boolean), user);
  const scores = new Map(slice.map(s => [s.id, s.score]));
  return {
    items: items.map(i => ({ ...i, trendScore: scores.get(i.id) || 0 })),
    nextCursor: offset + limit < ranked.length ? encodeCursor({ o: offset + limit }) : null,
    // Honest labelling: if nobody has reacted/saved/opened this week, the order is a fallback.
    basis: ranked.some(r => r.score > 0) ? 'activity' : 'fallback',
  };
}

// --- random engine --------------------------------------------------------------------------
let lastHealthRun = 0;
async function healthCheckOneSite(env: Env) {
  const t = now();
  if (t - lastHealthRun < 60) return;
  lastHealthRun = t;
  try {
    const staleBefore = t - 86400;
    const site = await env.DB.prepare(
      "SELECT id, url, fail_count FROM discoveries WHERE status = 'approved' AND last_checked_at < ? ORDER BY last_checked_at ASC LIMIT 1"
    ).bind(staleBefore).first<{ id: number; url: string; fail_count: number }>();
    if (!site) return;
    let ok = false;
    try {
      const res = await safeFetch(new URL(site.url), { timeoutMs: 8000, maxBytes: 4096 });
      ok = res.status === 200;
    } catch {
      ok = false;
    }
    if (ok) {
      await env.DB.prepare('UPDATE discoveries SET last_checked_at = ?, fail_count = 0 WHERE id = ?').bind(t, site.id).run();
    } else {
      const nextFail = (site.fail_count || 0) + 1;
      if (nextFail >= 2) {
        await env.DB.prepare(
          "UPDATE discoveries SET status = 'removed', fail_count = ?, last_checked_at = ?, moderation_note = 'Auto-hidden: failed health check twice' WHERE id = ?"
        ).bind(nextFail, t, site.id).run();
        await bust(env, 'pool:random', 'activity');
      } else {
        await env.DB.prepare('UPDATE discoveries SET fail_count = ?, last_checked_at = ? WHERE id = ?').bind(nextFail, t, site.id).run();
      }
    }
  } catch (e) {
    log('warn', 'health_check_error', { err: String(e) });
  }
}

export async function randomDiscovery(ctx: Ctx) {
  const mode = oneOf(ctx.url.searchParams.get('mode') || 'random', MODES, 'mode');
  const exclude = Number(ctx.url.searchParams.get('exclude')) || 0;
  const peek = ctx.url.searchParams.get('peek') === '1';
  const { user } = await ensureUser(ctx);
  if (user.status === 'banned') throw new ApiError(403, 'banned', 'This anonymous identity has been suspended.');
  await rateLimit(ctx, 'stumble', user.id, 300, 3600);

  const pool = await cached(ctx.env, `pool:${mode}`, 120, async () => {
    const r = mode === 'random'
      ? await ctx.env.DB.prepare("SELECT id FROM discoveries WHERE status = 'approved'").all<{ id: number }>()
      : await ctx.env.DB.prepare("SELECT d.id FROM discoveries d JOIN categories c ON c.id = d.category_id WHERE d.status = 'approved' AND c.slug = ?").bind(mode).all<{ id: number }>();
    return r.results.map(x => x.id);
  });
  if (!pool.length) throw new ApiError(404, 'empty', 'Nothing in this corner yet. Try another mode.');
  const s = await ctx.env.DB.prepare('SELECT discovery_id FROM views WHERE user_id = ? ORDER BY created_at DESC LIMIT 3000').bind(user.id).all<{ discovery_id: number }>();
  const seen = new Set(s.results.map(x => x.discovery_id));

  let candidates = pool.filter(id => !seen.has(id) && id !== exclude);
  let cycled = false;
  if (!candidates.length) {
    // Everything here has been seen: start a new lap, still avoiding the current one.
    cycled = true;
    candidates = pool.filter(id => id !== exclude);
    if (!candidates.length) candidates = pool;
  }
  const id = candidates[randInt(candidates.length)];
  const row = await ctx.env.DB.prepare(`${SELECT} WHERE d.id = ?`).bind(id).first<Row>();
  if (!row) { await bust(ctx.env, `pool:${mode}`); throw new ApiError(503, 'retry', 'Try again.'); }
  const t = now();
  if (!peek) {
    const writes = [
      ctx.env.DB.prepare("INSERT INTO events (type, target_type, target_id, day, created_at) VALUES ('stumble', 'discovery', ?, ?, ?)").bind(String(id), today(), t),
      ctx.env.DB.prepare('INSERT OR REPLACE INTO views (user_id, discovery_id, created_at) VALUES (?, ?, ?)').bind(user.id, id, t),
    ];
    if (cycled) {
      // Reset seen history on full cycle so the next lap also has no repeats
      writes.unshift(ctx.env.DB.prepare('DELETE FROM views WHERE user_id = ?').bind(user.id));
    }
    ctx.waitUntil(ctx.env.DB.batch(writes));
  }
  ctx.waitUntil(healthCheckOneSite(ctx.env));
  const [item] = await hydrate(ctx, [row], user);
  return { item, mode, cycled, remaining: Math.max(candidates.length - 1, 0), poolSize: pool.length };
}

// --- detail ----------------------------------------------------------------------------------
export async function getDiscovery(ctx: Ctx) {
  const slug = ctx.params.slug;
  const user = await currentUser(ctx);
  const row = await ctx.env.DB.prepare(`${SELECT} WHERE d.slug = ?`).bind(slug).first<Row>();
  // Pending items are visible only to their submitter, with a clear status.
  if (!row || (row.status !== 'approved' && !(user && row.status === 'pending' && await isCreator(ctx, row.id, user.id)))) {
    throw new ApiError(404, 'not_found', 'This discovery does not exist or was removed.');
  }
  const [item] = await hydrate(ctx, [row], user);
  const related = await ctx.env.DB.prepare(
    `${SELECT} WHERE d.status = 'approved' AND d.id != ? AND (d.category_id = ? OR d.id IN (
       SELECT dt2.discovery_id FROM discovery_tags dt1 JOIN discovery_tags dt2 ON dt2.tag_id = dt1.tag_id WHERE dt1.discovery_id = ?))
     ORDER BY (SELECT COUNT(*) FROM discovery_tags a JOIN discovery_tags b ON a.tag_id = b.tag_id WHERE a.discovery_id = ? AND b.discovery_id = d.id) DESC, RANDOM() LIMIT 6`
  ).bind(row.id, row.category_id, row.id, row.id).all<Row>();
  const trails = await ctx.env.DB.prepare(
    `SELECT t.slug, t.title, u.anonymous_alias AS alias, (SELECT COUNT(*) FROM trail_items x WHERE x.trail_id = t.id) AS steps
     FROM trail_items ti JOIN trails t ON t.id = ti.trail_id JOIN users u ON u.id = t.user_id
     WHERE ti.discovery_id = ? AND t.visibility = 'public' AND t.status = 'active' AND u.status != 'banned' LIMIT 5`
  ).bind(row.id).all();
  return { item, related: await hydrate(ctx, related.results, user), trails: trails.results };
}
async function isCreator(ctx: Ctx, id: number, userId: string) {
  return !!(await ctx.env.DB.prepare('SELECT 1 FROM discoveries WHERE id = ? AND created_by = ?').bind(id, userId).first());
}

// --- submission --------------------------------------------------------------------------------
export async function createDiscovery(ctx: Ctx) {
  const { user } = await ensureUser(ctx);
  if (user.status === 'banned') throw new ApiError(403, 'banned', 'Not allowed here');
  const b = await body(ctx);
  await rateLimit(ctx, 'submit', user.id, 5, 86400);
  await rateLimit(ctx, 'submit_ip', ctx.ipHash, 5, 86400);

  const u = validatePublicUrl(b.url);
  await assertDomainAllowed(ctx.env, u.hostname);
  rejectIf(checkDiscoveryText(ctx.env, u.hostname, ''));

  const inputNorm = normalizeUrl(u);
  const inputDomain = u.hostname.replace(/^www\./, '').toLowerCase();
  const preDup = await ctx.env.DB.prepare(
    'SELECT id FROM discoveries WHERE url_norm = ? OR domain = ? LIMIT 1'
  ).bind(inputNorm, inputDomain).first();
  if (preDup) throw new ApiError(409, 'duplicate', 'Already in the club');

  const meta = await extractMeta(u);
  const finalUrl = new URL(meta.url);
  const finalDomain = meta.domain.toLowerCase();
  const finalNorm = normalizeUrl(finalUrl);

  await assertDomainAllowed(ctx.env, finalUrl.hostname);
  const postDup = await ctx.env.DB.prepare(
    'SELECT id FROM discoveries WHERE url_norm = ? OR domain = ? LIMIT 1'
  ).bind(finalNorm, finalDomain).first();
  if (postDup) throw new ApiError(409, 'duplicate', 'Already in the club');

  const title = cleanText(meta.title || finalDomain, 'title', { min: 1, max: 100 });
  const description = cleanText(meta.description || finalDomain, 'description', { min: 1, max: 400, multiline: true });

  rejectIf(checkDiscoveryText(ctx.env, finalDomain, title, description));

  const safety = await safeBrowsing(ctx.env, finalUrl.href);
  if (safety === 'flagged') throw new ApiError(422, 'unsafe', 'Not allowed here');

  const cat = await ctx.env.DB.prepare(
    "SELECT id FROM categories WHERE slug = 'hidden-gems' LIMIT 1"
  ).first<{ id: number }>();
  const categoryId = cat?.id ?? 1;

  const slug = `${slugify(title)}-${randomCode(4).toLowerCase()}`;
  const t = now();
  const r = await ctx.env.DB.prepare(
    `INSERT INTO discoveries (slug, title, description, url, url_norm, domain, image_url, favicon_url, category_id, status, source, meta_status, safety_status, created_by, created_at, approved_at, last_checked_at, fail_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', 'community', 'fetched', ?, ?, ?, ?, ?, 0) RETURNING id`
  ).bind(slug, title, description, finalUrl.href, finalNorm, finalDomain, meta.image, meta.favicon, categoryId, safety, user.id, t, t, t).first<{ id: number }>();
  const discoveryId = r!.id;

  await ctx.env.DB.prepare(
    "INSERT INTO events (type, target_type, target_id, day, created_at) VALUES ('submit', 'discovery', ?, ?, ?)"
  ).bind(String(discoveryId), today(), t).run();

  await bust(ctx.env, 'pool:random', 'pool:hidden-gems', 'categories', 'activity');
  return { ok: true, id: discoveryId, slug, status: 'live', message: "It's live! Thanks." };
}

// --- interactions ------------------------------------------------------------------------------------
async function approvedId(ctx: Ctx) {
  const id = intParam(ctx.params.id, 'id');
  const d = await ctx.env.DB.prepare("SELECT id FROM discoveries WHERE id = ? AND status = 'approved'").bind(id).first<{ id: number }>();
  if (!d) throw new ApiError(404, 'not_found', 'Discovery not found.');
  return id;
}

export async function recordOpen(ctx: Ctx) {
  const { user } = await ensureUser(ctx);
  const id = await approvedId(ctx);
  await rateLimit(ctx, 'open', ctx.ipHash, 300, 3600);
  const t = now();
  await ctx.env.DB.batch([
    ctx.env.DB.prepare("INSERT INTO events (type, target_type, target_id, day, created_at) VALUES ('stumble', 'discovery', ?, ?, ?)").bind(String(id), today(), t),
    ctx.env.DB.prepare("INSERT INTO events (type, target_type, target_id, day, created_at) VALUES ('open', 'discovery', ?, ?, ?)").bind(String(id), today(), t),
    ctx.env.DB.prepare('INSERT OR REPLACE INTO views (user_id, discovery_id, created_at) VALUES (?, ?, ?)').bind(user.id, id, t),
    ctx.env.DB.prepare('UPDATE discoveries SET open_count = open_count + 1 WHERE id = ?').bind(id),
  ]);
  return { ok: true };
}

export async function categories(ctx: Ctx) {
  return cached(ctx.env, 'categories', 300, async () => {
    const r = await ctx.env.DB.prepare(`SELECT c.name, c.slug, c.description, (SELECT COUNT(*) FROM discoveries d WHERE d.category_id = c.id AND d.status = 'approved') AS count FROM categories c ORDER BY c.sort, c.id`).all();
    return { items: r.results };
  });
}

/** Genuine aggregate activity only. No user ids, no fabricated numbers. */
export async function activity(ctx: Ctx) {
  return cached(ctx.env, 'activity', 60, async () => {
    const t = now();
    const r = await ctx.env.DB.prepare(
      `SELECT
        (SELECT COUNT(*) FROM events WHERE type = 'stumble' AND created_at > ?) AS stumblesLastHour,
        (SELECT COUNT(*) FROM events WHERE type = 'stumble' AND created_at > ?) AS stumblesToday,
        (SELECT COUNT(*) FROM events WHERE type = 'stumble') AS stumblesAllTime,
        (SELECT COUNT(*) FROM discoveries WHERE status = 'approved') AS discoveries,
        (SELECT COUNT(*) FROM discoveries WHERE status = 'approved' AND source != 'seed') AS communityDiscoveries`
    ).bind(t - 3600, t - 86400).first();
    return { ...r, asOf: t };
  });
}

export async function search(ctx: Ctx) {
  const q = (ctx.url.searchParams.get('q') || '').trim().slice(0, 80);
  if (q.length < 2) return { discoveries: [], trails: [], tags: [] };
  const like = `%${q.replace(/[%_\\]/g, m => '\\' + m)}%`;
  const user = await currentUser(ctx);
  const [d, t, tg] = await Promise.all([
    ctx.env.DB.prepare(`${SELECT} WHERE d.status = 'approved' AND (d.title LIKE ?1 ESCAPE '\\' OR d.description LIKE ?1 ESCAPE '\\' OR d.domain LIKE ?1 ESCAPE '\\' OR d.id IN (SELECT dt.discovery_id FROM discovery_tags dt JOIN tags t ON t.id = dt.tag_id WHERE t.name LIKE ?1 ESCAPE '\\'))
      ORDER BY CASE WHEN d.title LIKE ?1 ESCAPE '\\' THEN 0 ELSE 1 END, d.reaction_count DESC LIMIT 24`).bind(like).all<Row>(),
    ctx.env.DB.prepare(`SELECT t.slug, t.title, t.description, u.anonymous_alias AS alias FROM trails t JOIN users u ON u.id = t.user_id WHERE t.visibility = 'public' AND t.status = 'active' AND (t.title LIKE ?1 ESCAPE '\\' OR t.description LIKE ?1 ESCAPE '\\') LIMIT 6`).bind(like).all(),
    ctx.env.DB.prepare(`SELECT t.name, t.slug, COUNT(*) n FROM tags t JOIN discovery_tags dt ON dt.tag_id = t.id JOIN discoveries d ON d.id = dt.discovery_id AND d.status = 'approved' WHERE t.name LIKE ?1 ESCAPE '\\' GROUP BY t.id ORDER BY n DESC LIMIT 10`).bind(like).all(),
  ]);
  return { discoveries: await hydrate(ctx, d.results, user), trails: t.results, tags: tg.results };
}
