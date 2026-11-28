import { describe, expect, test } from 'vitest';
import {
  cartDeliveryOptionsDiscountsGenerateRun,
  pickActiveSchedule,
} from '../src/cart_delivery_options_discounts_generate_run';

function run(config: unknown, today: string, subtotal = '100.0', reward = 'shipping:tier-2') {
  return cartDeliveryOptionsDiscountsGenerateRun({
    cart: {
      selectedReward: { value: reward },
      cost: { subtotalAmount: { amount: subtotal } },
      lines: [{ freeGift: null }],
      deliveryGroups: [{ id: 'gid://shopify/CartDeliveryGroup/1' }],
    },
    shop: { localTime: { date: today } },
    discount: { discountClasses: ['SHIPPING'], metafield: { jsonValue: config } },
  } as never);
}

const baseTiers = [{ id: 'tier-2', requiredSubtotalCents: 15000, rewardLabel: 'Free shipping' }];
const promo = {
  enabled: true,
  startDate: '2026-11-27',
  endDate: '2026-11-30',
  tiers: [{ id: 'tier-2', requiredSubtotalCents: 5000, rewardLabel: 'BFCM free shipping' }],
};

describe('scheduled free shipping tiers', () => {
  test('uses base tiers outside any schedule', () => {
    expect(run({ tiers: baseTiers, schedules: [promo] }, '2026-11-26').operations).toEqual([]);
  });

  test('uses schedule tiers on inclusive start and end dates', () => {
    for (const day of ['2026-11-27', '2026-11-30']) {
      const ops = run({ tiers: baseTiers, schedules: [promo] }, day).operations as any[];
      expect(ops[0].deliveryDiscountsAdd.candidates[0].message).toBe('BFCM free shipping');
    }
  });

  test('a live schedule with no shipping tier disables base shipping', () => {
    const giftOnly = { ...promo, tiers: [] };
    expect(run({ tiers: [{ ...baseTiers[0], requiredSubtotalCents: 1000 }], schedules: [giftOnly] }, '2026-11-28').operations).toEqual([]);
  });

  test('ignores disabled schedules and missing date', () => {
    expect(run({ tiers: baseTiers, schedules: [{ ...promo, enabled: false }] }, '2026-11-28').operations).toEqual([]);
    expect(run({ tiers: baseTiers, schedules: [promo] }, '').operations).toEqual([]);
  });
});

describe('pickActiveSchedule', () => {
  const season = { enabled: true, startDate: '2026-11-01', endDate: '2026-12-31', name: 'season' };
  const flash = { enabled: true, startDate: '2026-11-27', endDate: '2026-11-30', name: 'flash' };

  test('latest start wins when schedules overlap', () => {
    expect((pickActiveSchedule([flash, season], '2026-11-28') as any).name).toBe('flash');
    expect((pickActiveSchedule([flash, season], '2026-12-05') as any).name).toBe('season');
  });

  test('rejects reversed ranges', () => {
    expect(pickActiveSchedule([{ enabled: true, startDate: '2026-12-01', endDate: '2026-11-01' }], '2026-11-15')).toBeNull();
  });
});
