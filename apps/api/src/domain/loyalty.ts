import { DomainError } from './errors.js';

/** Reglas del programa: cada `goal` trabajos pagados, un descuento de `rewardPercent` en el siguiente. */
export interface LoyaltyPolicy {
  readonly goal: number;
  readonly rewardPercent: number;
}

export interface LoyaltySnapshot {
  customerKey: string;
  stampedQuoteIds: string[];
  redeemedQuoteIds: string[];
}

/**
 * Tarjeta de sellos de un cliente, identificado por su celular. Un sello por cotización pagada
 * completa (idempotente por quoteId: el mismo trabajo nunca sella dos veces) y una recompensa
 * cada `goal` sellos. Las recompensas se canjean en una cotización nueva.
 */
export class LoyaltyCard {
  private constructor(
    readonly customerKey: string,
    private readonly stamped: string[],
    private readonly redeemed: string[],
    private readonly policy: LoyaltyPolicy,
  ) {}

  static empty(customerKey: string, policy: LoyaltyPolicy): LoyaltyCard {
    return new LoyaltyCard(customerKey, [], [], policy);
  }

  static fromSnapshot(s: LoyaltySnapshot, policy: LoyaltyPolicy): LoyaltyCard {
    return new LoyaltyCard(s.customerKey, [...s.stampedQuoteIds], [...s.redeemedQuoteIds], policy);
  }

  get goal(): number {
    return this.policy.goal;
  }

  get rewardPercent(): number {
    return this.policy.rewardPercent;
  }

  get stamps(): number {
    return this.stamped.length;
  }

  /** Sellos acumulados hacia la siguiente recompensa. */
  get progress(): number {
    return this.stamps % this.policy.goal;
  }

  get rewardsAvailable(): number {
    return Math.floor(this.stamps / this.policy.goal) - this.redeemed.length;
  }

  /** true si selló; false si esa cotización ya tenía su sello. */
  stamp(quoteId: string): boolean {
    if (this.stamped.includes(quoteId)) return false;
    this.stamped.push(quoteId);
    return true;
  }

  /** ¿Este sello completó una recompensa? */
  get justUnlocked(): boolean {
    return this.stamps > 0 && this.progress === 0;
  }

  redeem(quoteId: string): number {
    if (this.redeemed.includes(quoteId)) return this.policy.rewardPercent;
    if (this.rewardsAvailable < 1) {
      throw new DomainError('NO_REWARD_AVAILABLE', 'Este cliente aún no tiene una recompensa disponible');
    }
    this.redeemed.push(quoteId);
    return this.policy.rewardPercent;
  }

  toSnapshot(): LoyaltySnapshot {
    return {
      customerKey: this.customerKey,
      stampedQuoteIds: [...this.stamped],
      redeemedQuoteIds: [...this.redeemed],
    };
  }
}
