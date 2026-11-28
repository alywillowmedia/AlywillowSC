import { describe, expect, test } from 'vitest';
import { cartLinesDiscountsGenerateRun } from '../src/cart_lines_discounts_generate_run';

describe('cart line gift discount safety', () => {
  test('discounts at most one marked gift when duplicate lines reach checkout', () => {
    const result = cartLinesDiscountsGenerateRun({
      cart: {
        lines: [
          {
            id: 'gid://shopify/CartLine/gift-a',
            freeGift: { value: '1' },
            cost: { subtotalAmount: { amount: '12.0' } },
          },
          {
            id: 'gid://shopify/CartLine/gift-b',
            freeGift: { value: '1' },
            cost: { subtotalAmount: { amount: '18.0' } },
          },
        ],
      },
      discount: { discountClasses: ['PRODUCT'] },
    } as never);

    const operation = result.operations[0] as {
      productDiscountsAdd: {
        candidates: Array<{ targets: unknown[] }>;
      };
    };

    expect(operation.productDiscountsAdd.candidates[0].targets).toEqual([
      {
        cartLine: {
          id: 'gid://shopify/CartLine/gift-a',
          quantity: 1,
        },
      },
    ]);
  });
});
