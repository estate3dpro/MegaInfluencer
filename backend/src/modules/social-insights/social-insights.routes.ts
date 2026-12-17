import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../../shared/auth/authorization.js';
import { parseOrThrow } from '../../shared/validation/pagination.js';
import {
  getFacebookInsights,
  getInstagramInsights,
  getInstagramMediaInsightsAction,
  listInsightAccounts,
} from './social-insights.service.js';

export const socialInsightsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/social/insights/accounts', async (request) => {
    const actor = requireRole(request, ['STORE_OWNER', 'INFLUENCER']);
    return listInsightAccounts(app, actor.userId);
  });

  app.get('/social/insights/facebook/:accountId', async (request) => {
    const actor = requireRole(request, ['STORE_OWNER', 'INFLUENCER']);
    const { accountId } = parseOrThrow(z.object({ accountId: z.string().cuid() }), request.params);
    const { period } = parseOrThrow(
      z.object({ period: z.enum(['day', 'week', 'days_28']).default('day') }),
      request.query
    );
    return getFacebookInsights(app, actor.userId, accountId, period);
  });

  app.get('/social/insights/instagram/:accountId', async (request) => {
    const actor = requireRole(request, ['STORE_OWNER', 'INFLUENCER']);
    const { accountId } = parseOrThrow(z.object({ accountId: z.string().cuid() }), request.params);
    const { period } = parseOrThrow(
      z.object({ period: z.enum(['day', 'week', 'days_28']).default('day') }),
      request.query
    );
    return getInstagramInsights(app, actor.userId, accountId, period);
  });

  app.get('/social/insights/instagram/:accountId/media/:mediaId', async (request) => {
    const actor = requireRole(request, ['STORE_OWNER', 'INFLUENCER']);
    const { accountId, mediaId } = parseOrThrow(
      z.object({ accountId: z.string().cuid(), mediaId: z.string().min(1) }),
      request.params
    );
    return getInstagramMediaInsightsAction(app, actor.userId, accountId, mediaId);
  });
};
