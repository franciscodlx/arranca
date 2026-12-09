import { useEffect, useState } from 'react';

/** Enrutador mínimo con la History API: cuatro pantallas no justifican una dependencia. */
export function usePath(): string {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPop = () => {
      setPath(window.location.pathname);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
    };
  }, []);
  return path;
}

export function navigate(to: string): void {
  window.history.pushState(null, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
  // Las SPA deben mover el foco al nuevo encabezado principal.
  requestAnimationFrame(() => document.querySelector<HTMLElement>('h1')?.focus());
}

export type Route =
  | { name: 'business' }
  | { name: 'board' }
  | { name: 'presenter' }
  | { name: 'account' }
  | { name: 'crew' }
  | { name: 'order' }
  | { name: 'customer'; id: string }
  | { name: 'notFound' };

export function matchRoute(path: string): Route {
  if (path === '/' || path === '') return { name: 'business' };
  if (path === '/tablero') return { name: 'board' };
  if (path === '/presentador') return { name: 'presenter' };
  if (path === '/cuenta') return { name: 'account' };
  if (path === '/cuadrilla') return { name: 'crew' };
  if (path === '/pedir') return { name: 'order' };
  const m = /^\/c\/([A-Za-z0-9-]{8,64})\/?$/.exec(path);
  if (m?.[1]) return { name: 'customer', id: m[1] };
  return { name: 'notFound' };
}
