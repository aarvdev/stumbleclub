import type { Env } from './lib';
import { OG_SLUGS } from './og-manifest';

export interface SeoData { title: string; description: string; path: string; image?: string | null; noindex?: boolean; jsonld?: unknown; status?: number }

const origin = (env: Env, req: Request) => (env.SITE_URL || new URL(req.url).origin).replace(/\/$/, '');
export const ogFor = (kind: 'd' | 't', slug: string) => (OG_SLUGS[kind] as readonly string[]).includes(slug) ? `/og/${kind}/${slug}.png` : null;

/** Serves the SPA shell with per-page meta tags injected server-side (for crawlers and link previews). */
export async function renderShell(env: Env, req: Request, s: SeoData): Promise<Response> {
  const o = origin(env, req);
  const shell = await env.ASSETS.fetch(new Request(new URL('/', req.url)));
  const url = o + s.path;
  const title = `${s.title} — STUMBLE CLUB`;
  const img = s.image ? (s.image.startsWith('http') ? s.image : o + s.image) : `${o}/og/default.png`;
  const set = (attr: string) => ({ element(el: Element) { el.setAttribute(attr === 'href' ? 'href' : 'content', attr === 'href' ? url : attr); } });
  let rw = new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(title); } })
    .on('meta[name="description"]', set(s.description))
    .on('meta[name="robots"]', set(s.noindex ? 'noindex, nofollow' : 'index, follow'))
    .on('link[rel="canonical"]', { element(el) { el.setAttribute('href', url); } })
    .on('meta[property="og:title"]', set(title))
    .on('meta[property="og:description"]', set(s.description))
    .on('meta[property="og:url"]', set(url))
    .on('meta[property="og:image"]', set(img))
    .on('meta[name="twitter:title"]', set(title))
    .on('meta[name="twitter:description"]', set(s.description))
    .on('meta[name="twitter:image"]', set(img));
  if (s.jsonld) {
    const ld = JSON.stringify(s.jsonld).replace(/</g, '\\u003c');
    rw = rw.on('head', { element(el) { el.append(`<script type="application/ld+json">${ld}</script>`, { html: true }); } });
  }
  const out = rw.transform(shell);
  const h = new Headers(out.headers);
  h.set('content-type', 'text/html; charset=utf-8');
  h.set('cache-control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
  if (s.noindex) h.set('x-robots-tag', 'noindex, nofollow');
  return new Response(out.body, { status: s.status || 200, headers: h });
}
