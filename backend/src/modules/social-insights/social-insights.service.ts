import type { FastifyInstance } from 'fastify';
import { AppError } from '../../shared/errors/app-error.js';
import { decryptToken } from '../instagram/instagram.crypto.js';
import {
  fetchFacebookPageInsights,
  fetchInstagramAccountInsights,
  fetchInstagramMediaInsights,
} from './social-insights.client.js';

export async function listInsightAccounts(app: FastifyInstance, actorId: string) {
  const [facebookAccounts, instagramConnections, instagramPartnerAccounts] = await Promise.all([
    app.prisma.facebookAccount.findMany({
      where: { organization: { ownerId: actorId }, status: 'ACTIVE' },
      select: { id: true, pageId: true, pageName: true },
    }),
    app.prisma.instagramConnection.findMany({
      where: { influencerId: actorId, status: 'ACTIVE' },
      select: { id: true, instagramUserId: true, username: true, displayName: true },
    }),
    app.prisma.instagramAccount.findMany({
      where: { isActive: true },
      select: { id: true, instagramBusinessAccountId: true, username: true },
    }),
  ]);

  const items = [
    ...facebookAccounts.map((fb) => ({
      id: fb.id,
      platform: 'FACEBOOK' as const,
      name: `${fb.pageName} (Facebook Page)`,
      identifier: fb.pageId,
    })),
    ...instagramConnections.map((ig) => ({
      id: ig.id,
      platform: 'INSTAGRAM' as const,
      name: `@${ig.username} (Instagram Creator)`,
      identifier: ig.instagramUserId,
    })),
    ...instagramPartnerAccounts.map((ig) => ({
      id: ig.id,
      platform: 'INSTAGRAM' as const,
      name: `@${ig.username} (Instagram Business)`,
      identifier: ig.instagramBusinessAccountId,
    })),
  ];

  return { items };
}

export async function getFacebookInsights(
  app: FastifyInstance,
  actorId: string,
  accountId: string,
  period = 'day'
) {
  const account = await app.prisma.facebookAccount.findFirst({
    where: { id: accountId, organization: { ownerId: actorId }, status: 'ACTIVE' },
  });

  if (!account || !account.encryptedToken) {
    throw new AppError('ACCOUNT_NOT_FOUND', 'Active Facebook Page account not found.', 404);
  }

  const token = decryptToken(account.encryptedToken);
  const result = await fetchFacebookPageInsights(account.pageId, token, period);

  // Record snapshots in background
  try {
    const validMetrics = result.metrics.filter((m) => typeof m.value === 'number');
    if (validMetrics.length > 0) {
      await app.prisma.socialInsightSnapshot.createMany({
        data: validMetrics.map((m) => ({
          platform: 'FACEBOOK',
          targetId: account.pageId,
          metricName: m.name,
          period: m.period,
          metricValue: m.value as number,
        })),
      });
    }
  } catch {
    // Non-blocking snapshot save
  }

  return result;
}

export async function getInstagramInsights(
  app: FastifyInstance,
  actorId: string,
  accountId: string,
  period = 'day'
) {
  const connection = await app.prisma.instagramConnection.findFirst({
    where: { id: accountId, status: 'ACTIVE' },
  });
  const partner = !connection
    ? await app.prisma.instagramAccount.findFirst({
        where: { id: accountId, isActive: true },
      })
    : null;

  if (!connection && !partner) {
    throw new AppError('ACCOUNT_NOT_FOUND', 'Active Instagram account not found.', 404);
  }

  const token = connection
    ? decryptToken(connection.encryptedAccessToken)
    : decryptToken((partner as any).accessToken);
  const igUserId = connection ? connection.instagramUserId : (partner as any).instagramBusinessAccountId;

  const result = await fetchInstagramAccountInsights(igUserId, token, period);

  // Record snapshots
  try {
    const validMetrics = result.metrics.filter((m) => typeof m.value === 'number');
    if (validMetrics.length > 0) {
      await app.prisma.socialInsightSnapshot.createMany({
        data: validMetrics.map((m) => ({
          platform: 'INSTAGRAM',
          targetId: igUserId,
          metricName: m.name,
          period: m.period,
          metricValue: m.value as number,
        })),
      });
    }
  } catch {
    // Non-blocking
  }

  return result;
}

export async function getInstagramMediaInsightsAction(
  app: FastifyInstance,
  actorId: string,
  accountId: string,
  mediaId: string
) {
  const connection = await app.prisma.instagramConnection.findFirst({
    where: { id: accountId, status: 'ACTIVE' },
  });
  const partner = !connection
    ? await app.prisma.instagramAccount.findFirst({
        where: { id: accountId, isActive: true },
      })
    : null;

  if (!connection && !partner) {
    throw new AppError('ACCOUNT_NOT_FOUND', 'Active Instagram account not found.', 404);
  }

  const token = connection
    ? decryptToken(connection.encryptedAccessToken)
    : decryptToken((partner as any).accessToken);

  return fetchInstagramMediaInsights(mediaId, token);
}
