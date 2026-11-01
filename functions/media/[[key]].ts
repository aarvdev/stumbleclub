import type { Env } from '../../server/lib';

// Serves user-uploaded preview images from R2 (only when the MEDIA bucket is bound).
export const onRequestGet: PagesFunction<Env> = async ({ env, params }) => {
  const key = (Array.isArray(params.key) ? params.key.join('/') : String(params.key || ''));
  if (!env.MEDIA || !/^u\/[a-f0-9]{24}\.(png|jpg|webp)$/.test(key)) return new Response('Not found', { status: 404 });
  const obj = await env.MEDIA.get(key);
  if (!obj) return new Response('Not found', { status: 404 });
  const h = new Headers();
  obj.writeHttpMetadata(h);
  h.set('etag', obj.httpEtag);
  h.set('x-content-type-options', 'nosniff');
  h.set('content-security-policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
  h.set('cache-control', 'public, max-age=31536000, immutable');
  return new Response(obj.body, { headers: h });
};
