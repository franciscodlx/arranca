import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Rutas del negocio: Bearer ADMIN_TOKEN. EventSource no manda encabezados, así que el
 * stream del tablero acepta ?token= (solo por HTTPS a través del túnel).
 */
export function requireAdmin(adminToken: string) {
  const expected = digest(adminToken);
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.get('authorization');
    const fromHeader = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;
    const fromQuery = typeof req.query['token'] === 'string' ? req.query['token'] : undefined;
    const given = fromHeader ?? fromQuery;
    if (given && timingSafeEqual(digest(given), expected)) {
      next();
      return;
    }
    res.status(401).json({ error: { type: 'UNAUTHORIZED', message: 'Token del negocio requerido' } });
  };
}
