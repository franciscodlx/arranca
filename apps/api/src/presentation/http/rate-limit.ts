import type { RequestHandler } from 'express';

/**
 * Límite simple por IP en memoria (ventana fija). Suficiente para el formulario público de pedidos
 * de una sola instancia; detrás de Cloudflare, `trust proxy` hace que req.ip sea la IP real.
 */
export function rateLimit(options: { max: number; windowMs: number; now?: () => number }): RequestHandler {
  const now = options.now ?? Date.now;
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req, res, next) => {
    const t = now();
    // Limpieza perezosa para que el mapa no crezca sin fin.
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
    const key = req.ip ?? 'desconocida';
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= t) {
      hits.set(key, { count: 1, resetAt: t + options.windowMs });
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > options.max) {
      res
        .status(429)
        .set('Retry-After', String(Math.ceil((entry.resetAt - t) / 1000)))
        .json({
          error: {
            type: 'TOO_MANY_REQUESTS',
            message: 'Demasiados pedidos seguidos. Intenta en unos minutos.',
          },
        });
      return;
    }
    next();
  };
}
