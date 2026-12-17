import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../../shared/auth/authorization.js';
import { parseOrThrow } from '../../shared/validation/pagination.js';
import {
  createAndPublishSocialPost,
  executePostPublishing,
  listPublishableAccounts,
  listSocialPosts,
} from './social-publishing.service.js';

const targetItemSchema = z.object({
  platform: z.enum(['FACEBOOK', 'INSTAGRAM']),
  targetAccountId: z.string().min(1),
});

const createPostSchema = z.object({
  caption: z.string().trim().min(1).max(2200),
  mediaUrls: z.array(z.string().url()).default([]),
  mediaType: z.enum(['IMAGE', 'VIDEO']).default('IMAGE'),
  targets: z.array(targetItemSchema).min(1),
  publishImmediately: z.boolean().default(true),
});

export const socialPublishingRoutes: FastifyPluginAsync = async (app) => {
  app.get('/social/publishing/accounts', async (request) => {
    const actor = requireRole(request, ['STORE_OWNER', 'INFLUENCER']);
    return listPublishableAccounts(app, actor.userId);
  });

  app.get('/social/publishing/posts', async (request) => {
    const actor = requireRole(request, ['STORE_OWNER', 'INFLUENCER']);
    return listSocialPosts(app, actor.userId);
  });

  app.post('/social/publishing/posts', async (request, reply) => {
    const actor = requireRole(request, ['STORE_OWNER', 'INFLUENCER']);
    const body = parseOrThrow(createPostSchema, request.body);
    const post = await createAndPublishSocialPost(app, actor.userId, body);
    return reply.code(201).send(post);
  });

  app.post('/social/publishing/posts/:id/publish', async (request, reply) => {
    const actor = requireRole(request, ['STORE_OWNER', 'INFLUENCER']);
    const { id } = parseOrThrow(z.object({ id: z.string().cuid() }), request.params);
    const post = await executePostPublishing(app, actor.userId, id);
    return reply.code(200).send(post);
  });
};
