import type { FastifyInstance } from 'fastify';
import { AppError } from '../../shared/errors/app-error.js';
import { decryptToken } from '../instagram/instagram.crypto.js';
import { publishFacebookConversationUpdate } from '../instagram-direct-inbox/instagram-direct-inbox.socket.js';
import { sendFacebookReply } from './facebook.client.js';

const replyWindowMs = 24 * 60 * 60_000;
const publicMessage = { id: true, direction: true, text: true, attachments: true, sentAt: true } as const;

function accountScope(ownerId: string) {
  return { organization: { ownerId } };
}

function replyUntil(lastInboundAt: Date | null) {
  return lastInboundAt ? new Date(lastInboundAt.getTime() + replyWindowMs) : null;
}

async function findThread(app: FastifyInstance, ownerId: string, id: string) {
  const thread = await app.prisma.facebookConversation.findFirst({
    where: { id, account: accountScope(ownerId) },
    include: { account: true },
  });
  if (!thread) throw new AppError('FACEBOOK_THREAD_NOT_FOUND', 'Messenger conversation not found.', 404);
  return thread;
}

export async function listFacebookThreads(app: FastifyInstance, ownerId: string, page: number, threadId?: string) {
  const limit = 30;
  const threads = await app.prisma.facebookConversation.findMany({
    where: { account: accountScope(ownerId), ...(threadId ? { id: threadId } : {}) },
    skip: (page - 1) * limit, take: limit + 1,
    orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true, participantId: true, lastMessageAt: true, lastInboundAt: true, unreadCount: true,
      account: { select: { pageName: true, status: true } },
      messages: { orderBy: [{ sentAt: 'desc' }, { id: 'desc' }], take: 1, select: { text: true } },
    },
  });
  return {
    items: threads.slice(0, limit).map(({ lastInboundAt, ...thread }) => ({ ...thread, replyUntil: replyUntil(lastInboundAt) })),
    hasMore: threads.length > limit,
  };
}

export async function listFacebookMessages(app: FastifyInstance, ownerId: string, id: string, before?: string) {
  const thread = await findThread(app, ownerId, id);
  const limit = 40;
  const cursor = before ? await app.prisma.facebookMessage.findFirst({
    where: { id: before, conversationId: id }, select: { id: true },
  }) : null;
  if (before && !cursor) throw new AppError('FACEBOOK_MESSAGE_NOT_FOUND', 'Messenger message not found.', 404);
  const items = await app.prisma.facebookMessage.findMany({
    where: { conversationId: thread.id },
    orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    ...(cursor ? { cursor, skip: 1 } : {}),
    take: limit + 1, select: publicMessage,
  });
  return { items: items.slice(0, limit), nextCursor: items.length > limit ? items[limit - 1]?.id : undefined };
}

export async function markFacebookThreadRead(app: FastifyInstance, ownerId: string, id: string) {
  const result = await app.prisma.facebookConversation.updateMany({
    where: { id, account: accountScope(ownerId) }, data: { unreadCount: 0 },
  });
  if (!result.count) throw new AppError('FACEBOOK_THREAD_NOT_FOUND', 'Messenger conversation not found.', 404);
  publishFacebookConversationUpdate(app, ownerId, id);
}

export async function replyToFacebookThread(app: FastifyInstance, ownerId: string, id: string, text: string) {
  const thread = await findThread(app, ownerId, id);
  const account = thread.account;
  const windowEnd = replyUntil(thread.lastInboundAt);
  if (account.status !== 'ACTIVE' || !account.encryptedToken) {
    throw new AppError('FACEBOOK_RECONNECT_REQUIRED', 'Reconnect the Facebook Page before replying.', 409);
  }
  if (!windowEnd || windowEnd.getTime() <= Date.now()) {
    throw new AppError('FACEBOOK_REPLY_WINDOW_CLOSED', 'The participant must message the Page again before you can reply.', 409);
  }
  let providerMessageId: string;
  try {
    const result = await sendFacebookReply(account.pageId, decryptToken(account.encryptedToken), thread.participantId, text);
    providerMessageId = result.message_id;
  } catch (error) {
    if (error instanceof AppError && error.code === 'FACEBOOK_RECONNECT_REQUIRED') {
      await app.prisma.facebookAccount.updateMany({
        where: { id: account.id, status: 'ACTIVE', encryptedToken: account.encryptedToken },
        data: { status: 'EXPIRED' },
      });
      publishFacebookConversationUpdate(app, ownerId, id);
    }
    throw error;
  }
  const sentAt = new Date();
  await app.prisma.$transaction(async (tx) => {
    await tx.facebookMessage.createMany({
      data: [{ conversationId: id, providerMessageId, direction: 'OUTBOUND', text, attachments: [], sentAt }],
      skipDuplicates: true,
    });
    await tx.facebookConversation.updateMany({ where: { id, lastMessageAt: { lt: sentAt } }, data: { lastMessageAt: sentAt } });
  });
  publishFacebookConversationUpdate(app, ownerId, id);
}
