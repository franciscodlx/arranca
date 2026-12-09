import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { useEventSource } from './use-event-source';

/**
 * SSE del tablero del negocio. Primero abre la sesión del stream (cookie HttpOnly que pone el
 * servidor) y después se conecta: así el token nunca viaja en la URL. Si el token es rechazado,
 * llama a `onDenied` y no se conecta.
 */
export function useBoardStream(
  handlers: Record<string, (data: unknown) => void>,
  options: { enabled?: boolean; onState?: (connected: boolean) => void; onDenied?: () => void } = {},
): void {
  const { enabled = true, onState, onDenied } = options;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    api
      .openBoardSession()
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch((err: unknown) => {
        if (!cancelled && err instanceof ApiError && err.status === 401) onDenied?.();
      });
    return () => {
      cancelled = true;
    };
    // onDenied cambia en cada render del llamador; la sesión se abre una vez por montaje.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEventSource(enabled && ready ? api.boardStreamUrl : null, handlers, onState);
}
