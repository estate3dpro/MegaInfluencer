import { createRequire } from 'node:module';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { config } from '../../config/env.js';
import { resolveAccessActor } from '../../plugins/auth.js';

type InboxSocket = {
  once(event: 'message', listener: (data: Buffer, binary: boolean) => void): void;
  once(event: 'close' | 'error', listener: () => void): void;
  on(event: 'pong', listener: () => void): void;
  send(data: string): void;
  ping(): void;
  close(code: number): void;
  terminate(): void;
  readyState: number;
  bufferedAmount: number;
};

const { WebSocketServer } = createRequire(import.meta.url)('ws') as {
  WebSocketServer: new (options: { noServer: boolean; maxPayload: number }) => {
    handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer, callback: (client: InboxSocket) => void): void;
    close(): void;
  };
};
const clientsByApp = new WeakMap<FastifyInstance, Map<InboxSocket, { userId: string; role: string }>>();
const socketPath = '/api/v1/instagram-direct-inbox/socket';

function originAllowed(origin: string | undefined) {
  if (!origin) return false;
  if ([config.frontendOrigin, ...config.clientOrigins].includes(origin)) return true;
  return config.nodeEnv === 'development' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

export function registerInstagramInboxSocket(app: FastifyInstance) {
  const server = new WebSocketServer({ noServer: true, maxPayload: 8192 });
  const clients = new Map<InboxSocket, { userId: string; role: string }>();
  const connections = new Map<InboxSocket, boolean>();
  clientsByApp.set(app, clients);

  const upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (request.url !== socketPath) {
      if (app.server.listenerCount('upgrade') === 1) socket.destroy();
      return;
    }
    if (!originAllowed(request.headers.origin)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    server.handleUpgrade(request, socket, head, (client) => {
      connections.set(client, true);
      const authTimeout = setTimeout(() => client.close(4401), 5000);
      const reauthenticate = setTimeout(() => client.close(4000), 15 * 60_000);
      client.on('pong', () => connections.set(client, true));
      client.once('error', () => client.terminate());
      client.once('close', () => {
        clearTimeout(authTimeout);
        clearTimeout(reauthenticate);
        connections.delete(client);
        clients.delete(client);
      });
      client.once('message', (data, binary) => {
        void (async () => {
          try {
            if (binary) throw new Error('Invalid authentication frame');
            const frame = JSON.parse(data.toString()) as { type?: string; token?: string };
            if (frame.type !== 'authenticate' || typeof frame.token !== 'string') throw new Error('Missing credentials');
            const actor = await resolveAccessActor(app, app.jwt.verify<{ sub: string; type?: string }>(frame.token));
            if (actor.role !== 'INFLUENCER' && actor.role !== 'STORE_OWNER') {
              client.close(4403);
              return;
            }
            if (client.readyState !== 1) return;
            clearTimeout(authTimeout);
            clients.set(client, actor);
            client.send(JSON.stringify({ type: 'ready' }));
          } catch {
            client.close(4401);
          }
        })();
      });
    });
  };
  app.server.on('upgrade', upgrade);
  const heartbeat = setInterval(() => {
    for (const [client, alive] of connections) {
      if (!alive) client.terminate();
      else if (client.readyState === 1) {
        connections.set(client, false);
        client.ping();
      }
    }
  }, 30_000);
  heartbeat.unref();
  app.addHook('preClose', async () => {
    clearInterval(heartbeat);
    app.server.off('upgrade', upgrade);
    for (const client of connections.keys()) client.terminate();
    server.close();
  });
}

export function publishInstagramConversationUpdate(app: FastifyInstance, ownerId: string, conversationId: string) {
  const clients = clientsByApp.get(app);
  if (!clients?.size) return;
  const payload = JSON.stringify({ type: 'instagram:conversation-updated', conversationId });
  const send = (client: InboxSocket) => {
    if (client.readyState === 1 && client.bufferedAmount < 65_536) client.send(payload);
  };
  const stores = new Map<InboxSocket, string>();
  for (const [client, actor] of clients) {
    if (actor.role === 'INFLUENCER' && actor.userId === ownerId) send(client);
    if (actor.role === 'STORE_OWNER') stores.set(client, actor.userId);
  }
  if (!stores.size) return;
  void app.prisma.storeInfluencerAssignment.findMany({
    where: { influencerId: ownerId, organization: { ownerId: { in: [...new Set(stores.values())] } } },
    select: { organization: { select: { ownerId: true } } },
  }).then((assignments) => {
    const recipients = new Set(assignments.map(({ organization }) => organization.ownerId));
    for (const [client, userId] of stores) if (recipients.has(userId)) send(client);
  }).catch(() => app.log.warn('Could not notify store Instagram inboxes'));
}

export function publishFacebookConversationUpdate(app: FastifyInstance, ownerId: string, conversationId: string) {
  const payload = JSON.stringify({ type: 'facebook:conversation-updated', conversationId });
  for (const [client, actor] of clientsByApp.get(app) ?? []) {
    if (actor.role === 'STORE_OWNER' && actor.userId === ownerId && client.readyState === 1 && client.bufferedAmount < 65_536) {
      client.send(payload);
    }
  }
}
