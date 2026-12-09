import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const digest = (value: string) => createHash('sha256').update(value).digest();

export const BOARD_COOKIE = 'arranca_board';
/** El SSE del tablero vive 12 h con la misma cookie; después se vuelve a abrir la sesión. */
export const BOARD_COOKIE_MAX_AGE_S = 12 * 60 * 60;

/** Valor de la cookie del stream: derivado del token, nunca el token mismo. Cambia si el token cambia. */
export const boardCookieValue = (adminToken: string): string =>
  createHmac('sha256', adminToken).update('arranca-board-stream-v1').digest('base64url');

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return undefined;
}

const equal = (a: string, b: Buffer) => timingSafeEqual(digest(a), b);

export interface AdminGuardOptions {
  /** Intentos fallidos por IP antes de responder 429 (ventana de 10 minutos). */
  maxFailures?: number;
  now?: () => number;
}

/**
 * Rutas del negocio: `Authorization: Bearer ADMIN_TOKEN`. El SSE del tablero no puede mandar
 * encabezados (EventSource), así que además acepta la cookie de sesión del stream que entrega
 * `POST /api/board/session`. El token nunca viaja en la URL (quedaría en registros e historial).
 * Los intentos fallidos se limitan por IP.
 */
export function requireAdmin(adminToken: string, options: AdminGuardOptions = {}) {
  const expected = digest(adminToken);
  const expectedCookie = digest(boardCookieValue(adminToken));
  const maxFailures = options.maxFailures ?? 30;
  const now = options.now ?? Date.now;
  const failures = new Map<string, { count: number; resetAt: number }>();

  const guard = (allowCookie: boolean) => (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip ?? 'desconocida';
    const t = now();
    const record = failures.get(ip);
    if (record && record.resetAt > t && record.count >= maxFailures) {
      res
        .status(429)
        .set('Retry-After', String(Math.ceil((record.resetAt - t) / 1000)))
        .json({ error: { type: 'TOO_MANY_REQUESTS', message: 'Demasiados intentos. Espera unos minutos.' } });
      return;
    }
    const header = req.get('authorization');
    const bearer = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;
    const cookie = allowCookie ? readCookie(req, BOARD_COOKIE) : undefined;
    const ok =
      (bearer !== undefined && equal(bearer, expected)) ||
      (cookie !== undefined && timingSafeEqual(digest(cookie), expectedCookie));
    if (ok) {
      next();
      return;
    }
    if (bearer !== undefined || cookie !== undefined) {
      const current = record && record.resetAt > t ? record : { count: 0, resetAt: t + 10 * 60_000 };
      current.count += 1;
      failures.set(ip, current);
      if (failures.size > 10_000) for (const [k, v] of failures) if (v.resetAt <= t) failures.delete(k);
    }
    res.status(401).json({ error: { type: 'UNAUTHORIZED', message: 'Token del negocio requerido' } });
  };

  return { admin: guard(false), adminStream: guard(true) };
}
