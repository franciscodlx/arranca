import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import {
  InvalidSignatureError,
  MalformedNotificationError,
  NotFoundError,
  PaymentProviderError,
  TooManyRequestsError,
} from '../../application/errors.js';
import { DomainError } from '../../domain/errors.js';
import type { Logger } from './logger.js';

const DOMAIN_STATUS: Record<DomainError['code'], number> = {
  INVALID_AMOUNT: 422,
  INVALID_PHONE: 422,
  INVALID_QUOTE: 422,
  NOTHING_TO_CHARGE: 409,
  QUOTE_NOT_PAYABLE: 409,
};

export function errorHandler(logger: Logger) {
  return (error: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    if (error instanceof ZodError) {
      res.status(400).json({
        error: { type: 'INVALID_REQUEST', message: error.issues[0]?.message ?? 'Solicitud inválida' },
      });
    } else if (error instanceof DomainError) {
      res.status(DOMAIN_STATUS[error.code]).json({ error: { type: error.code, message: error.message } });
    } else if (error instanceof NotFoundError) {
      res.status(404).json({ error: { type: 'NOT_FOUND', message: error.message } });
    } else if (error instanceof TooManyRequestsError) {
      res.status(429).json({ error: { type: 'TOO_MANY_REQUESTS', message: error.message } });
    } else if (error instanceof InvalidSignatureError) {
      logger.warn({ reason: error.message }, 'webhook rechazado');
      res.status(401).json({ error: { type: 'INVALID_SIGNATURE', message: 'Firma inválida' } });
    } else if (error instanceof MalformedNotificationError) {
      logger.warn({ reason: error.message }, 'webhook malformado');
      res.status(400).json({ error: { type: 'MALFORMED', message: error.message } });
    } else if (error instanceof PaymentProviderError) {
      logger.error({ status: error.status, type: error.providerType }, error.message);
      res.status(502).json({
        error: { type: 'PROVIDER_ERROR', message: 'El banco no pudo procesar el cobro. Intenta de nuevo.' },
      });
    } else if (error instanceof SyntaxError) {
      res.status(400).json({ error: { type: 'INVALID_JSON', message: 'JSON inválido' } });
    } else {
      logger.error({ err: error }, 'error no controlado');
      res.status(500).json({ error: { type: 'INTERNAL', message: 'Algo salió mal' } });
    }
  };
}
