import { describe, expect, it } from 'vitest';
import { DomainError } from '../../../src/domain/errors.js';
import { LoyaltyCard } from '../../../src/domain/loyalty.js';

const policy = { goal: 3, rewardPercent: 10 };

describe('LoyaltyCard', () => {
  it('sella una vez por cotización (idempotente)', () => {
    const card = LoyaltyCard.empty('5512345678', policy);
    expect(card.stamp('q1')).toBe(true);
    expect(card.stamp('q1')).toBe(false);
    expect(card.stamps).toBe(1);
    expect(card.progress).toBe(1);
  });

  it('cada `goal` sellos desbloquea una recompensa', () => {
    const card = LoyaltyCard.empty('5512345678', policy);
    card.stamp('q1');
    card.stamp('q2');
    expect(card.justUnlocked).toBe(false);
    card.stamp('q3');
    expect(card.justUnlocked).toBe(true);
    expect(card.progress).toBe(0);
    expect(card.rewardsAvailable).toBe(1);
  });

  it('canjea la recompensa una sola vez y rechaza si no hay', () => {
    const card = LoyaltyCard.empty('5512345678', policy);
    ['a', 'b', 'c'].forEach((q) => card.stamp(q));
    expect(card.redeem('nueva')).toBe(10);
    expect(card.redeem('nueva')).toBe(10); // reintento de la misma cotización: no gasta otra
    expect(card.rewardsAvailable).toBe(0);
    expect(() => card.redeem('otra')).toThrow(DomainError);
  });

  it('sobrevive el viaje a snapshot', () => {
    const card = LoyaltyCard.empty('5512345678', policy);
    ['a', 'b', 'c', 'd'].forEach((q) => card.stamp(q));
    card.redeem('x');
    const back = LoyaltyCard.fromSnapshot(card.toSnapshot(), policy);
    expect(back.stamps).toBe(4);
    expect(back.rewardsAvailable).toBe(0);
    expect(back.progress).toBe(1);
  });
});
