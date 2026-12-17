import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { publishFacebookConversationUpdate } from '../instagram-direct-inbox/instagram-direct-inbox.socket.js';

const eventSchema = z.object({
  sender: z.object({ id: z.string().min(1) }),
  recipient: z.object({ id: z.string().min(1) }),
  timestamp: z.number().int().positive().max(8_640_000_000_000_000),
  message: z.object({
    mid: z.string().min(1).max(512),
    text: z.string().optional(),
    is_echo: z.boolean().optional(),
    attachments: z.array(z.unknown()).optional(),
  }),
});
const attachmentSchema = z.object({
  type: z.string().max(40),
  payload: z.object({ url: z.url().max(4096) }),
});
const receiptSchema = z.object({
  entry: z.array(z.object({ id: z.string(), messaging: z.array(z.unknown()).optional() })),
});

export function parseFacebookMessage(pageId: string, value: unknown) {
  const parsed = eventSchema.safeParse(value);
  if (!parsed.success) return null;
  const { sender, recipient, timestamp, message } = parsed.data;
  const echo = message.is_echo === true;
  const participantId = echo ? recipient.id : sender.id;
  if ((echo ? sender.id : recipient.id) !== pageId || participantId === pageId) return null;
  const attachments = (message.attachments ?? []).slice(0, 20).flatMap((value) => {
    const attachment = attachmentSchema.safeParse(value);
    return attachment.success && new URL(attachment.data.payload.url).protocol === 'https:'
      ? [{ type: attachment.data.type, url: attachment.data.payload.url }]
      : [];
  });
  return {
    participantId, providerMessageId: message.mid, direction: echo ? 'OUTBOUND' as const : 'INBOUND' as const,
    text: message.text ?? '', attachments, sentAt: new Date(timestamp),
  };
}

export async function processFacebookReceipt(app: FastifyInstance) {
  const receipt = await app.prisma.facebookWebhookEvent.findFirst({
    where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } },
    orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }],
  });
  if (!receipt) return false;
  const where = { id: receipt.id, status: 'PENDING', attempts: receipt.attempts };
  let updates: Map<string, string>;
  try {
    updates = await app.prisma.$transaction(async (tx) => {
      const changed = new Map<string, string>();
      const claim = await tx.facebookWebhookEvent.updateMany({ where, data: { attempts: { increment: 1 } } });
      if (!claim.count) return changed;
      const { entry } = receiptSchema.parse(receipt.payload);
      for (const item of entry) {
        if (!item.messaging?.length) continue;
        const account = await tx.facebookAccount.findUnique({
          where: { pageId: item.id }, select: { id: true, status: true, organization: { select: { ownerId: true } } },
        });
        if (account?.status === 'CONNECTING') throw new Error('Page connection in progress');
        if (account?.status !== 'ACTIVE') continue;
        for (const payload of item.messaging) {
          const message = parseFacebookMessage(item.id, payload);
          if (!message) continue;
          const { participantId, ...data } = message;
          const thread = await tx.facebookConversation.upsert({
            where: { accountId_participantId: { accountId: account.id, participantId } },
            create: { accountId: account.id, participantId, lastMessageAt: data.sentAt },
            update: {},
            select: { id: true },
          });
          const saved = await tx.facebookMessage.createMany({
            data: [{ ...data, conversationId: thread.id }], skipDuplicates: true,
          });
          if (!saved.count) continue;
          await tx.facebookConversation.updateMany({
            where: { id: thread.id, lastMessageAt: { lt: data.sentAt } }, data: { lastMessageAt: data.sentAt },
          });
          if (data.direction === 'INBOUND') {
            await tx.facebookConversation.update({
              where: { id: thread.id }, data: { unreadCount: { increment: 1 } },
            });
            await tx.facebookConversation.updateMany({
              where: { id: thread.id, OR: [{ lastInboundAt: null }, { lastInboundAt: { lt: data.sentAt } }] },
              data: { lastInboundAt: data.sentAt },
            });
          }
          changed.set(thread.id, account.organization.ownerId);
        }
      }
      await tx.facebookWebhookEvent.update({
        where: { id: receipt.id },
        data: { status: 'PROCESSED', processedAt: new Date(), payload: {} },
      });
      return changed;
    }, { timeout: 20_000 });
  } catch {
    const attempts = receipt.attempts + 1;
    await app.prisma.facebookWebhookEvent.updateMany({
      where,
      data: {
        attempts, status: attempts >= 8 ? 'FAILED' : 'PENDING',
        nextAttemptAt: new Date(Date.now() + Math.min(2 ** attempts * 1000, 300_000)),
      },
    });
    if (attempts >= 8) app.log.warn({ receiptId: receipt.id, attempts }, 'Facebook webhook processing exhausted its retries');
    return true;
  }
  for (const [conversationId, ownerId] of updates) publishFacebookConversationUpdate(app, ownerId, conversationId);
  return true;
}

export function registerFacebookWebhookWorker(app: FastifyInstance) {
  let running: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;
  app.addHook('onReady', async () => {
    timer = setInterval(() => {
      if (running) return;
      running = (async () => {
        for (let count = 0; count < 20 && await processFacebookReceipt(app); count++) {
          // Limit each batch so the worker yields to the API between batches.
        }
      })().catch(() => app.log.warn('Facebook webhook worker could not read or update receipts')).finally(() => {
        running = undefined;
      });
    }, 2000);
    timer.unref();
  });
  app.addHook('preClose', async () => {
    clearInterval(timer);
    await running;
  });
}
