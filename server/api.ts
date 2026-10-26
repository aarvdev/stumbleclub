import { ApiError, Ctx, Env, json, log, randomHex } from './lib';
import { checkCsrf, ipHashFor } from './security';
import * as D from './discoveries';
import * as S from './social';
import * as A from './admin';

type Handler = (ctx: Ctx) => Promise<unknown>;
const routes: { method: string; re: RegExp; keys: string[]; h: Handler }[] = [];
function on(method: string, path: string, h: Handler) {
  const keys: string[] = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ method, re, keys, h });
}

// --- meta ---
on('GET', '/api/v1/health', async ctx => {
  const t = Date.now();
  const r = await ctx.env.DB.prepare('SELECT COUNT(*) n FROM discoveries').first<{ n: number }>();
  return { ok: true, db: true, discoveries: r?.n ?? 0, dbMs: Date.now() - t, bindings: { kv: !!ctx.env.CACHE, r2: !!ctx.env.MEDIA, turnstile: !!ctx.env.TURNSTILE_SECRET }, time: new Date().toISOString() };
});
on('GET', '/api/v1/config', async ctx => ({
  turnstileSiteKey: ctx.env.TURNSTILE_SECRET ? ctx.env.TURNSTILE_SITE_KEY || null : null,
  uploads: false,
}));

// --- anonymous session (silent, automatic) ---
on('GET', '/api/v1/session', S.me);

// --- discoveries ---
on('GET', '/api/v1/stats/activity', D.activity);
on('GET', '/api/v1/discoveries/random', D.randomDiscovery);
on('POST', '/api/v1/discoveries', D.createDiscovery);
on('POST', '/api/v1/discoveries/:id/open', D.recordOpen);

// --- reports / analytics ---
on('POST', '/api/v1/reports', S.createReport);
on('POST', '/api/v1/events/visit', S.recordVisit);

// --- admin (hidden emergency switch) ---
on('POST', '/api/v1/admin/login', A.adminLogin);
on('POST', '/api/v1/admin/logout', A.adminLogout);
on('GET', '/api/v1/admin/me', A.adminMe);
on('GET', '/api/v1/admin/overview', A.overview);
on('GET', '/api/v1/admin/discoveries', A.listAdminDiscoveries);
on('POST', '/api/v1/admin/discoveries/:id', A.moderateDiscovery);
on('GET', '/api/v1/admin/text/:kind', A.listText);
on('POST', '/api/v1/admin/text/:kind/:id', A.moderateText);
on('GET', '/api/v1/admin/quest-submissions', A.listQuestSubmissions);
on('POST', '/api/v1/admin/quest-submissions/:id', A.questSubmissionAction);
on('GET', '/api/v1/admin/reports', A.listReports);
on('POST', '/api/v1/admin/reports/:id', A.resolveReport);
on('GET', '/api/v1/admin/suspicious', A.suspicious);
on('POST', '/api/v1/admin/users/:id/ban', A.banUser);
on('GET', '/api/v1/admin/categories', A.adminCategories);
on('POST', '/api/v1/admin/categories', A.upsertCategory);
on('POST', '/api/v1/admin/categories/:id', A.upsertCategory);
on('GET', '/api/v1/admin/quests', A.adminQuests);
on('POST', '/api/v1/admin/quests', A.upsertQuest);
on('GET', '/api/v1/admin/blocklist', A.listBlocklist);
on('POST', '/api/v1/admin/blocklist', A.blockDomain);

export async function handleApi(req: Request, env: Env, waitUntil: (p: Promise<unknown>) => void): Promise<Response> {
  const url = new URL(req.url);
  const started = Date.now();
  const ctx: Ctx = { req, env, url, params: {}, waitUntil, setCookies: [], ipHash: '' };
  let res: Response;
  try {
    const matches = routes.filter(r => r.re.test(url.pathname));
    if (!matches.length) throw new ApiError(404, 'not_found', 'No such endpoint.');
    const route = matches.find(r => r.method === req.method);
    if (!route) throw new ApiError(405, 'method_not_allowed', 'Method not allowed.');
    const m = url.pathname.match(route.re)!;
    route.keys.forEach((k, i) => { ctx.params[k] = decodeURIComponent(m[i + 1]); });
    checkCsrf(ctx);
    ctx.ipHash = await ipHashFor(req, env);
    res = json(await route.h(ctx));
  } catch (e) {
    if (e instanceof ApiError) {
      res = json({ error: { code: e.code, message: e.message, ...e.extra } }, e.status, e.status === 429 && e.extra?.retryAfter ? { 'retry-after': String(e.extra.retryAfter) } : {});
    } else {
      const id = randomHex(6);
      log('error', 'unhandled', { id, path: url.pathname, err: e instanceof Error ? e.stack || e.message : String(e) });
      res = json({ error: { code: 'internal', message: 'Something broke on our side.', id } }, 500);
    }
  }
  for (const c of ctx.setCookies) res.headers.append('set-cookie', c);
  res.headers.set('x-content-type-options', 'nosniff');
  res.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  if (res.status >= 500 || Date.now() - started > 1500) log('warn', 'slow_or_failed', { path: url.pathname, status: res.status, ms: Date.now() - started });
  return res;
}
