// Verifies candidate discovery URLs: final status, redirects, title, og:image.
import fs from 'node:fs';
const list = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).filter(c => !c.skip);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const pick = (html, re) => { const m = html.match(re); return m ? m[1].trim() : null; };
const decode = s => s && s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
async function check(c) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(c.url, { headers: { 'user-agent': UA, accept: 'text/html,*/*' }, redirect: 'follow', signal: ctrl.signal });
    const html = (await r.text()).slice(0, 400000);
    const og = decode(pick(html, /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || pick(html, /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i));
    let ogAbs = null; try { if (og) ogAbs = new URL(og, r.url).href; } catch {}
    return { url: c.url, status: r.status, final: r.url, title: decode(pick(html, /<title[^>]*>([^<]{0,200})/i)), og: ogAbs, len: html.length };
  } catch (e) { return { url: c.url, status: 0, error: String(e.cause?.code || e.name) }; }
  finally { clearTimeout(t); }
}
const out = [];
for (let i = 0; i < list.length; i += 8) out.push(...await Promise.all(list.slice(i, i + 8).map(check)));
fs.writeFileSync(process.argv[3], JSON.stringify(out, null, 1));
for (const o of out) console.log(o.status, o.url, '->', o.final === o.url ? '' : o.final, '|', (o.title || o.error || '').slice(0, 50), '| og:', o.og ? 'y' : 'n');
