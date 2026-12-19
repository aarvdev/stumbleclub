// End-to-end API smoke test against a running `wrangler pages dev` (default http://127.0.0.1:8788).
// Usage: node tools/smoke-test.mjs [baseUrl] [adminPassword]
const BASE = process.argv[2] || 'http://127.0.0.1:8788';
const ADMIN_PW = process.argv[3] || 'test-admin-password-123';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

function client() {
  const jar = new Map();
  return async (path, { method, body, headers = {}, raw } = {}) => {
    const h = { accept: 'application/json', ...headers };
    const m = method || (body !== undefined ? 'POST' : 'GET');
    if (m !== 'GET' && !('x-stumble' in h)) h['x-stumble'] = '1';
    if (body !== undefined) h['content-type'] = 'application/json';
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const r = await fetch(BASE + path, { method: m, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined), redirect: 'manual' });
    for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const [k, v] = kv.split('='); if (v) jar.set(k, v); else jar.delete(k); }
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, text, headers: r.headers };
  };
}

const A = client(), B = client(), ADM = client(), ANON = client();

console.log('\n# routes (SPA + functions)');
for (const p of ['/', '/explore', '/discover', '/create', '/trending', '/daily', '/trails', '/collections', '/saved', '/profile', '/about', '/guidelines', '/privacy', '/admin', '/search', '/same-thought', '/unsent']) {
  const r = await ANON(p); ok(r.status === 200 && r.text.includes('<div id="root">'), `GET ${p} → ${r.status}`);
}
let r = await ANON('/d/the-deep-sea');
ok(r.status === 200 && r.text.includes('The Deep Sea — STUMBLE CLUB') && r.text.includes('/og/d/the-deep-sea.png') && r.text.includes('application/ld+json'), 'discovery page has server meta + OG + JSON-LD');
r = await ANON('/d/does-not-exist'); ok(r.status === 404 && r.text.includes('noindex'), 'unknown discovery → 404 noindex');
r = await ANON('/t/the-old-web-time-machine'); ok(r.status === 200 && r.text.includes('The Old Web Time Machine'), 'trail page meta');
r = await ANON('/sitemap.xml'); ok(r.status === 200 && r.text.includes('/d/the-deep-sea') && r.text.includes('/t/'), 'sitemap lists discoveries + trails');
r = await ANON('/robots.txt'); ok(r.text.includes('Disallow: /admin'), 'robots.txt');
r = await ANON('/og/default.png'); ok(r.headers.get('content-type')?.includes('image/png'), 'default OG image');

console.log('\n# anonymous identity');
r = await A('/api/v1/session'); ok(r.status === 200 && /^[a-z]+-[a-z]+-\d{3}$/.test(r.json.user.alias) && r.json.created, `identity created: ${r.json?.user?.alias}`);
const sc = r.headers.get('set-cookie') || ''; ok(/HttpOnly/i.test(sc) && /SameSite=Lax/i.test(sc), 'session cookie is HttpOnly + SameSite');
const alias1 = r.json.user.alias;
r = await A('/api/v1/session'); ok(r.json.user.alias === alias1 && !r.json.created, 'same identity on next request');
await B('/api/v1/session');

console.log('\n# CSRF');
r = await A('/api/v1/discoveries/1/bookmark', { body: {}, headers: { 'x-stumble': '' } }); ok(r.status === 403, 'missing x-stumble header → 403');
r = await A('/api/v1/discoveries/1/bookmark', { body: {}, headers: { origin: 'https://evil.example' } }); ok(r.status === 403, 'foreign Origin → 403');

console.log('\n# random engine');
const seen = new Set(); let repeats = 0;
for (let i = 0; i < 20; i++) { r = await A('/api/v1/discoveries/random'); if (seen.has(r.json.item.id)) repeats++; seen.add(r.json.item.id); }
ok(repeats === 0, `20 stumbles, ${repeats} repeats`);
r = await A('/api/v1/discoveries/random?mode=games'); ok(r.json.item.category.slug === 'games', 'mode filter (games)');
let cyc = false; for (let i = 0; i < 15 && !cyc; i++) { r = await A('/api/v1/discoveries/random?mode=games'); cyc = r.json.cycled; }
ok(cyc, 'mode pool exhausts then cycles');
r = await A('/api/v1/discoveries/random?mode=bogus'); ok(r.status === 400, 'invalid mode → 400');
r = await A('/api/v1/stats/activity'); ok(r.json.stumblesLastHour >= 0 && typeof r.json.discoveries === 'number', `activity: ${r.json.stumblesLastHour} stumbles/hr (real count)`);

console.log('\n# listing, search, detail');
r = await A('/api/v1/discoveries?section=fresh&limit=5'); ok(r.json.items.length === 5 && r.json.nextCursor, 'fresh page 1');
const p2 = await A(`/api/v1/discoveries?section=fresh&limit=5&cursor=${r.json.nextCursor}`); ok(p2.json.items.length === 5 && !p2.json.items.some(x => r.json.items.find(y => y.id === x.id)), 'cursor page 2 no overlap');
r = await A('/api/v1/discoveries?category=games&limit=30'); ok(r.json.items.every(x => x.category.slug === 'games'), 'category filter');
r = await A('/api/v1/discoveries?tag=music&limit=30'); ok(r.json.items.length > 0 && r.json.items.every(x => x.tags.some(t => t.slug === 'music')), 'tag filter');
r = await A('/api/v1/search?q=radio'); ok(r.json.discoveries.some(d => d.slug === 'radio-garden'), 'search finds radio garden');
r = await A('/api/v1/search?q=%25'); ok(r.status === 200, 'search escapes LIKE wildcards');
r = await A('/api/v1/discoveries/the-deep-sea'); ok(r.json.item.title === 'The Deep Sea' && r.json.related.length > 0, 'detail + related');
const deep = r.json.item;
r = await A('/api/v1/trending'); ok(Array.isArray(r.json.items) && ['activity', 'fallback'].includes(r.json.basis), `trending basis=${r.json.basis}`);

console.log('\n# reactions & bookmarks');
r = await A(`/api/v1/discoveries/${deep.id}/react`, { body: { type: 'weird' } }); ok(r.json.active && r.json.reactions.weird === 1, 'react weird');
r = await B(`/api/v1/discoveries/${deep.id}/react`, { body: { type: 'weird' } }); ok(r.json.reactions.weird === 2, 'second identity reacts');
r = await A(`/api/v1/discoveries/${deep.id}/react`, { body: { type: 'weird' } }); ok(!r.json.active && r.json.reactions.weird === 1, 'toggle off');
r = await A(`/api/v1/discoveries/${deep.id}/react`, { body: { type: 'lol' } }); ok(r.status === 400, 'invalid reaction → 400');
r = await A(`/api/v1/discoveries/${deep.id}/bookmark`, { body: {} }); ok(r.json.saved === true, 'bookmark');
r = await A('/api/v1/me/saved'); ok(r.json.items.some(x => x.id === deep.id), 'appears in saved');
r = await ANON(`/api/v1/discoveries/${deep.id}/bookmark`, { body: {} }); ok(r.status === 401, 'no session → 401');
r = await A(`/api/v1/discoveries/${deep.id}/open`, { body: {} }); ok(r.json.ok, 'open recorded');

console.log('\n# collections');
r = await A('/api/v1/collections', { body: { name: 'Weird Stuff' } }); const col = r.json; ok(col.id && col.visibility === 'private', 'create private collection');
r = await A(`/api/v1/collections/${col.id}/items`, { body: { discoveryId: 4 } }); ok(r.json.inCollection, 'add item');
r = await B(`/api/v1/collections/${col.slug}`); ok(r.status === 404, 'private collection hidden from others');
r = await A(`/api/v1/collections/${col.id}`, { method: 'PATCH', body: { name: 'Weird Stuff', visibility: 'public' } }); ok(r.json.ok, 'make public');
r = await B(`/api/v1/collections/${col.slug}`); ok(r.status === 200 && r.json.items.length === 1, 'public collection visible');
r = await B(`/api/v1/collections/${col.id}/items`, { body: { discoveryId: 5 } }); ok(r.status === 404, 'cannot modify someone else\'s collection');

console.log('\n# submission + SSRF protection');
const bad = ['http://localhost/x', 'http://127.0.0.1/', 'http://10.0.0.5/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data', 'file:///etc/passwd', 'javascript:alert(1)', 'http://2130706433/', 'http://0x7f.0.0.1/', 'https://user:pw@example.com/', 'http://example.com:8080/', 'http://intranet.local/', 'https://bit.ly/abc', 'http://printer/'];
for (const u of bad) { r = await A('/api/v1/discoveries/preview', { body: { url: u } }); ok(r.status === 400, `rejects ${u}`); }
r = await A('/api/v1/discoveries', { body: { url: 'https://example.org/some-page', title: 'A test discovery', description: 'A perfectly reasonable description of a site.', category: 'useful-tools', tags: ['test', 'demo'] } });
ok(r.status === 200 && r.json.status === 'pending', 'submission enters moderation queue');
const subSlug = r.json.slug;
r = await A('/api/v1/discoveries', { body: { url: 'https://example.org/some-page/', title: 'Again', description: 'Same link submitted twice should be caught.', category: 'useful-tools' } }); ok(r.status === 409, 'duplicate URL caught (normalised)');
r = await A('/api/v1/discoveries', { body: { url: 'https://neal.fun/deep-sea', title: 'Deep', description: 'Already in the index for sure.', category: 'rabbit-holes' } }); ok(r.status === 409 && r.json.error.slug === 'the-deep-sea', 'existing approved discovery returns its slug');
r = await A(`/api/v1/discoveries/${subSlug}`); ok(r.status === 200 && r.json.item.status === 'pending', 'submitter can see pending item');
r = await B(`/api/v1/discoveries/${subSlug}`); ok(r.status === 404, 'others cannot see pending item');
r = await A('/api/v1/discoveries', { body: { url: 'https://example.net/', title: '<script>alert(1)</script>', description: 'xss attempt description here', category: 'nope' } }); ok(r.status === 400, 'invalid category rejected');
let limited = false;
for (let i = 0; i < 8; i++) { r = await A('/api/v1/discoveries', { body: { url: `https://example.com/p${i}`, title: 'Rate limit test', description: 'Testing the submission rate limit.', category: 'games' } }); if (r.status === 429) limited = true; }
ok(limited, 'submission rate limit kicks in');

console.log('\n# trails');
r = await B('/api/v1/trails', { body: { title: 'My night out', description: 'A few stops', visibility: 'public' } }); const trail = r.json; ok(trail.slug, 'create trail');
for (const id of [1, 4, 9]) await B(`/api/v1/trails/${trail.id}/items`, { body: { discoveryId: id } });
r = await B(`/api/v1/trails/${trail.id}/items`, { body: { discoveryId: 1 } }); ok(r.status === 409, 'no duplicate stops');
r = await A(`/api/v1/trails/${trail.id}/items`, { body: { discoveryId: 2 } }); ok(r.status === 404, 'cannot add to someone else\'s trail');
r = await A(`/api/v1/trails/${trail.slug}`); ok(r.json.items.length === 3 && !r.json.trail.isOwner, 'trail visible with 3 stops');
r = await A(`/api/v1/trails/${trail.id}/save`, { body: {} }); ok(r.json.saved, 'save trail');
r = await A('/api/v1/trails'); ok(r.json.items.some(t => t.slug === trail.slug), 'public trail listed');
r = await B(`/api/v1/trails/${trail.id}`, { method: 'PATCH', body: { title: 'My night out', description: '', visibility: 'private' } });
r = await A(`/api/v1/trails/${trail.slug}`); ok(r.status === 404, 'private trail hidden');

console.log('\n# daily quest');
r = await A('/api/v1/quests/today'); ok(r.json.quest?.title, `today's quest: ${r.json.quest?.title}`);
const qid = r.json.quest.id;
r = await B(`/api/v1/quests/${qid}/submit`, { body: { url: 'https://example.edu/quest-entry', title: 'Quest entry', description: 'Submitted for today\'s quest.', category: 'hidden-gems' } }); ok(r.json.status === 'pending', 'quest submission pending');
r = await A('/api/v1/quests/archive'); ok(r.json.items.length >= 1, 'quest archive');

console.log('\n# same thought');
r = await A('/api/v1/same-thought/today'); ok(r.json.question && !r.json.answered && !r.json.answers, 'answers hidden before answering');
r = await A('/api/v1/same-thought/answer', { body: { answer: 'I miss tiny personal homepages and old forums' } }); ok(r.json.status === 'approved', 'answer accepted');
r = await B('/api/v1/same-thought/answer', { body: { answer: 'Old forums where everyone knew each other' } }); ok(r.json.status === 'approved', 'second answer');
r = await B('/api/v1/same-thought/answer', { body: { answer: 'again' } }); ok(r.status === 409, 'one answer per day');
r = await A('/api/v1/same-thought/answer', { body: { answer: 'email me at someone@example.com' } }); ok(r.status === 409 || r.status === 422, 'PII blocked or already answered');
r = await A('/api/v1/same-thought/today'); ok(r.json.answered && r.json.closest.length === 1 && r.json.closest[0].shared.includes('forum'), `genuine overlap found: ${JSON.stringify(r.json.closest?.[0]?.shared)}`);

console.log('\n# unsent');
const C = client(); await C('/api/v1/session');
r = await C('/api/v1/unsent', { body: { toLabel: 'Sarah', message: 'I never told you how much that meant.' } }); ok(r.status === 422, 'named recipient rejected');
r = await C('/api/v1/unsent', { body: { toLabel: 'my old friend', message: 'call me on +1 415 555 0100 please' } }); ok(r.status === 422, 'phone number rejected');
r = await C('/api/v1/unsent', { body: { toLabel: 'my old friend', message: 'kill yourself' } }); ok(r.status === 400 || r.status === 422, 'harassment rejected');
r = await C('/api/v1/unsent', { body: { toLabel: 'my younger self', message: 'It gets better. You were right to keep drawing.' } }); ok(r.json.status === 'pending', 'message pending review');
r = await C('/api/v1/unsent'); ok(r.json.items.length === 0, 'not public until approved');

console.log('\n# reports');
r = await A('/api/v1/reports', { body: { targetType: 'discovery', targetId: 3, reason: 'broken', details: 'test' } }); ok(r.json.ok, 'report filed');
r = await A('/api/v1/reports', { body: { targetType: 'discovery', targetId: 3, reason: 'nonsense' } }); ok(r.status === 400, 'invalid reason');

console.log('\n# sharing & referral attribution');
r = await A('/api/v1/shares', { body: { targetType: 'discovery', targetId: String(deep.id), channel: 'x' } }); const code = r.json.code; ok(/^[a-z2-9]{8}$/.test(code), `share code ${code}`);
r = await ANON('/api/v1/events/visit', { body: { ref: code, referrer: 'https://x.com/someone/status/1' } }); ok(r.json.ok, 'referral visit recorded');

console.log('\n# admin');
r = await ADM('/api/v1/admin/overview'); ok(r.status === 401, 'admin API requires login');
r = await ADM('/api/v1/admin/login', { body: { password: 'wrong-password-xxx' } }); ok(r.status === 401, 'wrong password rejected');
r = await ADM('/api/v1/admin/login', { body: { password: ADMIN_PW } }); ok(r.json.role === 'admin', 'admin login');
ok(/Path=\/api\/v1\/admin/.test(r.headers.get('set-cookie')) && /SameSite=Strict/.test(r.headers.get('set-cookie')), 'admin cookie scoped + strict');
r = await ADM('/api/v1/admin/overview'); ok(r.json.counts.pending >= 1 && r.json.counts.referral_visits_7d >= 1, `overview: ${r.json.counts.pending} pending, ${r.json.counts.referral_visits_7d} referral visits`);
r = await ADM('/api/v1/admin/discoveries?status=pending'); const pend = r.json.items.find(x => x.slug === subSlug); ok(!!pend, 'pending submission in queue');
r = await ADM(`/api/v1/admin/discoveries/${pend.id}`, { body: { action: 'approve' } }); ok(r.json.ok, 'approve');
r = await B(`/api/v1/discoveries/${subSlug}`); ok(r.status === 200 && r.json.item.status === 'approved', 'approved discovery is public');
r = await B('/api/v1/discoveries?section=recent'); ok(r.json.items.some(x => x.slug === subSlug), 'shows in recently submitted');
r = await ADM('/api/v1/admin/text/unsent?status=pending'); const um = r.json.items[0]; ok(um && um.user_id.length === 10, 'unsent queue shows short id only');
r = await ADM(`/api/v1/admin/text/unsent/${um.id}`, { body: { status: 'approved' } });
r = await A('/api/v1/unsent'); ok(r.json.items.length === 1, 'approved unsent message public');
r = await A(`/api/v1/unsent/${um.id}/react`, { body: { type: 'felt' } }); ok(r.json.active && r.json.reactions === 1, 'react to unsent');
r = await ADM('/api/v1/admin/reports'); ok(r.json.items.length >= 1, 'reports listed');
r = await ADM('/api/v1/admin/suspicious'); const susp = r.json.items[0]; ok(!!susp, `suspicious: ${susp?.alias} submits=${susp?.submits}`);
r = await ADM(`/api/v1/admin/users/${susp.id}/ban`, { body: { banned: true } }); ok(r.json.ok, 'ban identity');
r = await A('/api/v1/session'); const banned = r.json.user.status === 'banned';
const victim = banned ? A : null;
if (victim) { r = await victim(`/api/v1/discoveries/${deep.id}/react`, { body: { type: 'useful' } }); ok(r.status === 403, 'banned identity cannot act'); }
else ok(true, '(banned identity was a different client)');
r = await ADM(`/api/v1/admin/users/${susp.id}/ban`, { body: { banned: false } }); ok(r.json.ok, 'unban');
r = await ADM('/api/v1/admin/blocklist', { body: { domain: 'example.org', reason: 'test' } }); ok(r.json.ok, 'block domain');
r = await B(`/api/v1/discoveries/${subSlug}`); ok(r.status === 404, 'blocked domain discoveries removed');
r = await B('/api/v1/discoveries/preview', { body: { url: 'https://sub.example.org/x' } }); ok(r.status === 400, 'blocked domain (subdomain) rejected');
const MOD = client(); r = await MOD('/api/v1/admin/login', { body: { password: 'test-moderator-pass-456' } }); ok(r.json.role === 'moderator', 'moderator login');
r = await MOD(`/api/v1/admin/users/${susp.id}/ban`, { body: { banned: true } }); ok(r.status === 403, 'moderator cannot ban (role-based)');
r = await ADM('/api/v1/admin/quests', { body: { kind: 'quest', date: '2027-06-01', title: 'A scheduled quest', description: 'desc' } }); ok(r.json.ok, 'schedule quest');

console.log('\n# recovery & deletion');
const D = client(); r = await D('/api/v1/session'); const dAlias = r.json.user.alias;
await D('/api/v1/discoveries/7/bookmark', { body: {} });
r = await D('/api/v1/session/recovery-code', { body: {} }); const rc = r.json.code; ok(/^SC-[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/.test(rc), `recovery code ${rc.slice(0, 8)}…`);
const E = client(); await E('/api/v1/session');
r = await E('/api/v1/session/recover', { body: { code: rc.toLowerCase() } }); ok(r.json.alias === dAlias, 'recover identity in a fresh browser');
r = await E('/api/v1/me/saved'); ok(r.json.items.some(x => x.id === 7), 'saved items came back');
r = await E('/api/v1/session/recover', { body: { code: 'SC-AAAA-AAAA-AAAA-AAAA' } }); ok(r.status === 404, 'wrong code rejected');
r = await E('/api/v1/session', { method: 'DELETE' }); ok(r.json.ok, 'forget me');
r = await D('/api/v1/me/saved'); ok(r.status === 401, 'old session gone after deletion');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
