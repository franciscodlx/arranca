import { useEffect, useState } from 'react';

/**
 * Mantiene la pantalla encendida mientras la página está visible (Screen Wake Lock API).
 * Mejora progresiva: sin soporte (o sin permiso) devuelve false y no pasa nada más.
 * El navegador suelta el candado al ocultar la pestaña; se vuelve a pedir al regresar.
 */
export function useWakeLock(enabled: boolean): boolean {
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!enabled || !('wakeLock' in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let disposed = false;

    const acquire = async () => {
      if (document.visibilityState !== 'visible' || sentinel) return;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (disposed) {
          await lock.release();
          return;
        }
        sentinel = lock;
        setActive(true);
        lock.addEventListener('release', () => {
          sentinel = null;
          setActive(false);
        });
      } catch {
        setActive(false); // Batería baja, política del sitio, etc.
      }
    };

    const onVisibility = () => {
      void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release();
    };
  }, [enabled]);

  return active;
}
