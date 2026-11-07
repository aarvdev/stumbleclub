export type ReactionType = 'interesting' | 'weird' | 'beautiful' | 'useful' | 'mind_blowing';
export const REACTIONS: { key: ReactionType; label: string }[] = [
  { key: 'interesting', label: 'Interesting' },
  { key: 'weird', label: 'Weird' },
  { key: 'beautiful', label: 'Beautiful' },
  { key: 'useful', label: 'Useful' },
  { key: 'mind_blowing', label: 'Mind-blowing' },
];
export const MODES = [
  { slug: 'random', label: 'Completely Random' },
  { slug: 'weird-internet', label: 'Weird Internet' },
  { slug: 'hidden-gems', label: 'Hidden Gems' },
  { slug: 'creative-experiments', label: 'Creative Experiments' },
  { slug: 'useful-tools', label: 'Useful Tools' },
  { slug: 'forgotten-internet', label: 'Forgotten Internet' },
  { slug: 'art-design', label: 'Art & Design' },
  { slug: 'games', label: 'Games' },
  { slug: 'interesting-stories', label: 'Interesting Stories' },
  { slug: 'rabbit-holes', label: 'Rabbit Holes' },
] as const;

export interface Discovery {
  id: number; slug: string; title: string; description: string; url: string; domain: string;
  imageUrl: string | null; faviconUrl: string | null;
  category: { slug: string; name: string }; tags: { name: string; slug: string }[];
  submittedBy: string; source: string; featured: boolean; status: string; createdAt: number;
  reactions: Record<ReactionType, number>; saveCount: number;
  viewer: { reactions: ReactionType[]; saved: boolean } | null;
  trendScore?: number; note?: string; questFeatured?: boolean;
}
export interface Me {
  user: { alias: string; createdAt: number; hasRecovery: boolean; status: string; visitDays: number };
  created: boolean;
  stats: { stumbles: number; saved: number; submitted: number; published: number; trails: number };
}

export class ApiErr extends Error {
  status: number; code: string; data?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, data?: Record<string, unknown>) { super(message); this.status = status; this.code = code; this.data = data; }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; raw?: BodyInit; headers?: Record<string, string> } = {}): Promise<T> {
  const method = opts.method || (opts.body !== undefined || opts.raw ? 'POST' : 'GET');
  const headers: Record<string, string> = { accept: 'application/json', ...opts.headers };
  if (method !== 'GET') headers['x-stumble'] = '1';
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(path, { method, headers, credentials: 'same-origin', body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
  } catch {
    throw new ApiErr(0, 'network', 'You seem to be offline.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error || {};
    throw new ApiErr(res.status, e.code || 'error', e.message || `Request failed (${res.status}).`, e);
  }
  return data as T;
}

export const catNo = (id: number) => `SC-${String(id).padStart(4, '0')}`;
export const fmtDate = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export function ago(t: number) {
  const s = Math.max(1, Math.floor(Date.now() / 1000 - t));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(t);
}
export function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export const SITE = typeof window !== 'undefined' ? window.location.origin : 'https://stumbleclub.pages.dev';
