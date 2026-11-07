import { hash } from './api';

/** Draws a 1200x630 share card on a canvas, entirely from our own data (no external images, so no tainting). */
export async function renderShareCard(o: { kicker: string; title: string; sub?: string; footer?: string; seed: string; quote?: boolean }): Promise<Blob> {
  await document.fonts.ready;
  await Promise.all(['700 80px "Space Grotesk"', '400 20px "IBM Plex Mono"', '400 28px Inter'].map(f => document.fonts.load(f).catch(() => null)));
  const W = 1200, H = 630;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0B0D0C'; g.fillRect(0, 0, W, H);
  // survey grid
  g.strokeStyle = '#1b201c'; g.lineWidth = 1;
  for (let x = 0; x < W; x += 60) { g.beginPath(); g.moveTo(x + .5, 0); g.lineTo(x + .5, H); g.stroke(); }
  for (let y = 0; y < H; y += 60) { g.beginPath(); g.moveTo(0, y + .5); g.lineTo(W, y + .5); g.stroke(); }
  // contour lines (same generator idea as the on-site plates)
  const h = hash(o.seed);
  const r = (i: number) => ((Math.imul(h ^ (i * 2654435761), 1597334677) >>> 0) % 10000) / 10000;
  const hi = Math.floor(r(8) * 12);
  for (let i = 0; i < 12; i++) {
    g.beginPath();
    const y0 = 330 + i * 26;
    for (let x = 600; x <= W + 10; x += 8) {
      const y = y0 + Math.sin(((x - 600) / 600) * Math.PI * (1 + r(1) * 3) + i * (.3 + r(4)) + r(5) * 6) * (10 + r(2) * 24);
      x === 600 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.strokeStyle = i === hi ? '#C8FF45' : '#2c332d'; g.lineWidth = i === hi ? 2.5 : 1.5; g.stroke();
  }
  // grain
  const img = g.getImageData(0, 0, W, H); const d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - .5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  // frame
  g.strokeStyle = '#272D27'; g.lineWidth = 2; g.strokeRect(40, 40, W - 80, H - 80);
  g.fillStyle = '#C8FF45'; g.fillRect(40, 40, 14, 14); g.fillRect(W - 54, H - 54, 14, 14);
  // kicker
  g.fillStyle = '#858B83'; g.font = '400 20px "IBM Plex Mono", monospace';
  g.fillText(o.kicker.toUpperCase(), 80, 104);
  // title
  g.fillStyle = '#F1F2EC';
  const maxW = 900;
  let size = o.quote ? 54 : 86;
  const wrap = (s: number) => {
    g.font = `${o.quote ? 500 : 700} ${s}px "${o.quote ? 'Inter' : 'Space Grotesk'}", sans-serif`;
    const words = (o.quote ? `“${o.title}”` : o.title).split(/\s+/); const lines: string[] = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    return lines;
  };
  let lines = wrap(size);
  while ((lines.length > (o.quote ? 5 : 3)) && size > 34) { size -= 6; lines = wrap(size); }
  if (lines.length > (o.quote ? 5 : 3)) { lines = lines.slice(0, o.quote ? 5 : 3); lines[lines.length - 1] += '…'; }
  const lh = size * (o.quote ? 1.2 : 0.98);
  lines.forEach((l, i) => g.fillText(o.quote ? l : l.toUpperCase(), 80, 170 + size * .8 + i * lh));
  if (o.sub) { g.fillStyle = '#C8FF45'; g.font = '500 24px "IBM Plex Mono", monospace'; g.fillText(o.sub, 80, 170 + size * .8 + lines.length * lh + 26); }
  // footer
  g.fillStyle = '#C8FF45'; g.fillRect(80, H - 118, 36, 4);
  g.fillStyle = '#F1F2EC'; g.font = '700 30px "Space Grotesk", sans-serif'; g.fillText('STUMBLE CLUB', 80, H - 80);
  g.fillStyle = '#858B83'; g.font = '400 18px "IBM Plex Mono", monospace';
  g.fillText((o.footer || 'THE INTERNET IS BIGGER THAN YOUR ALGORITHM.').toUpperCase(), 330, H - 82);
  return new Promise(res => c.toBlob(b => res(b!), 'image/png'));
}
