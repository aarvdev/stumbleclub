import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Loading } from './components/UI';
import { SessionProvider } from './lib/session';
import Home from './pages/Home';

const Admin = lazy(() => import('./pages/Admin'));
const named = <T extends Record<string, unknown>>(f: () => Promise<T>, k: keyof T) => lazy(() => f().then(m => ({ default: m[k] as React.ComponentType })));
const statics = () => import('./pages/Static');
const About = named(statics, 'About'), Privacy = named(statics, 'Privacy'), Terms = named(statics, 'Terms');

export default function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route path="about" element={<About />} />
              <Route path="privacy" element={<Privacy />} />
              <Route path="terms" element={<Terms />} />
              <Route path="admin" element={<Admin />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </SessionProvider>
  );
}
