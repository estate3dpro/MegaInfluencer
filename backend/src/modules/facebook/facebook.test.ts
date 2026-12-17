import { createHmac } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { facebookWebhookRoutes } from './facebook.routes.js';
import { finishFacebookConsent, startFacebookConnection } from './facebook.service.js';
import { parseFacebookMessage, processFacebookReceipt } from './facebook-webhook.worker.js';
import { replyToFacebookThread } from './facebook-inbox.service.js';
import { encryptToken } from '../instagram/instagram.crypto.js';

vi.mock('../../config/env.js', async (original) => {
  const { config } = await original<typeof import('../../config/env.js')>();
  return { config: { ...config, facebookLoginAppId: 'test-app', facebookLoginAppSecret: 'test-secret', publicBaseUrl: 'https://api.example.test', encryptionKey: 'a'.repeat(64) } };
});

describe('Facebook Messenger inbox', () => {
  const payload = {
    sender: { id: 'person' }, recipient: { id: 'page' }, timestamp: Date.now(),
    message: { mid: 'msg-1', text: 'Hello' },
  };

  it('distinguishes outbound echoes from inbound messages and rejects the wrong Page', () => {
    expect(parseFacebookMessage('other', payload)).toBeNull();
    expect(parseFacebookMessage('page', payload)).toMatchObject({ direction: 'INBOUND', participantId: 'person' });
    expect(parseFacebookMessage('page', {
      ...payload, sender: payload.recipient, recipient: payload.sender,
      message: { mid: 'echo-1', is_echo: true, attachments: [
        { type: 'image', payload: { url: 'https://example.test/photo' } },
        { type: 'file', payload: { url: 'file:///tmp/example' } },
      ] },
    })).toMatchObject({ direction: 'OUTBOUND', participantId: 'person', attachments: [{ type: 'image', url: 'https://example.test/photo' }] });
  });

  it('increments unread counts only once when provider messages are replayed', async () => {
    const receipt = { id: 'receipt', attempts: 0, payload: { entry: [{ id: 'page', messaging: [payload, payload] }] } };
    const update = vi.fn();
    const receiptUpdate = vi.fn();
    const webhook = { findFirst: vi.fn().mockResolvedValue(receipt), updateMany: vi.fn().mockResolvedValue({ count: 1 }), update: receiptUpdate };
    const tx = {
      facebookWebhookEvent: webhook,
      facebookAccount: { findUnique: vi.fn().mockResolvedValue({ id: 'account', status: 'ACTIVE', organization: { ownerId: 'owner' } }) },
      facebookConversation: { upsert: vi.fn().mockResolvedValue({ id: 'thread' }), update, updateMany: vi.fn() },
      facebookMessage: { createMany: vi.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }) },
    };
    const app = { prisma: { ...tx, $transaction: (operation: (client: typeof tx) => unknown) => operation(tx) } } as unknown as FastifyInstance;
    await expect(processFacebookReceipt(app)).resolves.toBe(true);
    expect(update).toHaveBeenCalledExactlyOnceWith({ where: { id: 'thread' }, data: { unreadCount: { increment: 1 } } });
    expect(receiptUpdate).toHaveBeenCalledWith({ where: { id: 'receipt' }, data: { status: 'PROCESSED', processedAt: expect.any(Date), payload: {} } });
  });

  it('retries a rolled-back webhook receipt with backoff', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const app = { prisma: {
      facebookWebhookEvent: { findFirst: vi.fn().mockResolvedValue({ id: 'receipt', attempts: 2 }), updateMany },
      $transaction: vi.fn().mockRejectedValue(new Error('temporary write failure')),
    } } as unknown as FastifyInstance;
    await expect(processFacebookReceipt(app)).resolves.toBe(true);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'receipt', status: 'PENDING', attempts: 2 },
      data: { attempts: 3, status: 'PENDING', nextAttemptAt: expect.any(Date) },
    });
  });

  it('scopes replies to the owner and rejects closed reply windows without contacting Meta', async () => {
    const findFirst = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({
      lastInboundAt: new Date('2020-01-01'), account: { status: 'ACTIVE', encryptedToken: 'encrypted' },
    });
    const fetch = vi.spyOn(globalThis, 'fetch');
    const app = { prisma: { facebookConversation: { findFirst } } } as unknown as FastifyInstance;
    try {
      await expect(replyToFacebookThread(app, 'other', 'thread', 'Hi')).rejects.toMatchObject({ code: 'FACEBOOK_THREAD_NOT_FOUND' });
      await expect(replyToFacebookThread(app, 'owner', 'thread', 'Hi')).rejects.toMatchObject({ code: 'FACEBOOK_REPLY_WINDOW_CLOSED' });
      expect(findFirst).toHaveBeenNthCalledWith(1, { where: { id: 'thread', account: { organization: { ownerId: 'other' } } }, include: { account: true } });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });

  it('sends a standard Messenger reply with the connected Page token', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ message_id: 'sent-id' }));
    const createMany = vi.fn();
    const tx = { facebookMessage: { createMany }, facebookConversation: { updateMany: vi.fn() } };
    const app = { prisma: {
      facebookConversation: { findFirst: vi.fn().mockResolvedValue({
        participantId: 'person', lastInboundAt: new Date(),
        account: { status: 'ACTIVE', pageId: 'page', encryptedToken: encryptToken('page-test-token') },
      }) },
      $transaction: (operation: (client: typeof tx) => unknown) => operation(tx),
    } } as unknown as FastifyInstance;
    try {
      await replyToFacebookThread(app, 'owner', 'thread', 'Hi');
      const [url, options] = fetch.mock.calls[0]!;
      expect(String(url)).toMatch(/graph\.facebook\.com\/v\d+\.\d+\/page\/messages$/);
      expect(options?.headers).toMatchObject({ Authorization: 'Bearer page-test-token' });
      expect(JSON.parse(String(options?.body))).toEqual({ messaging_type: 'RESPONSE', recipient: { id: 'person' }, message: { text: 'Hi' } });
      expect(createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ conversationId: 'thread', providerMessageId: 'sent-id', direction: 'OUTBOUND' })], skipDuplicates: true });
    } finally {
      fetch.mockRestore();
    }
  });
});

describe('Facebook Page onboarding', () => {
  it('denies OAuth for a workspace the actor does not own', async () => {
    const create = vi.fn();
    const app = { prisma: {
      organization: { findFirst: vi.fn().mockResolvedValue(null) },
      facebookOAuthState: { create },
    } } as unknown as FastifyInstance;
    await expect(startFacebookConnection(app, 'actor', 'other-org')).rejects.toMatchObject({ statusCode: 403 });
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects expired or already consumed state before contacting Meta', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const findFirst = vi.fn().mockResolvedValue({
      id: 'state', actorId: 'owner', organization: { ownerId: 'owner', owner: { role: 'STORE_OWNER', status: 'ACTIVE' } },
    });
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const app = { prisma: { facebookOAuthState: { findFirst, updateMany } } } as unknown as FastifyInstance;
    try {
      await expect(finishFacebookConsent(app, 'old-state', 'code')).rejects.toMatchObject({ code: 'FACEBOOK_INVALID_STATE' });
      expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ expiresAt: { gt: expect.any(Date) } }) }));
      expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ consumedAt: null }) }));
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });

  it('verifies raw bytes, keeps only connected Pages and persists before acknowledging', async () => {
    const app = Fastify();
    const createMany = vi.fn().mockResolvedValue({ count: 1 });
    app.decorate('prisma', {
      facebookAccount: { findMany: vi.fn().mockResolvedValue([{ pageId: 'connected' }]) },
      facebookWebhookEvent: { createMany },
    });
    app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
    await app.register(facebookWebhookRoutes);
    const payload = '{ "object": "page", "entry": [{"id":"connected"},{"id":"other"}] }';
    const signature = 'sha256=' + createHmac('sha256', 'test-secret').update(payload).digest('hex');
    const inject = (body: string) => app.inject({
      method: 'POST', url: '/api/webhooks/facebook',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature }, payload: body,
    });
    try {
      expect((await inject(payload.trim().replace('{ ', '{'))).statusCode).toBe(401);
      expect(createMany).not.toHaveBeenCalled();
      expect((await inject(payload)).statusCode).toBe(200);
      expect(createMany).toHaveBeenCalledWith({
        data: [{ payloadHash: expect.any(String), payload: { object: 'page', entry: [{ id: 'connected' }] } }],
        skipDuplicates: true,
      });
      createMany.mockRejectedValueOnce(new Error('database unavailable'));
      expect((await inject(payload)).statusCode).toBe(500);
    } finally {
      await app.close();
    }
  });
});
