import { type ReactNode, useEffect } from 'react';
import { navigate } from '../lib/router';
import { useServerInfo } from '../lib/server-info';

export function Layout({
  title,
  children,
  nav = true,
}: {
  title: string;
  children: ReactNode;
  nav?: boolean;
}) {
  const info = useServerInfo();
  useEffect(() => {
    document.title = `${title} · Arranca`;
  }, [title]);
  const go = (to: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    navigate(to);
  };
  return (
    <>
      <a className="skip-link visually-hidden" href="#contenido">
        Saltar al contenido
      </a>
      <header className="topbar">
        <span className="brand">
          <svg aria-hidden="true" viewBox="0 0 32 32" width="28" height="28">
            <rect width="32" height="32" rx="8" fill="currentColor" />
            <path d="M9 22 16 8l7 14h-4l-3-6.5L13 22z" fill="var(--color-accent)" />
          </svg>
          Arranca
        </span>
        {nav && (
          <nav aria-label="Principal">
            <ul>
              <li>
                <a href="/" onClick={go('/')} aria-current={location.pathname === '/' ? 'page' : undefined}>
                  Cotizar
                </a>
              </li>
              <li>
                <a
                  href="/tablero"
                  onClick={go('/tablero')}
                  aria-current={location.pathname === '/tablero' ? 'page' : undefined}
                >
                  Tablero
                </a>
              </li>
            </ul>
          </nav>
        )}
      </header>
      <main id="contenido">
        {info?.mode === 'simulator' && (
          <p className="sim-banner" role="note">
            Modo demostración: los pagos se simulan, no se mueve dinero real.
          </p>
        )}
        {children}
      </main>
    </>
  );
}
