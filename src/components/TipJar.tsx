import { useState } from 'react';
import { Check, Copy, Coffee } from 'lucide-react';

const WALLETS = [
  { chain: 'Solana', note: 'SOL, USDC or any SPL token', address: 'CfWMoDnBQn3MrjFiiKMxqp33wMhYW4HrwzG2S1Ubv6SF' },
  { chain: 'EVM', note: 'Ethereum, Base, Arbitrum, BNB and other EVM chains', address: '0xC59411Fe4E3F1ae2611C5E7dB09D2Fdd20f5407f' },
];

function Row({ w }: { w: typeof WALLETS[number] }) {
  const [ok, setOk] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(w.address); setOk(true); setTimeout(() => setOk(false), 1800); }
    catch { window.prompt(`${w.chain} address`, w.address); }
  };
  return (
    <div className="border border-line">
      <div className="flex items-center justify-between gap-3 border-b border-line px-3 py-2">
        <span className="font-mono text-[11px] uppercase tracking-widest text-acid">{w.chain}</span>
        <span className="mono-label normal-case tracking-normal text-[11px] text-right">{w.note}</span>
      </div>
      <div className="flex items-stretch">
        <code className="flex-1 select-all break-all px-3 py-3 font-mono text-[13px] leading-snug">{w.address}</code>
        <button onClick={copy} className="shrink-0 border-l border-line px-4 text-mute hover:bg-acid hover:text-ink transition-colors" aria-label={`Copy ${w.chain} address`}>
          {ok ? <Check size={16} /> : <Copy size={16} />}
        </button>
      </div>
    </div>
  );
}

/** Voluntary tips. No accounts, no perks, nothing unlocked: just a coffee for the maker. */
export function TipJar() {
  return (
    <section id="coffee" aria-labelledby="coffee-h">
      <div className="mx-auto grid max-w-3xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1fr_1.3fr] md:items-center">
        <div>
          <p className="mono-label flex items-center gap-2"><Coffee size={14} className="text-acid" /> Tip jar</p>
          <h2 id="coffee-h" className="display mt-3 text-4xl md:text-5xl">Buy the club<br />a coffee.</h2>
          <p className="mt-4 max-w-md text-sm text-mute">Stumble Club has no ads, no accounts and no trackers. If it sent you somewhere good, a small tip keeps the servers on. Completely optional, and it unlocks nothing.</p>
        </div>
        <div className="space-y-3">
          {WALLETS.map(w => <Row key={w.chain} w={w} />)}
          <p className="text-xs text-mute">Double-check the network before sending. Crypto transfers can't be reversed.</p>
        </div>
      </div>
    </section>
  );
}
