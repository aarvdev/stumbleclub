import { useState } from 'react';
import { hash } from '../lib/api';

/** Generative "survey plate" used when a discovery has no preview image. Deterministic per slug. */
export function Plate({ seed, label, className = '' }: { seed: string; label?: string; className?: string }) {
  const h = hash(seed);
  const rnd = (i: number) => ((Math.imul(h ^ (i * 2654435761), 1597334677) >>> 0) % 10000) / 10000;
  const lines = 14;
  const freq = 1 + rnd(1) * 3;
  const amp = 8 + rnd(2) * 22;
  const tilt = (rnd(3) - .5) * 30;
  const style = h % 3;
  const paths = Array.from({ length: lines }, (_, i) => {
    const y0 = 20 + i * (260 / lines);
    let d = `M -10 ${y0}`;
    for (let x = 0; x <= 420; x += 10) {
      const y = y0 + Math.sin((x / 400) * Math.PI * freq + i * (.3 + rnd(4)) + rnd(5) * 6) * amp * (style === 1 ? Math.sin(i / lines * Math.PI) : 1) + (x / 400) * tilt;
      d += ` L ${x} ${y.toFixed(1)}`;
    }
    return d;
  });
  const mark = { x: 60 + rnd(6) * 280, y: 60 + rnd(7) * 160 };
  return (
    <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" className={`block bg-surface ${className}`} aria-hidden="true">
      <defs><clipPath id={`c${h}`}><rect width="400" height="300" /></clipPath></defs>
      <g clipPath={`url(#c${h})`}>
        {paths.map((d, i) => <path key={i} d={d} fill="none" stroke={i === Math.floor(rnd(8) * lines) ? '#C8FF45' : '#3A423A'} strokeWidth={i === Math.floor(rnd(8) * lines) ? 1.6 : 1} />)}
        <circle cx={mark.x} cy={mark.y} r="5" fill="#C8FF45" />
        <circle cx={mark.x} cy={mark.y} r="16" fill="none" stroke="#C8FF45" strokeOpacity=".5" />
        <line x1={mark.x} y1="0" x2={mark.x} y2="300" stroke="#C8FF45" strokeOpacity=".18" />
        <line x1="0" y1={mark.y} x2="400" y2={mark.y} stroke="#C8FF45" strokeOpacity=".18" />
      </g>
      {label && <text x="16" y="284" fill="#858B83" fontFamily="IBM Plex Mono, monospace" fontSize="11" letterSpacing="1.5">{label.toUpperCase()}</text>}
    </svg>
  );
}

/** External preview image with graceful fallback to the plate. Never sends a referrer. */
export function Preview({ src, seed, label, className = '', eager = false }: { src: string | null; seed: string; label?: string; className?: string; eager?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <Plate seed={seed} label={label} className={className} />;
  return (
    <img src={src} alt="" referrerPolicy="no-referrer" loading={eager ? 'eager' : 'lazy'} decoding="async"
      onError={() => setFailed(true)} className={`block bg-surface object-cover ${className}`} />
  );
}

/** 5x5 mirrored glyph avatar derived from the anonymous alias. */
export function Avatar({ alias, size = 32 }: { alias: string; size?: number }) {
  const h = hash(alias);
  const cells: [number, number][] = [];
  for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if ((h >> (y * 3 + x)) & 1) { cells.push([x, y]); if (x < 2) cells.push([4 - x, y]); }
  const tone = ['#C8FF45', '#F1F2EC', '#C8FF45'][h % 3];
  return (
    <svg width={size} height={size} viewBox="-1 -1 7 7" className="shrink-0 bg-surface border border-line" role="img" aria-label={`Avatar for ${alias}`}>
      {cells.map(([x, y], i) => <rect key={i} x={x} y={y} width="1" height="1" fill={tone} />)}
    </svg>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
        <rect x=".5" y=".5" width="21" height="21" fill="none" stroke="#C8FF45" />
        <path d="M5 15 L9 7 L13 13 L17 5" fill="none" stroke="#C8FF45" strokeWidth="1.6" />
        <circle cx="17" cy="5" r="1.8" fill="#F1F2EC" />
      </svg>
      <span className="font-display font-bold tracking-tight text-[15px] leading-none">
        STUMBLE{!compact && <span className="text-acid"> </span>}{compact ? <span className="text-acid">.</span> : 'CLUB'}
      </span>
    </span>
  );
}
