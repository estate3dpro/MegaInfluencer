import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { AppError } from '../../shared/errors/app-error.js';
import type { AuthenticatedActor } from '../../shared/auth/authorization.js';
import { decryptToken } from '../instagram/instagram.crypto.js';
import { getInstagramMessageSender, sendInstagramDirectMessage } from '../instagram/instagram.client.js';
import { getInstagramUserProfile, sendMetaDirectMessage } from '../instagram-partner/meta-graph.client.js';
import { publishInstagramConversationUpdate } from './instagram-direct-inbox.socket.js';

type DirectActor = AuthenticatedActor & { role: 'INFLUENCER' | 'STORE_OWNER' };
const messageSelect = {
  id: true, direction: true, messageText: true, sentAt: true, mediaUrl: true, mediaType: true,
} satisfies Prisma.InstagramDirectMessageSelect;

export async function instagramInboxScope(app: FastifyInstance, actor: DirectActor): Promise<Prisma.InstagramDirectConversationWhereInput> {
  const ids = actor.role === 'INFLUENCER' ? [actor.userId] : (
    await app.prisma.storeInfluencerAssignment.findMany({
      where: { organization: { ownerId: actor.userId } },
      select: { influencerId: true },
    })
  ).map((assignment) => assignment.influencerId);
  return { OR: [{ influencerId: { in: ids } }, { influencerId: null, tenantId: { in: ids } }] };
}

function errorCode(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

export async function processInstagramDirectMessages(app: FastifyInstance, payload: unknown) {
  if (!payload || typeof payload !== 'object') return 0;
  const entries = (payload as { entry?: unknown }).entry;
  if (!Array.isArray(entries)) return 0;
  let saved = 0;
  for (const entry of entries) {
    if (typeof entry?.id !== 'string') continue;
    const events = [
      ...(Array.isArray(entry.messaging) ? entry.messaging : []),
      ...(Array.isArray(entry.changes)
        ? entry.changes.filter((change: any) => change?.field === 'messages').map((change: any) => change.value)
        : []),
    ];
    for (const event of events) {
      const message = event?.message ?? event;
      const senderId = event?.sender?.id ?? event?.from?.id;
      const recipientId = event?.recipient?.id ?? event?.to?.id;
      const messageId = message?.mid ?? message?.id;
      const text = typeof message?.text === 'string' ? message.text.trim() : '';
      const attachment = Array.isArray(message?.attachments)
        ? message.attachments.find((item: any) => typeof item?.payload?.url === 'string')
        : undefined;
      if (message?.is_echo || message?.is_self || typeof senderId !== 'string' || (!text && !attachment)) continue;
      const accountIds = typeof recipientId === 'string' ? [recipientId, entry.id] : [entry.id];
      if (accountIds.includes(senderId)) continue;

      let account: { id: string; aliases: string[]; owner: string; influencerId: string | null; token: string; provider: 'instagram' | 'facebook' } | undefined;
      for (const id of accountIds) {
        const connection = await app.prisma.instagramConnection.findFirst({
          where: { status: 'ACTIVE', OR: [{ instagramUserId: id }, { webhookInstagramAccountId: id }] },
        });
        const partner = await app.prisma.instagramAccount.findFirst({
          where: { instagramBusinessAccountId: id, isActive: true },
        });
        if (connection && partner && connection.influencerId !== partner.tenantOrUserId) {
          app.log.warn({ accountId: id }, 'Conflicting Instagram DM account ownership');
          break;
        }
        if (connection) {
          account = {
            id: connection.instagramUserId,
            aliases: [connection.instagramUserId, connection.webhookInstagramAccountId ?? connection.instagramUserId],
            owner: connection.influencerId, influencerId: connection.influencerId, token: connection.encryptedAccessToken, provider: 'instagram',
          };
          break;
        }
        if (partner) {
          const user = await app.prisma.user.findUnique({ where: { id: partner.tenantOrUserId }, select: { id: true } });
          account = {
            id: partner.instagramBusinessAccountId, aliases: [partner.instagramBusinessAccountId],
            owner: partner.tenantOrUserId, influencerId: user?.id ?? null, token: partner.accessToken, provider: 'facebook',
          };
          break;
        }
      }
      if (!account) continue;
      const { id: accountId, aliases, owner, influencerId, token } = account;
      let username = event?.sender?.username ?? event?.from?.username ?? null;
      if (!username) {
        try {
          const accessToken = decryptToken(token);
          const profile = account.provider === 'instagram'
            ? await getInstagramMessageSender(accessToken, typeof messageId === 'string' ? messageId : '', senderId)
            : await getInstagramUserProfile(accessToken, senderId);
          username = profile?.username || profile?.name || null;
        } catch {
          // The message remains usable without a profile.
        }
      }
      const timestamp = Number(event?.timestamp ?? message?.timestamp);
      const date = new Date(timestamp > 10_000_000_000 ? timestamp : timestamp * 1000);
      const sentAt = Number.isFinite(date.getTime()) ? date : new Date();
      const windowExpiresAt = new Date(sentAt.getTime() + 24 * 60 * 60 * 1000);
      const mid = typeof messageId === 'string' && messageId ? messageId : undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const conversationId = await app.prisma.$transaction(async (tx) => {
            if (mid && await tx.instagramDirectMessage.findUnique({ where: { instagramMessageId: mid }, select: { id: true } })) return null;
            const existing = await tx.instagramDirectConversation.findFirst({
              where: {
                instagramParticipantId: senderId, instagramAccountId: { in: aliases },
                OR: [
                  ...(influencerId ? [{ influencerId }] : []),
                  { influencerId: null, tenantId: owner },
                ],
              },
              orderBy: { lastMessageAt: 'desc' },
            });
            const conversation = existing ?? await tx.instagramDirectConversation.create({
              data: {
                influencerId, tenantId: owner, instagramAccountId: accountId, instagramParticipantId: senderId,
                participantUsername: username, lastMessageAt: sentAt, windowExpiresAt,
              },
            });
            await tx.instagramDirectMessage.create({
              data: {
                conversationId: conversation.id, instagramMessageId: mid, direction: 'INBOUND', messageText: text,
                mediaUrl: attachment?.payload.url, mediaType: typeof attachment?.type === 'string' ? attachment.type : null, sentAt,
              },
            });
            if (existing) {
              await tx.instagramDirectConversation.update({
                where: { id: existing.id },
                data: {
                  participantUsername: existing.participantUsername ?? username,
                  ...(sentAt > existing.lastMessageAt ? { lastMessageAt: sentAt } : {}),
                  ...(!existing.windowExpiresAt || windowExpiresAt > existing.windowExpiresAt ? { windowExpiresAt } : {}),
                },
              });
            }
            return conversation.id;
          }, { isolationLevel: 'Serializable' });
          if (conversationId) {
            saved += 1;
            publishInstagramConversationUpdate(app, owner, conversationId);
          }
          break;
        } catch (error) {
          if (attempt < 2 && ['P2002', 'P2034'].includes(String(errorCode(error)))) continue;
          app.log.error({ code: errorCode(error), accountId }, 'Could not persist Instagram DM');
        }
      }
    }
  }
  return saved;
}

export async function listInstagramDirectConversations(app: FastifyInstance, actor: DirectActor, page: number, search: string, threadId?: string) {
  const limit = 30;
  const items = await app.prisma.instagramDirectConversation.findMany({
    where: {
      ...(threadId ? { id: threadId } : {}),
      AND: [
        await instagramInboxScope(app, actor),
        ...(search ? [{ OR: [
          { participantUsername: { contains: search.replace(/^@/, ''), mode: 'insensitive' as const } },
          { instagramParticipantId: { contains: search } },
          { messages: { some: { messageText: { contains: search, mode: 'insensitive' as const } } } },
        ] }] : []),
      ],
    },
    orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * limit,
    take: limit + 1,
    select: {
      id: true, participantUsername: true, instagramParticipantId: true, lastMessageAt: true, windowExpiresAt: true,
      influencer: { select: { displayName: true, instagramConnection: { select: { username: true } } } },
      messages: { orderBy: [{ sentAt: 'desc' }, { id: 'desc' }], take: 1, select: messageSelect },
    },
  });
  return { items: items.slice(0, limit), hasMore: items.length > limit };
}

async function findConversation(app: FastifyInstance, actor: DirectActor, id: string) {
  const conversation = await app.prisma.instagramDirectConversation.findFirst({
    where: { id, AND: [await instagramInboxScope(app, actor)] },
  });
  if (!conversation) throw new AppError('INSTAGRAM_DM_CONVERSATION_NOT_FOUND', 'Instagram conversation not found.', 404);
  return conversation;
}

export async function listDirectInboxMessages(app: FastifyInstance, actor: DirectActor, id: string, before?: string) {
  await findConversation(app, actor, id);
  const limit = 40;
  const cursor = before ? await app.prisma.instagramDirectMessage.findFirst({
    where: { id: before, conversationId: id }, select: { id: true },
  }) : null;
  if (before && !cursor) throw new AppError('INSTAGRAM_DM_MESSAGE_NOT_FOUND', 'Instagram message not found.', 404);
  const items = await app.prisma.instagramDirectMessage.findMany({
    where: { conversationId: id },
    orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    ...(cursor ? { cursor, skip: 1 } : {}),
    take: limit + 1,
    select: messageSelect,
  });
  const page = items.slice(0, limit);
  return { items: page, nextCursor: items.length > limit ? page.at(-1)?.id : undefined };
}

export async function sendDirectInboxMessage(app: FastifyInstance, actor: DirectActor, conversationId: string, message: string) {
  const conversation = await findConversation(app, actor, conversationId);
  if (!conversation.windowExpiresAt || conversation.windowExpiresAt <= new Date()) {
    throw new AppError('INSTAGRAM_DM_WINDOW_CLOSED', 'The reply window is closed. The participant must message again before you can reply here.', 409);
  }
  const owner = conversation.influencerId ?? conversation.tenantId;
  const accountId = conversation.instagramAccountId;
  const connection = owner ? await app.prisma.instagramConnection.findFirst({
    where: { influencerId: owner, status: 'ACTIVE', OR: [{ instagramUserId: accountId }, { webhookInstagramAccountId: accountId }] },
  }) : null;
  const partner = !connection && owner ? await app.prisma.instagramAccount.findFirst({
    where: { tenantOrUserId: owner, instagramBusinessAccountId: accountId, isActive: true },
  }) : null;
  const encryptedToken = connection?.encryptedAccessToken ?? partner?.accessToken;
  if (!encryptedToken) {
    throw new AppError('INSTAGRAM_CONNECTION_INACTIVE', 'The Instagram account for this conversation is not connected.', 409);
  }
  const token = decryptToken(encryptedToken);
  const result = connection
    ? await sendInstagramDirectMessage(token, connection.instagramUserId, conversation.instagramParticipantId, message)
    : await sendMetaDirectMessage(token, {
        instagramBusinessAccountId: accountId, recipientId: conversation.instagramParticipantId, messageText: message,
      });
  const sentAt = new Date();
  const saved = await app.prisma.$transaction(async (tx) => {
    const saved = await tx.instagramDirectMessage.create({
      data: { conversationId, instagramMessageId: result.message_id ?? null, senderUserId: actor.userId, direction: 'OUTBOUND', messageText: message, sentAt },
      select: messageSelect,
    });
    await tx.instagramDirectConversation.updateMany({
      where: { id: conversationId, lastMessageAt: { lt: sentAt } }, data: { lastMessageAt: sentAt },
    });
    return saved;
  });
  if (owner) publishInstagramConversationUpdate(app, owner, conversationId);
  return saved;
}
