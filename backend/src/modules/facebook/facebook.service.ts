import type { FastifyInstance } from 'fastify';
import { AppError, ForbiddenError } from '../../shared/errors/app-error.js';
import { createOpaqueToken, decryptToken, encryptToken, hashOpaqueToken } from '../instagram/instagram.crypto.js';
import {
  exchangeFacebookCode, facebookConsentUrl, facebookPageScopes, listGrantedFacebookScopes,
  listManagedFacebookPages, subscribeFacebookPage,
} from './facebook.client.js';

const lifetime = 10 * 60_000;
const connectionLease = 60_000;
const publicAccount = {
  id: true, organizationId: true, pageId: true, pageName: true, scopes: true, status: true, updatedAt: true,
} as const;

function invalidState() {
  return new AppError('FACEBOOK_INVALID_STATE', 'The Facebook connection request expired or was already used.', 400);
}

export async function startFacebookConnection(app: FastifyInstance, actorId: string, organizationId: string) {
  const organization = await app.prisma.organization.findFirst({
    where: { id: organizationId, ownerId: actorId }, select: { id: true },
  });
  if (!organization) throw new ForbiddenError();
  const state = createOpaqueToken();
  const url = facebookConsentUrl(state);
  const now = new Date();
  await app.prisma.facebookOAuthState.deleteMany({ where: { actorId, expiresAt: { lte: now } } });
  await app.prisma.facebookOAuthState.create({
    data: { actorId, organizationId, stateHash: hashOpaqueToken(state), expiresAt: new Date(now.getTime() + lifetime) },
  });
  return { url };
}

export async function finishFacebookConsent(app: FastifyInstance, state: string, code?: string) {
  const now = new Date();
  const record = await app.prisma.facebookOAuthState.findFirst({
    where: { stateHash: hashOpaqueToken(state), consumedAt: null, expiresAt: { gt: now } },
    include: { organization: { select: { ownerId: true, owner: { select: { role: true, status: true } } } } },
  });
  if (!record || record.organization.ownerId !== record.actorId ||
      record.organization.owner.role !== 'STORE_OWNER' || record.organization.owner.status !== 'ACTIVE') throw invalidState();
  const consumed = await app.prisma.facebookOAuthState.updateMany({
    where: { id: record.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now },
  });
  if (consumed.count !== 1) throw invalidState();
  if (!code) throw new AppError('FACEBOOK_CONSENT_DECLINED', 'Facebook authorization was declined.', 400);
  const token = await exchangeFacebookCode(code);
  const selection = createOpaqueToken();
  await app.prisma.facebookOAuthState.update({
    where: { id: record.id },
    data: { selectionHash: hashOpaqueToken(selection), encryptedUserToken: encryptToken(token), expiresAt: new Date(Date.now() + lifetime) },
  });
  return selection;
}

async function readSelection(app: FastifyInstance, actorId: string, selection: string) {
  const record = await app.prisma.facebookOAuthState.findFirst({
    where: {
      actorId, selectionHash: hashOpaqueToken(selection), expiresAt: { gt: new Date() },
      organization: { ownerId: actorId },
    },
  });
  if (!record?.encryptedUserToken) throw invalidState();
  return { record, token: decryptToken(record.encryptedUserToken) };
}

export async function getFacebookPages(app: FastifyInstance, actorId: string, selection: string) {
  const { token } = await readSelection(app, actorId, selection);
  const pages = await listManagedFacebookPages(token);
  return { items: pages.map(({ id, name }) => ({ id, name })) };
}

export async function connectFacebookPage(app: FastifyInstance, actorId: string, selection: string, pageId: string) {
  const { record, token } = await readSelection(app, actorId, selection);
  const [scopes, pages] = await Promise.all([listGrantedFacebookScopes(token), listManagedFacebookPages(token)]);
  if (!facebookPageScopes.every((scope) => scopes.includes(scope))) {
    throw new AppError('FACEBOOK_PERMISSION_REQUIRED', 'Grant the required Facebook Page permissions and reconnect.', 403);
  }
  const page = pages.find(({ id }) => id === pageId);
  if (!page) throw new ForbiddenError();
  const encryptedToken = encryptToken(page.access_token);
  const lockTime = new Date();
  const account = await app.prisma.$transaction(async (tx) => {
    const selected = await tx.facebookOAuthState.updateMany({
      where: { id: record.id, selectionHash: hashOpaqueToken(selection), expiresAt: { gt: new Date() }, organization: { ownerId: actorId } },
      data: { selectionHash: null, encryptedUserToken: null },
    });
    if (selected.count !== 1) throw invalidState();
    const account = await tx.facebookAccount.upsert({
      where: { pageId },
      create: { organizationId: record.organizationId, pageId, pageName: page.name, scopes: [], status: 'DISCONNECTED' },
      update: {},
    });
    if (account.organizationId !== record.organizationId) throw new ForbiddenError();
    if (account.status === 'CONNECTING' && account.updatedAt.getTime() > lockTime.getTime() - connectionLease) {
      throw new AppError('FACEBOOK_CONNECT_BUSY', 'A connection attempt is already in progress for this Page.', 409);
    }
    const locked = await tx.facebookAccount.updateMany({
      where: { id: account.id, updatedAt: account.updatedAt },
      data: { status: 'CONNECTING', updatedAt: lockTime },
    });
    if (locked.count !== 1) throw new AppError('FACEBOOK_CONNECT_BUSY', 'A connection attempt is already in progress for this Page.', 409);
    return account;
  });
  try {
    await subscribeFacebookPage(pageId, page.access_token);
  } catch (error) {
    await app.prisma.facebookAccount.updateMany({
      where: { id: account.id, status: 'CONNECTING', updatedAt: lockTime },
      data: { status: account.encryptedToken ? 'ACTIVE' : 'ERROR' },
    });
    throw error;
  }
  return app.prisma.facebookAccount.update({
    where: { id: account.id, status: 'CONNECTING', updatedAt: lockTime },
    data: { pageName: page.name, scopes, encryptedToken, status: 'ACTIVE' },
    select: publicAccount,
  });
}

export async function listFacebookAccounts(app: FastifyInstance, actorId: string) {
  const [items, organizations] = await Promise.all([
    app.prisma.facebookAccount.findMany({ where: { organization: { ownerId: actorId } }, select: publicAccount, orderBy: { updatedAt: 'desc' } }),
    app.prisma.organization.findMany({ where: { ownerId: actorId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  return { items, organizations };
}

export async function disconnectFacebookPage(app: FastifyInstance, actorId: string, id: string) {
  const account = await app.prisma.facebookAccount.findFirst({ where: { id, organization: { ownerId: actorId } } });
  if (!account) throw new AppError('FACEBOOK_ACCOUNT_NOT_FOUND', 'Facebook Page not found.', 404);
  // Meta subscriptions are app-wide for a Page and can also serve existing Instagram flows.
  const updated = await app.prisma.facebookAccount.updateMany({
    where: {
      id: account.id, updatedAt: account.updatedAt, organization: { ownerId: actorId },
      OR: [{ status: { not: 'CONNECTING' } }, { updatedAt: { lte: new Date(Date.now() - connectionLease) } }],
    },
    data: { status: 'DISCONNECTED', encryptedToken: null, scopes: [] },
  });
  if (updated.count !== 1) throw new AppError('FACEBOOK_CONNECT_BUSY', 'A connection attempt is already in progress for this Page.', 409);
}
