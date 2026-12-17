import type { FastifyInstance } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { listInstagramDirectConversations, processInstagramDirectMessages } from './instagram-direct-inbox.service.js';

describe('Instagram direct inbox', () => {
  it('lists only the requesting creator’s threads without assigning demo records', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const app = { prisma: { instagramDirectConversation: { findMany } } } as unknown as FastifyInstance;
    await expect(listInstagramDirectConversations(app, { role: 'INFLUENCER', userId: 'creator' }, 1, '')).resolves.toEqual({
      items: [], hasMore: false,
    });
    expect(findMany.mock.calls[0]?.[0].where).toEqual({
      AND: [{ OR: [{ influencerId: { in: ['creator'] } }, { influencerId: null, tenantId: { in: ['creator'] } }] }],
    });
  });

  it('saves an attachment-only inbound message and ignores a replay', async () => {
    const update = vi.fn();
    const create = vi.fn();
    const tx = {
      instagramDirectConversation: {
        findFirst: vi.fn().mockResolvedValue({ id: 'thread', lastMessageAt: new Date(), windowExpiresAt: new Date(), participantUsername: 'follower' }),
        update,
      },
      instagramDirectMessage: {
        findUnique: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'stored' }),
        create,
      },
    };
    const app = { prisma: {
      instagramConnection: { findFirst: vi.fn().mockResolvedValue({ instagramUserId: 'account', influencerId: 'creator' }) },
      instagramAccount: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: (callback: (client: typeof tx) => unknown) => callback(tx),
    } } as unknown as FastifyInstance;
    const event = { entry: [{ id: 'account', messaging: [{
      sender: { id: 'follower', username: 'follower' },
      timestamp: Date.UTC(2025, 0, 1),
      message: { mid: 'mid', attachments: [{ type: 'image', payload: { url: 'https://example.test/photo' } }] },
    }] }] };

    await expect(processInstagramDirectMessages(app, event)).resolves.toBe(1);
    await expect(processInstagramDirectMessages(app, event)).resolves.toBe(0);
    expect(create).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({
      messageText: '', instagramMessageId: 'mid', mediaType: 'image', mediaUrl: 'https://example.test/photo',
    }) });
    expect(update).toHaveBeenCalledExactlyOnceWith({ where: { id: 'thread' }, data: { participantUsername: 'follower' } });
  });
});
