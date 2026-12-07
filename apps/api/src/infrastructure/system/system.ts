import { randomInt, randomUUID } from 'node:crypto';
import type { Clock, CrewRoster, IdGenerator } from '../../application/ports.js';

export const systemClock: Clock = { now: () => new Date() };

export const cryptoIds: IdGenerator = {
  // UUID v4: también es el identificador público del enlace del cliente, así que debe ser inadivinable.
  newId: () => randomUUID(),
  numericRef: () => String(randomInt(1_000_000, 10_000_000)),
};

/** Reparte los trabajos entre cuadrillas por turnos. */
export class RoundRobinRoster implements CrewRoster {
  private cursor = 0;

  constructor(private readonly crews: readonly string[]) {
    if (crews.length === 0) throw new Error('Se necesita al menos una cuadrilla');
  }

  next(): string {
    const index = this.cursor % this.crews.length;
    this.cursor += 1;
    return this.crews[index] ?? 'Cuadrilla';
  }
}
