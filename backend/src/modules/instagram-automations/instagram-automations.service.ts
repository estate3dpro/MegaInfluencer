import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';

import { AppError } from '../../shared/errors/app-error.js';
import { listInstagramMedia } from '../instagram/instagram.service.js';
import { Prisma } from '@prisma/client';
import { createAutomationProductLink, renderAutomationProductMessage, trackedAutomationUrl, withAutomationProductMarker } from './instagram-automation-product.js';
import {
  createInstagramAutomationSchema,
  updateInstagramAutomationSchema,
} from './instagram-automations.schema.js';

type CreateAutomationInput = z.infer<typeof createInstagramAutomationSchema>;

const automationSelect = {
  id: true,
  name: true,
  instagramPostId: true,
  postUrl: true,
  postLabel: true,
  keywords: true,
  dmMessage: true,
  fallbackMessage: true,
  fallbackEnabled: true,
  wholeWordMatch: true,
  replyToAnyComment: true,
  replyOnDuplicateCommentWebhook: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  affiliateLink: { select: { id: true, slug: true, product: { select: { id: true, title: true } }, _count: { select: { clicks: true } } } },
} as const;

const automationWithDeliveriesSelect = {
  ...automationSelect,
  deliveries: { select: { status: true } },
} as const;

function withDeliveryStats(automation: any) {
  const deliveries = automation.deliveries ?? [];
  const { deliveries: _deliveries, ...rule } = automation;
  return {
    ...rule,
    deliveryCount: deliveries.length,
    sentCount: deliveries.filter((delivery: any) => delivery.status === 'SENT').length,
  };
}

function labelForPost(post: { caption?: string; media_type: string }) {
  const caption = post.caption?.trim().replace(/\s+/g, ' ');
  return caption ? caption.slice(0, 120) : `${post.media_type.toLowerCase()} post`;
}

export async function listInstagramAutomations(app: FastifyInstance, influencerId: string) {
  const automations = await app.prisma.instagramAutomation.findMany({
    where: { influencerId },
    select: automationWithDeliveriesSelect,
    orderBy: { createdAt: 'desc' },
  });
  return automations.map(withDeliveryStats);
}

export async function getInstagramAutomation(app: FastifyInstance, influencerId: string, automationId: string) {
  const automation = await app.prisma.instagramAutomation.findFirst({
    where: { id: automationId, influencerId },
    select: automationWithDeliveriesSelect,
  });
  if (!automation) throw new AppError('AUTOMATION_NOT_FOUND', 'Automation rule was not found.', 404);
  const rule = withDeliveryStats(automation);
  const link = automation.affiliateLink;
  if (!link) return { ...rule, productPerformance: null };
  const [orders, commissions] = await Promise.all([
    app.prisma.shopifyOrder.count({ where: { affiliateLinkId: link.id } }),
    app.prisma.affiliateCommission.findMany({
      where: { linkId: link.id, creatorId: influencerId, status: { not: 'REVERSED' } },
      select: { amount: true, shopifyOrder: { select: { currency: true } } },
    }),
  ]);
  const totals = new Map<string | null, Prisma.Decimal>();
  for (const { amount, shopifyOrder } of commissions) {
    const currency = shopifyOrder.currency;
    totals.set(currency, (totals.get(currency) ?? new Prisma.Decimal(0)).plus(amount));
  }
  return {
    ...rule,
    productPerformance: {
      url: trackedAutomationUrl(link.slug), clicks: link._count.clicks, orders,
      commissions: Array.from(totals, ([currency, total]) => ({ currency, amount: total.toFixed(2) })),
    },
  };
}

export async function createInstagramAutomation(app: FastifyInstance, influencerId: string, input: CreateAutomationInput) {
  // The media lookup both verifies an active connection and prevents rules from
  // targeting a post that belongs to another Instagram account.
  const posts = await listInstagramMedia(app, influencerId, 50);
  const post = posts.find((item) => item.id === input.postId);
  if (!post) throw new AppError('INSTAGRAM_POST_NOT_FOUND', 'Choose a post from your connected Instagram account.', 422);

  const data = {
      influencerId,
      name: input.name,
      instagramPostId: post.id,
      postUrl: post.permalink,
      postLabel: labelForPost(post),
      keywords: input.keywords,
      dmMessage: input.dmMessage,
      fallbackMessage: input.fallbackMessage ?? null,
      fallbackEnabled: input.fallbackEnabled ?? true,
      wholeWordMatch: input.wholeWordMatch,
      replyToAnyComment: input.replyToAnyComment,
      replyOnDuplicateCommentWebhook: input.replyOnDuplicateCommentWebhook,
  };
  if (!input.productId) {
    renderAutomationProductMessage(input.dmMessage);
    return app.prisma.instagramAutomation.create({ data, select: automationSelect });
  }
  const productId = input.productId;
  return app.prisma.$transaction(async (tx) => {
    const link = await createAutomationProductLink(tx, influencerId, productId);
    const dmMessage = withAutomationProductMarker(input.dmMessage);
    renderAutomationProductMessage(dmMessage, link.slug);
    return tx.instagramAutomation.create({
      data: { ...data, dmMessage, affiliateLinkId: link.id }, select: automationSelect,
    });
  });
}

export async function updateInstagramAutomation(
  app: FastifyInstance,
  influencerId: string,
  automationId: string,
  input: z.infer<typeof updateInstagramAutomationSchema>,
) {
  const existing = await app.prisma.instagramAutomation.findFirst({
    where: { id: automationId, influencerId },
    include: { affiliateLink: { select: { slug: true } } },
  });
  if (!existing) throw new AppError('AUTOMATION_NOT_FOUND', 'Automation rule was not found.', 404);
  const dmMessage = input.dmMessage !== undefined && existing.affiliateLink
    ? withAutomationProductMarker(input.dmMessage)
    : input.dmMessage;
  if (dmMessage !== undefined) renderAutomationProductMessage(dmMessage, existing.affiliateLink?.slug);

  const updated = await app.prisma.instagramAutomation.update({
    where: { id: automationId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.keywords !== undefined ? { keywords: input.keywords } : {}),
      ...(dmMessage !== undefined ? { dmMessage } : {}),
      ...(input.fallbackMessage !== undefined ? { fallbackMessage: input.fallbackMessage } : {}),
      ...(input.fallbackEnabled !== undefined ? { fallbackEnabled: input.fallbackEnabled } : {}),
      ...(input.wholeWordMatch !== undefined ? { wholeWordMatch: input.wholeWordMatch } : {}),
      ...(input.replyToAnyComment !== undefined ? { replyToAnyComment: input.replyToAnyComment } : {}),
      ...(input.replyOnDuplicateCommentWebhook !== undefined ? { replyOnDuplicateCommentWebhook: input.replyOnDuplicateCommentWebhook } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    },
    select: automationWithDeliveriesSelect,
  });
  return withDeliveryStats(updated);
}

export async function deleteInstagramAutomation(
  app: FastifyInstance,
  influencerId: string,
  automationId: string,
) {
  const existing = await app.prisma.instagramAutomation.findFirst({
    where: { id: automationId, influencerId },
  });
  if (!existing) throw new AppError('AUTOMATION_NOT_FOUND', 'Automation rule was not found.', 404);

  await app.prisma.instagramAutomation.delete({
    where: { id: automationId },
  });
  return { success: true, deletedId: automationId };
}

export async function updateInstagramAutomationStatus(
  app: FastifyInstance,
  influencerId: string,
  automationId: string,
  status: 'ACTIVE' | 'PAUSED',
) {
  return updateInstagramAutomation(app, influencerId, automationId, { status });
}

export async function getInstagramWebhookLogs(app: FastifyInstance, influencerId: string) {
  const [deliveries, webhookDeliveries] = await Promise.all([
    app.prisma.instagramAutomationDelivery.findMany({
      where: {
        automation: { influencerId },
      },
      include: {
        automation: {
          select: {
            id: true,
            name: true,
            keywords: true,
            postLabel: true,
            instagramPostId: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    app.prisma.instagramWebhookDelivery.findMany({
      orderBy: { receivedAt: 'desc' },
      take: 50,
    }),
  ]);

  return {
    deliveries,
    webhookDeliveries,
  };
}

