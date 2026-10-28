import { ApiError } from './lib';
import { safeFetch, validatePublicUrl } from './security';

export interface PageMeta {
  url: string; domain: string; title: string | null; description: string | null;
  image: string | null; favicon: string | null; redirected: boolean;
}

const clip = (s: string | null, n: number) => {
  if (!s) return null;
  const t = s.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
};
function decodeEntities(s: string) {
  return s.replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos|nbsp|#39);/gi, (_, e: string) => {
    const k = e.toLowerCase();
    if (k === 'amp') return '&'; if (k === 'lt') return '<'; if (k === 'gt') return '>';
    if (k === 'quot') return '"'; if (k === 'apos' || k === '#39') return "'"; if (k === 'nbsp') return ' ';
    const code = k.startsWith('#x') ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return code > 31 && code < 0x10ffff ? String.fromCodePoint(code) : '';
  });
}
/** Only absolute https URLs on public hosts are kept for images. External metadata is never trusted blindly. */
function safeAsset(raw: string | null, base: URL): string | null {
  if (!raw) return null;
  try {
    const u = new URL(decodeEntities(raw.trim()), base);
    if (u.protocol !== 'https:') return null;
    validatePublicUrl(u.href);
    return u.href.length <= 1024 ? u.href : null;
  } catch { return null; }
}

/** Server-side metadata extraction with SSRF protection (see safeFetch). */
export async function extractMeta(input: URL): Promise<PageMeta> {
  let res: Awaited<ReturnType<typeof safeFetch>> | null = null;
  if (input.protocol === 'http:') {
    const httpsUrl = new URL(input.href);
    httpsUrl.protocol = 'https:';
    try {
      const candidate = await safeFetch(httpsUrl, { timeoutMs: 8000, rejectCrossDomainRedirect: true });
      const ct = candidate.contentType.toLowerCase();
      if (candidate.status === 200 && (ct.includes('text/html') || ct.includes('application/xhtml+xml'))) {
        res = candidate;
      }
    } catch {
      // Fall back to http if https isn't available
    }
  }
  if (!res) {
    res = await safeFetch(input, { timeoutMs: 8000, rejectCrossDomainRedirect: true });
  }
  if (res.status !== 200) throw new ApiError(422, 'fetch_failed', "That site didn't load");
  const ct = res.contentType.toLowerCase();
  if (!ct.includes('text/html') && !ct.includes('application/xhtml+xml')) {
    throw new ApiError(422, 'not_html', "That site didn't load");
  }
  const out = { title: null as string | null, ogTitle: null as string | null, desc: null as string | null, ogDesc: null as string | null, ogImage: null as string | null, twImage: null as string | null, icon: null as string | null };
  let titleBuf = '';
  const rw = new HTMLRewriter()
    .on('title', { text(t) { if (titleBuf.length < 400) titleBuf += t.text; } })
    .on('meta', {
      element(el) {
        const key = (el.getAttribute('property') || el.getAttribute('name') || '').toLowerCase();
        const c = el.getAttribute('content');
        if (!c) return;
        if (key === 'og:title' && !out.ogTitle) out.ogTitle = c;
        else if (key === 'description' && !out.desc) out.desc = c;
        else if (key === 'og:description' && !out.ogDesc) out.ogDesc = c;
        else if ((key === 'og:image' || key === 'og:image:secure_url') && !out.ogImage) out.ogImage = c;
        else if ((key === 'twitter:image' || key === 'twitter:image:src') && !out.twImage) out.twImage = c;
      },
    })
    .on('link', {
      element(el) {
        const rel = (el.getAttribute('rel') || '').toLowerCase();
        if (!out.icon && /(^|\s)(icon|shortcut icon|apple-touch-icon)(\s|$)/.test(rel)) out.icon = el.getAttribute('href');
      },
    });
  await rw.transform(new Response(res.bytes, { headers: { 'content-type': 'text/html' } })).arrayBuffer();
  out.title = titleBuf;
  const base = res.finalUrl;
  const domain = base.hostname.replace(/^www\./, '');
  return {
    url: base.href,
    domain,
    title: clip(decodeEntities(out.title || out.ogTitle || ''), 120),
    description: clip(decodeEntities(out.desc || out.ogDesc || ''), 280),
    image: safeAsset(out.ogImage || out.twImage, base),
    favicon: safeAsset(out.icon, base) || `https://icons.duckduckgo.com/ip3/${domain}.ico`,
    redirected: res.redirected,
  };
}
