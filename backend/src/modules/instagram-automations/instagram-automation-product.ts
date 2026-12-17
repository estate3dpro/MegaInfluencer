import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { config } from '../../config/env.js';
import { AppError } from '../../shared/errors/app-error.js';
import { getFrontendBaseUrl } from '../../shared/helpers/frontend-url.js';

const marker = '{productLink}';

export function withAutomationProductMarker(message: string) {
  return message.includes(marker) ? message : `${message.trim()}\n${marker}`;
}

function eligibleProduct(influencerId: string): Prisma.ShopifyProductWhereInput {
  return {
    handle: { not: null },
    productAssignments: { some: { influencerId } },
    organization: {
      status: 'ACTIVE',
      assignments: { some: { influencerId, compensationMode: { not: 'PENDING' } } },
      OR: [{ storefrontDomain: { not: null } }, { shopDomain: { not: null } }],
    },
  };
}

export function trackedAutomationUrl(slug: string) {
  const url = new URL(`/r/${encodeURIComponent(slug)}`, config.publicBaseUrl ?? getFrontendBaseUrl());
  if (config.nodeEnv === 'production' && url.protocol !== 'https:') {
    throw new AppError('AUTOMATION_TRACKING_NOT_CONFIGURED', 'A public HTTPS origin is required for automation product links.', 503);
  }
  url.searchParams.set('utm_source', 'instagram');
  url.searchParams.set('utm_medium', 'comment_to_dm');
  return url.toString();
}

export function renderAutomationProductMessage(message: string, slug?: string) {
  if (!slug) {
    if (message.includes(marker)) throw new AppError('AUTOMATION_PRODUCT_REQUIRED', 'Choose an eligible product for the product link.', 422);
    return message;
  }
  const url = trackedAutomationUrl(slug);
  const text = withAutomationProductMarker(message).replaceAll(marker, url);
  if (text.length > 1000) {
    throw new AppError('AUTOMATION_MESSAGE_TOO_LONG', 'Shorten the message so it fits with the tracked link.', 422);
  }
  return text;
}

export async function createAutomationProductLink(tx: Prisma.TransactionClient, influencerId: string, productId: string) {
  const product = await tx.shopifyProduct.findFirst({
    where: { id: productId, ...eligibleProduct(influencerId) },
    select: {
      id: true, handle: true, organizationId: true,
      affiliateLinks: {
        where: {
          creatorId: influencerId, targetType: 'PRODUCT', status: 'ACTIVE', instagramAutomation: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        orderBy: { createdAt: 'desc' }, take: 1,
        select: { commissionRate: true, commissionType: true, commissionAmount: true, expiresAt: true },
      },
    },
  });
  if (!product?.handle?.trim()) throw new AppError('AUTOMATION_PRODUCT_UNAVAILABLE', 'Choose a storefront product assigned to you.', 422);
  return tx.affiliateLink.create({
    data: {
      ...product.affiliateLinks[0],
      creatorId: influencerId, organizationId: product.organizationId, productId,
      targetType: 'PRODUCT', destinationPath: `/products/${encodeURIComponent(product.handle)}`,
      slug: randomBytes(12).toString('base64url'),
    },
    select: { id: true, slug: true },
  });
}

export async function getAvailableAutomationSlug(db: Prisma.TransactionClient, linkId: string, influencerId: string) {
  const link = await db.affiliateLink.findFirst({
    where: {
      id: linkId, creatorId: influencerId, status: 'ACTIVE',
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      product: eligibleProduct(influencerId),
    }, select: { slug: true },
  });
  if (!link) throw new AppError('AUTOMATION_PRODUCT_UNAVAILABLE', 'The tracked product is no longer available for this automation.', 409);
  return link.slug;
}
