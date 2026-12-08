import type { LoyaltyPolicy } from '../../domain/loyalty.js';
import { MxPhone } from '../../domain/phone.js';
import type { LoyaltyRepository } from '../ports.js';

export interface LoyaltyView {
  stamps: number;
  progress: number;
  goal: number;
  rewardsAvailable: number;
  rewardPercent: number;
}

export function emptyLoyaltyView(policy: LoyaltyPolicy): LoyaltyView {
  return {
    stamps: 0,
    progress: 0,
    goal: policy.goal,
    rewardsAvailable: 0,
    rewardPercent: policy.rewardPercent,
  };
}

/** Tarjeta de sellos de un cliente: la consulta el negocio al capturar su celular. */
export class GetLoyaltySummary {
  constructor(
    private readonly loyalty: LoyaltyRepository,
    private readonly policy: LoyaltyPolicy,
  ) {}

  /** Acepta el celular en cualquier formato; el MxPhone lo normaliza (o lanza INVALID_PHONE). */
  execute(phone: string): LoyaltyView {
    return this.byKey(MxPhone.parse(phone).digits);
  }

  byKey(customerKey: string): LoyaltyView {
    const card = this.loyalty.find(customerKey);
    if (!card) return emptyLoyaltyView(this.policy);
    return {
      stamps: card.stamps,
      progress: card.progress,
      goal: card.goal,
      rewardsAvailable: card.rewardsAvailable,
      rewardPercent: card.rewardPercent,
    };
  }
}
