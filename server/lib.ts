/// <reference types="@cloudflare/workers-types" />
// Core helpers shared by every API route: env, responses, errors, ids, hashing, time.

export interface Env {
  DB: D1Database;
  CACHE?: KVNamespace;            // optional: hot caches (random pools, trending, activity)
  MEDIA?: R2Bucket;               // optional: uploaded preview images
  ASSETS: Fetcher;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  ADMIN_PASSWORD?: string;
  MODERATOR_PASSWORD?: string;
  IP_HASH_SALT?: string;
  SAFE_BROWSING_KEY?: string;
  EXTRA_BLOCKED_TERMS?: string;
  SITE_URL?: string;
}

export interface Ctx {
  req: Request;
  env: Env;
  url: URL;
  params: Record<string, string>;
  waitUntil: (p: Promise<unknown>) => void;
  setCookies: string[];
  ipHash: string;
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public extra?: Record<string, unknown>) { super(message); }
}

export const now = () => Math.floor(Date.now() / 1000);
export const today = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export function randomHex(bytes = 16) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
}

const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1
export function randomCode(len: number) {
  const a = crypto.getRandomValues(new Uint8Array(len));
  return [...a].map(b => B32[b % 32]).join('');
}

export async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function randInt(max: number) {
  const a = crypto.getRandomValues(new Uint32Array(1));
  return a[0] % max;
}

export function slugify(s: string) {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'stumble';
}

// --- input validation -------------------------------------------------------
export async function body<T = Record<string, unknown>>(ctx: Ctx): Promise<T> {
  const len = Number(ctx.req.headers.get('content-length') || '0');
  if (len > 64_000) throw new ApiError(413, 'too_large', 'Request body too large.');
  const ct = ctx.req.headers.get('content-type') || '';
  if (!ct.includes('application/json')) throw new ApiError(415, 'bad_content_type', 'Expected JSON.');
  try {
    const text = await ctx.req.text();
    if (text.length > 64_000) throw new Error();
    const v = JSON.parse(text || '{}');
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error();
    return v as T;
  } catch { throw new ApiError(400, 'bad_json', 'Invalid JSON body.'); }
}

// Strips control characters, normalises whitespace, enforces length.
export function cleanText(v: unknown, field: string, { min = 0, max = 500, multiline = false } = {}): string {
  if (v == null) v = '';
  if (typeof v !== 'string') throw new ApiError(400, 'invalid_' + field, `${field} must be text.`);
  let s = v.normalize('NFC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '');
  s = multiline ? s.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : s.replace(/\s+/g, ' ').trim();
  if (s.length < min) throw new ApiError(400, 'invalid_' + field, min > 1 ? `${field} needs at least ${min} characters.` : `${field} is required.`);
  if (s.length > max) throw new ApiError(400, 'invalid_' + field, `${field} can be at most ${max} characters.`);
  return s;
}

export function oneOf<T extends string>(v: unknown, allowed: readonly T[], field: string): T {
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw new ApiError(400, 'invalid_' + field, `Invalid ${field}.`);
  return v as T;
}

export function intParam(v: unknown, field: string): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 2 ** 40) throw new ApiError(400, 'invalid_' + field, `Invalid ${field}.`);
  return n;
}

export function encodeCursor(o: unknown) { return btoa(JSON.stringify(o)).replace(/=+$/, ''); }
export function decodeCursor<T>(c: string | null): T | null {
  if (!c) return null;
  try { return JSON.parse(atob(c)) as T; } catch { throw new ApiError(400, 'bad_cursor', 'Invalid cursor.'); }
}

// --- tiny KV-or-memory cache ---------------------------------------------------
const mem = new Map<string, { v: unknown; exp: number }>();
export async function cached<T>(env: Env, key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const m = mem.get(key);
  if (m && m.exp > Date.now()) return m.v as T;
  if (env.CACHE) {
    const hit = await env.CACHE.get(key, 'json');
    if (hit !== null) { mem.set(key, { v: hit, exp: Date.now() + Math.min(ttl, 30) * 1000 }); return hit as T; }
  }
  const v = await fn();
  mem.set(key, { v, exp: Date.now() + Math.min(ttl, 30) * 1000 });
  if (env.CACHE) await env.CACHE.put(key, JSON.stringify(v), { expirationTtl: Math.max(60, ttl) });
  return v;
}
export async function bust(env: Env, ...keys: string[]) {
  for (const k of keys) { mem.delete(k); if (env.CACHE) await env.CACHE.delete(k); }
}

export function log(level: 'info' | 'warn' | 'error', msg: string, data: Record<string, unknown> = {}) {
  console[level === 'info' ? 'log' : level](JSON.stringify({ level, msg, ...data, t: new Date().toISOString() }));
}
