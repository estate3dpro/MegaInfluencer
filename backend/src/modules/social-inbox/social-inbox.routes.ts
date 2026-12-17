import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireRole, type AuthenticatedActor } from '../../shared/auth/authorization.js';
import { AppError } from '../../shared/errors/app-error.js';
import { parseOrThrow } from '../../shared/validation/pagination.js';
import { instagramInboxScope } from '../instagram-direct-inbox/instagram-direct-inbox.service.js';

type Actor = AuthenticatedActor & { role: 'INFLUENCER' | 'STORE_OWNER' };
const channel = z.enum(['instagram', 'facebook']);
const params = z.object({ channel, id: z.string().cuid() });
const edits = z.object({
  contactName: z.string().trim().max(120).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
  resolved: z.boolean().optional(),
  assignedToSelf: z.boolean().optional(),
  read: z.literal(true).optional(),
});

function actorFor(request: FastifyRequest) {
  return requireRole(request, ['INFLUENCER', 'STORE_OWNER']) as Actor;
}

export const socialInboxRoutes: FastifyPluginAsync = async (app) => {
  async function authorizeThread(actor: Actor, { channel, id }: z.infer<typeof params>) {
    const thread = channel === 'instagram'
      ? await app.prisma.instagramDirectConversation.findFirst({
          where: { id, AND: [await instagramInboxScope(app, actor)] }, select: { id: true },
        })
      : actor.role === 'STORE_OWNER'
        ? await app.prisma.facebookConversation.findFirst({
          where: { id, account: { organization: { ownerId: actor.userId } } }, select: { id: true },
        })
        : null;
    if (!thread) throw new AppError('SOCIAL_THREAD_NOT_FOUND', 'Conversation not found.', 404);
  }

  function workspaceKey(ownerId: string, thread: z.infer<typeof params>) {
    return thread.channel === 'instagram'
      ? { ownerId_instagramConversationId: { ownerId, instagramConversationId: thread.id } }
      : { ownerId_facebookConversationId: { ownerId, facebookConversationId: thread.id } };
  }

  function workspaceCreate(ownerId: string, thread: z.infer<typeof params>) {
    return {
      ownerId, tags: [],
      ...(thread.channel === 'instagram' ? { instagramConversationId: thread.id } : { facebookConversationId: thread.id }),
    };
  }

  app.get('/social-inbox/threads', async (request) => {
    const actor = actorFor(request);
    const { search, filter, status, before, beforeId } = parseOrThrow(z.object({
      search: z.string().trim().max(100).default(''),
      filter: z.enum(['all', 'instagram', 'facebook']).default('all'),
      status: z.enum(['all', 'open', 'resolved', 'mine']).default('all'),
      before: z.iso.datetime().optional(),
      beforeId: z.string().cuid().optional(),
    }), request.query);
    const ownerId = actor.userId;
    const cursor = before && beforeId ? { OR: [
      { lastMessageAt: { lt: new Date(before) } }, { lastMessageAt: new Date(before), id: { lt: beforeId } },
    ] } : {};
    const caseFilter = status === 'open' ? { workspaces: { none: { ownerId, resolved: true } } }
      : status === 'resolved' ? { workspaces: { some: { ownerId, resolved: true } } }
      : status === 'mine' ? { workspaces: { some: { ownerId, assignedToSelf: true } } }
      : {};
    const caseSearch = { workspaces: { some: { ownerId, OR: [
      { contactName: { contains: search, mode: 'insensitive' as const } }, { tags: { has: search.toLowerCase() } },
    ] } } };
    const workspaceSelect = { where: { ownerId }, select: { contactName: true, resolved: true, assignedToSelf: true, lastReadAt: true } };
    const window = { take: 31, orderBy: [{ lastMessageAt: 'desc' as const }, { id: 'desc' as const }] };
    const [instagram, facebook] = await Promise.all([
      filter === 'facebook' ? [] : app.prisma.instagramDirectConversation.findMany({
        ...window,
        where: { AND: [await instagramInboxScope(app, actor), cursor, caseFilter, ...(search ? [{ OR: [
          { participantUsername: { contains: search, mode: 'insensitive' as const } },
          { instagramParticipantId: { contains: search } },
          { messages: { some: { messageText: { contains: search, mode: 'insensitive' as const } } } }, caseSearch,
        ] }] : [])] },
        select: { id: true, participantUsername: true, instagramParticipantId: true, lastMessageAt: true, workspaces: workspaceSelect,
          messages: { where: { direction: 'INBOUND' }, orderBy: { sentAt: 'desc' }, take: 1, select: { createdAt: true } } },
      }),
      actor.role !== 'STORE_OWNER' || filter === 'instagram' ? [] : app.prisma.facebookConversation.findMany({
        ...window,
        where: { AND: [{ account: { organization: { ownerId } } }, cursor, caseFilter, ...(search ? [{ OR: [
          { participantId: { contains: search } },
          { account: { pageName: { contains: search, mode: 'insensitive' as const } } },
          { messages: { some: { text: { contains: search, mode: 'insensitive' as const } } } }, caseSearch,
        ] }] : [])] },
        select: { id: true, participantId: true, lastMessageAt: true, workspaces: workspaceSelect,
          messages: { where: { direction: 'INBOUND' }, orderBy: { sentAt: 'desc' }, take: 1, select: { sentAt: true } } },
      }),
    ]);
    const result = [
      ...instagram.map((row) => ({ ...row, channel: 'instagram' as const, name: row.participantUsername ?? row.instagramParticipantId, inboundAt: row.messages[0]?.createdAt })),
      ...facebook.map((row) => ({ ...row, channel: 'facebook' as const, name: row.participantId, inboundAt: row.messages[0]?.sentAt })),
    ].sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime() || (a.id < b.id ? 1 : -1));
    return {
      items: result.slice(0, 30).map(({ id, channel, name, lastMessageAt, workspaces: [metadata], inboundAt }) => ({
        id, channel, name: metadata?.contactName || name, lastMessageAt,
        resolved: metadata?.resolved ?? false, assignedToSelf: metadata?.assignedToSelf ?? false,
        unread: Boolean(inboundAt && (!metadata?.lastReadAt || inboundAt > metadata.lastReadAt)),
      })),
      hasMore: result.length > 30,
    };
  });

  app.get('/social-inbox/threads/:channel/:id', async (request) => {
    const actor = actorFor(request);
    const thread = parseOrThrow(params, request.params);
    await authorizeThread(actor, thread);
    const data = await app.prisma.socialThreadWorkspace.findUnique({
      where: workspaceKey(actor.userId, thread),
      select: { contactName: true, tags: true, resolved: true, assignedToSelf: true, lastReadAt: true,
        notes: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50, select: { id: true, text: true, createdAt: true } } },
    });
    return { workspace: data ?? { contactName: null, tags: [], resolved: false, assignedToSelf: false, lastReadAt: null, notes: [] } };
  });

  app.patch('/social-inbox/threads/:channel/:id', async (request) => {
    const actor = actorFor(request);
    const thread = parseOrThrow(params, request.params);
    const { read, tags, ...changes } = parseOrThrow(edits, request.body);
    await authorizeThread(actor, thread);
    const update = { ...changes, ...(tags ? { tags: [...new Set(tags.map((tag) => tag.toLowerCase()))] } : {}), ...(read ? { lastReadAt: new Date() } : {}) };
    await app.prisma.socialThreadWorkspace.upsert({
      where: workspaceKey(actor.userId, thread),
      create: { ...workspaceCreate(actor.userId, thread), ...update },
      update,
    });
    return { saved: true };
  });

  app.post('/social-inbox/threads/:channel/:id/notes', async (request, reply) => {
    const actor = actorFor(request);
    const thread = parseOrThrow(params, request.params);
    const { text } = parseOrThrow(z.object({ text: z.string().trim().min(1).max(2000) }), request.body);
    await authorizeThread(actor, thread);
    await app.prisma.socialThreadWorkspace.upsert({
      where: workspaceKey(actor.userId, thread),
      create: { ...workspaceCreate(actor.userId, thread), notes: { create: { text } } },
      update: { notes: { create: { text } } },
    });
    return reply.code(201).send({ saved: true });
  });

  app.get('/social-inbox/saved-replies', async (request) => {
    const actor = actorFor(request);
    return { items: await app.prisma.socialSavedReply.findMany({
      where: { ownerId: actor.userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100,
      select: { id: true, title: true, text: true },
    }) };
  });

  app.post('/social-inbox/saved-replies', async (request, reply) => {
    const actor = actorFor(request);
    const data = parseOrThrow(z.object({ title: z.string().trim().min(1).max(80), text: z.string().trim().min(1).max(1000) }), request.body);
    const item = await app.prisma.socialSavedReply.create({
      data: { ...data, ownerId: actor.userId }, select: { id: true, title: true, text: true },
    });
    return reply.code(201).send({ item });
  });

  app.delete('/social-inbox/saved-replies/:id', async (request, reply) => {
    const actor = actorFor(request);
    const { id } = parseOrThrow(z.object({ id: z.string().cuid() }), request.params);
    const result = await app.prisma.socialSavedReply.deleteMany({ where: { id, ownerId: actor.userId } });
    if (!result.count) throw new AppError('SOCIAL_REPLY_NOT_FOUND', 'Saved reply not found.', 404);
    return reply.code(204).send();
  });
};
