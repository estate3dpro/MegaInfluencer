import type { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { createAutomationProductLink, getAvailableAutomationSlug, renderAutomationProductMessage } from './instagram-automation-product.js';

describe('Instagram automation product links', () => {
  it('renders the dedicated URL at the marker or appends it after the reply', () => {
    const text = renderAutomationProductMessage('See {productLink}', 'rule-slug');
    expect(text).toContain('/r/rule-slug?utm_source=instagram&utm_medium=comment_to_dm');
    expect(renderAutomationProductMessage('See the product', 'rule-slug')).toMatch(/^See the product\nhttps?:/);
    expect(renderAutomationProductMessage('A plain DM')).toBe('A plain DM');
    expect(() => renderAutomationProductMessage('See {productLink}')).toThrow('Choose an eligible product');
    expect(() => renderAutomationProductMessage('a'.repeat(1000), 'rule-slug')).toThrow('Shorten the message');
  });

  it('requires a creator product assignment and creates a separate product link per rule', async () => {
    const product = { id: 'product', handle: 'shop-item', organizationId: 'store', affiliateLinks: [{ commissionType: 'FIXED', commissionAmount: 8, commissionRate: 0, expiresAt: null }] };
    const findFirst = vi.fn().mockResolvedValue(product);
    const create = vi.fn();
    const tx = { shopifyProduct: { findFirst }, affiliateLink: { create } } as unknown as Prisma.TransactionClient;
    await createAutomationProductLink(tx, 'creator', 'product');
    await createAutomationProductLink(tx, 'creator', 'product');
    expect(findFirst.mock.calls[0]?.[0].where).toMatchObject({
      id: 'product',
      productAssignments: { some: { influencerId: 'creator' } },
      organization: { assignments: { some: { influencerId: 'creator', compensationMode: { not: 'PENDING' } } } },
    });
    expect(create.mock.calls[0]?.[0].data).toMatchObject({
      creatorId: 'creator', productId: 'product', destinationPath: '/products/shop-item', commissionType: 'FIXED', commissionAmount: 8,
    });
    expect(create.mock.calls[0]?.[0].data.slug).not.toBe(create.mock.calls[1]?.[0].data.slug);
    findFirst.mockResolvedValueOnce(null);
    await expect(createAutomationProductLink(tx, 'other-creator', 'product')).rejects.toMatchObject({ code: 'AUTOMATION_PRODUCT_UNAVAILABLE' });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('rejects sending the link once the linked product is unavailable', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const db = { affiliateLink: { findFirst } } as unknown as Prisma.TransactionClient;
    await expect(getAvailableAutomationSlug(db, 'link', 'creator')).rejects.toMatchObject({ code: 'AUTOMATION_PRODUCT_UNAVAILABLE' });
    expect(findFirst.mock.calls[0]?.[0].where).toMatchObject({
      id: 'link', creatorId: 'creator', status: 'ACTIVE', product: { productAssignments: { some: { influencerId: 'creator' } } },
    });
  });
});
