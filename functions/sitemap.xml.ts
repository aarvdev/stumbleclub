import type { Env } from '../server/lib';

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const o = (env.SITE_URL || new URL(request.url).origin).replace(/\/$/, '');
  const urls = ['/', '/about', '/privacy', '/terms'].map(p => `<url><loc>${o}${p}</loc></url>`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`, {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' },
  });
};
