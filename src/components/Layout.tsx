import { useEffect, type ReactNode } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Logo } from './Art';
import { TipJar } from './TipJar';
import { useSession } from '../lib/session';

function Nav() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4 sm:px-6">
        <Link to="/" aria-label="Stumble Club home" className="shrink-0"><Logo /></Link>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="mt-16 border-t border-line">
      <TipJar />
      <div className="border-t border-line">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-3 mono-label">
          <span>Stumble Club · est. 2026</span>
          <nav aria-label="Legal" className="flex items-center gap-4">
            <Link to="/about" className="link-u hover:text-paper">About</Link>
            <Link to="/privacy" className="link-u hover:text-paper">Privacy</Link>
            <Link to="/terms" className="link-u hover:text-paper">Terms</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}

function Toast() {
  const { toastMsg } = useSession();
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-[70] flex justify-center px-4">
      <AnimatePresence>
        {toastMsg && (
          <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }}
            className="bg-paper text-ink px-4 py-2.5 font-mono text-xs uppercase tracking-widest shadow-[4px_4px_0_#C8FF45]">{toastMsg}</motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Layout() {
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <div className="grain min-h-dvh flex flex-col overflow-x-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[80] bg-acid text-ink px-3 py-2">Skip to content</a>
      <Nav />
      <main id="main" className="flex-1"><Outlet /></main>
      <Footer />
      <Toast />
    </div>
  );
}

export function Page({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-3xl px-4 sm:px-6 ${className}`}>{children}</div>;
}
export function PageHead({ kicker, title, children }: { kicker: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="border-b border-line pb-8 pt-10 md:pt-14">
      <p className="mono-label mb-4"><span className="text-acid">●</span> {kicker}</p>
      <h1 className="display text-[clamp(2.4rem,8vw,4.5rem)]">{title}</h1>
      {children && <div className="mt-5 max-w-2xl text-mute md:text-lg">{children}</div>}
    </div>
  );
}
