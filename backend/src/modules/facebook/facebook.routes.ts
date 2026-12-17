import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { config } from '../../config/env.js';
import { requireRole } from '../../shared/auth/authorization.js';
import { AppError } from '../../shared/errors/app-error.js';
import { parseOrThrow } from '../../shared/validation/pagination.js';
import { facebookStudioReturnUrl } from './facebook.client.js';
import { listFacebookMessages, listFacebookThreads, markFacebookThreadRead, replyToFacebookThread } from './facebook-inbox.service.js';
import {
  connectFacebookPage, disconnectFacebookPage, finishFacebookConsent,
  getFacebookPages, listFacebookAccounts, startFacebookConnection,
} from './facebook.service.js';
import { handleMetaUserDataDeletion, getMetaUserDataDeletionStatus } from './facebook-deletion.js';
import { forwardWebhookToLocal } from '../instagram/instagram.service.js';
import {
  fetchFacebookPagePosts,
  fetchFacebookPostComments,
  postFacebookCommentReply,
  toggleFacebookCommentHide,
  removeFacebookCommentAction,
  sendFacebookCommentPrivateReplyAction,
} from './facebook-comments.service.js';

const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const callbackSchema = z.object({ state: tokenSchema, code: z.string().min(1).max(4096).optional() });

export const facebookRoutes: FastifyPluginAsync = async (app) => {
  const threadParams = z.object({ id: z.string().cuid() });
  app.get('/facebook/inbox', async (request) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { page, threadId } = parseOrThrow(z.object({
      page: z.coerce.number().int().min(1).max(10_000).default(1), threadId: z.string().cuid().optional(),
    }), request.query);
    return listFacebookThreads(app, actor.userId, page, threadId);
  });
  app.get('/facebook/inbox/:id/messages', async (request) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { id } = parseOrThrow(threadParams, request.params);
    const { before } = parseOrThrow(z.object({ before: z.string().cuid().optional() }), request.query);
    return listFacebookMessages(app, actor.userId, id, before);
  });
  app.post('/facebook/inbox/:id/messages', async (request, reply) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { id } = parseOrThrow(threadParams, request.params);
    const { text } = parseOrThrow(z.object({ text: z.string().trim().min(1).max(2000) }), request.body);
    await replyToFacebookThread(app, actor.userId, id, text);
    return reply.code(201).send({ sent: true });
  });
  app.post('/facebook/inbox/:id/read', async (request, reply) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { id } = parseOrThrow(threadParams, request.params);
    await markFacebookThreadRead(app, actor.userId, id);
    return reply.code(204).send();
  });
  app.get('/facebook/accounts', async (request) => listFacebookAccounts(app, requireRole(request, ['STORE_OWNER']).userId));
  app.get('/facebook/connect', async (request, reply) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { organizationId } = parseOrThrow(z.object({ organizationId: z.string().cuid() }), request.query);
    reply.header('Cache-Control', 'no-store');
    return startFacebookConnection(app, actor.userId, organizationId);
  });
  app.get('/facebook/callback', async (request, reply) => {
    const destination = facebookStudioReturnUrl();
    let fragment: URLSearchParams;
    try {
      const { state, code } = parseOrThrow(callbackSchema, request.query);
      const selection = await finishFacebookConsent(app, state, code);
      fragment = new URLSearchParams({ facebookSelection: selection });
    } catch (error) {
      fragment = new URLSearchParams({ facebookError: error instanceof AppError ? error.code : 'FACEBOOK_CONNECT_FAILED' });
    }
    destination.hash = fragment.toString();
    return reply.header('Cache-Control', 'no-store').header('Referrer-Policy', 'no-referrer').redirect(destination.toString());
  });
  app.get('/facebook/pages', async (request, reply) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const selection = parseOrThrow(tokenSchema, request.headers['x-facebook-selection']);
    reply.header('Cache-Control', 'no-store');
    return getFacebookPages(app, actor.userId, selection);
  });
  app.post('/facebook/connect-page', async (request) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const body = parseOrThrow(z.object({ selection: tokenSchema, pageId: z.string().regex(/^\d{1,64}$/) }), request.body);
    return connectFacebookPage(app, actor.userId, body.selection, body.pageId);
  });
  app.delete('/facebook/accounts/:id', async (request, reply) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { id } = parseOrThrow(z.object({ id: z.string().cuid() }), request.params);
    await disconnectFacebookPage(app, actor.userId, id);
    return reply.code(204).send();
  });

  // Facebook Page Posts & Comments Management (pages_read_engagement, pages_read_user_content, pages_manage_engagement)
  app.get('/facebook/accounts/:accountId/posts', async (request) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { accountId } = parseOrThrow(z.object({ accountId: z.string().cuid() }), request.params);
    const { limit } = parseOrThrow(z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) }), request.query);
    return fetchFacebookPagePosts(app, actor.userId, accountId, limit);
  });

  app.get('/facebook/accounts/:accountId/posts/:postId/comments', async (request) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { accountId, postId } = parseOrThrow(z.object({ accountId: z.string().cuid(), postId: z.string().min(1) }), request.params);
    const { limit } = parseOrThrow(z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) }), request.query);
    return fetchFacebookPostComments(app, actor.userId, accountId, postId, limit);
  });

  app.post('/facebook/accounts/:accountId/comments/:commentId/reply', async (request, reply) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { accountId, commentId } = parseOrThrow(z.object({ accountId: z.string().cuid(), commentId: z.string().min(1) }), request.params);
    const { message } = parseOrThrow(z.object({ message: z.string().trim().min(1).max(2000) }), request.body);
    const result = await postFacebookCommentReply(app, actor.userId, accountId, commentId, message);
    return reply.code(201).send(result);
  });

  app.post('/facebook/accounts/:accountId/comments/:commentId/hide', async (request, reply) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { accountId, commentId } = parseOrThrow(z.object({ accountId: z.string().cuid(), commentId: z.string().min(1) }), request.params);
    const { isHidden } = parseOrThrow(z.object({ isHidden: z.boolean() }), request.body);
    const result = await toggleFacebookCommentHide(app, actor.userId, accountId, commentId, isHidden);
    return reply.code(200).send(result);
  });

  app.delete('/facebook/accounts/:accountId/comments/:commentId', async (request, reply) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { accountId, commentId } = parseOrThrow(z.object({ accountId: z.string().cuid(), commentId: z.string().min(1) }), request.params);
    const result = await removeFacebookCommentAction(app, actor.userId, accountId, commentId);
    return reply.code(200).send(result);
  });

  app.post('/facebook/accounts/:accountId/comments/:commentId/private-reply', async (request, reply) => {
    const actor = requireRole(request, ['STORE_OWNER']);
    const { accountId, commentId } = parseOrThrow(z.object({ accountId: z.string().cuid(), commentId: z.string().min(1) }), request.params);
    const { message } = parseOrThrow(z.object({ message: z.string().trim().min(1).max(2000) }), request.body);
    const result = await sendFacebookCommentPrivateReplyAction(app, actor.userId, accountId, commentId, message);
    return reply.code(200).send(result);
  });

  // Meta User Data Deletion Callback (Required by Meta App Settings & Platform Terms)
  const dataDeletionHandler = async (request: any, reply: any) => {
    const rawBody = (request.body as Record<string, unknown>) || {};
    const signedRequest = typeof rawBody.signed_request === 'string'
      ? rawBody.signed_request
      : typeof request.query === 'object' && (request.query as any)?.signed_request
        ? (request.query as any).signed_request
        : '';
    const result = await handleMetaUserDataDeletion(app, signedRequest);
    return reply.code(200).send(result);
  };

  app.post('/facebook/data-deletion', dataDeletionHandler);
  app.post('/auth/facebook/data-deletion', dataDeletionHandler);

  const dataDeletionStatusHandler = async (request: any) => {
    const { code } = parseOrThrow(z.object({ code: z.string().min(1) }), request.query);
    return getMetaUserDataDeletionStatus(code);
  };

  app.get('/facebook/data-deletion/status', dataDeletionStatusHandler);
  app.get('/auth/facebook/data-deletion/status', dataDeletionStatusHandler);
};

export function verifyFacebookSignature(raw: Buffer, signature: unknown, secret: string) {
  if (typeof signature !== 'string' || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'));
}

export const facebookWebhookRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/webhooks/facebook', async (request, reply) => {
    const query = request.query as Record<string, unknown>;
    const token = config.facebookWebhookVerifyToken;
    if (!token || query['hub.mode'] !== 'subscribe' || query['hub.verify_token'] !== token || typeof query['hub.challenge'] !== 'string') {
      throw new AppError('FACEBOOK_WEBHOOK_VERIFICATION_FAILED', 'Facebook webhook verification failed.', 403);
    }
    return reply.type('text/plain').send(query['hub.challenge']);
  });
  app.post('/api/webhooks/facebook', async (request, reply) => {
    const secret = config.facebookLoginAppSecret;
    if (!secret) throw new AppError('FACEBOOK_NOT_CONFIGURED', 'Facebook webhook is not configured.', 503);
    const raw = request.body;
    if (!Buffer.isBuffer(raw) || !verifyFacebookSignature(raw, request.headers['x-hub-signature-256'], secret)) {
      throw new AppError('INVALID_WEBHOOK_SIGNATURE', 'Facebook webhook signature is invalid.', 401);
    }

    // When forwarding to local development is opted-in on the live server, forward verified event to ngrok
    if (config.localWebhookOrigin && request.headers['x-forwarded-meta-webhook'] !== 'true') {
      try {
        const signature = request.headers['x-hub-signature-256'];
        const signatureStr = typeof signature === 'string' ? signature : undefined;
        await forwardWebhookToLocal(raw, signatureStr, '/api/webhooks/facebook');
        request.log.info({ target: config.localWebhookOrigin }, 'Forwarded verified Facebook webhook to local development');
        return reply.code(200).send({ received: true, forwarded: true });
      } catch (error) {
        request.log.error({ err: error }, 'Failed to forward Facebook webhook to local development');
        throw new AppError('LOCAL_WEBHOOK_FORWARD_FAILED', 'Facebook webhook forwarding failed.', 502);
      }
    }
    let payload: unknown;
    try {
      payload = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new AppError('INVALID_WEBHOOK_PAYLOAD', 'Facebook webhook payload is invalid.', 400);
    }
    const event = parseOrThrow(z.looseObject({
      object: z.literal('page'), entry: z.array(z.looseObject({ id: z.string() })),
    }), payload);
    const accounts = await app.prisma.facebookAccount.findMany({
      where: { pageId: { in: event.entry.map(({ id }) => id) }, status: { in: ['ACTIVE', 'CONNECTING'] } },
      select: { pageId: true },
    });
    const accepted = new Set(accounts.map(({ pageId }) => pageId));
    const entry = event.entry.filter(({ id }) => accepted.has(id));
    if (entry.length === 0) return reply.code(200).send({ received: true });
    const payloadHash = createHash('sha256').update(raw).digest('hex');
    await app.prisma.facebookWebhookEvent.createMany({
      data: [{ payloadHash, payload: JSON.parse(JSON.stringify({ object: 'page', entry })) }],
      skipDuplicates: true,
    });
    return reply.code(200).send({ received: true });
  });
};
