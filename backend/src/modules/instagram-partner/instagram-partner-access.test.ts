import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { authorizePartnerRequest, authorizeStudioRequest, readPartnerGrants } from './instagram-partner-access.js';
import { connectPartnerAccount, generatePartnerConnectUrl } from './instagram-partner.service.js';
import { externalInstagramRoutes, studioInstagramRoutes } from './instagram-partner.routes.js';

vi.mock('./meta-graph.client.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./meta-graph.client.js')>()),
  buildMetaOAuthDialogUrl: (_redirectUri: string, state: string) => `https://example.test/oauth?state=${state}`,
  exchangeOAuthCodeForInstagramAccount: vi.fn().mockRejectedValue(new Error('Exchange reached')),
}));

const key = 'test-key';
const redirectUri = 'https://example.test/callback';
const grants = readPartnerGrants(JSON.stringify([{
  id: 'test', keySha256: createHash('sha256').update(key).digest('hex'),
  tenants: ['mine'], operations: ['read'], redirectUris: [redirectUri],
}]));

function request(tenantId: string, method = 'GET', url = '/api/v1/external/instagram/status') {
  return { headers: { 'x-api-key': key }, method, routeOptions: { url }, query: { tenantId } } as unknown as FastifyRequest;
}

describe('partner credentials', () => {
  it('scopes the key to both the tenant and operation', () => {
    expect(authorizePartnerRequest(request('mine'), grants).id).toBe('partner:test');
    expect(() => authorizePartnerRequest(request('other'), grants)).toThrow();
    expect(() => authorizePartnerRequest(request('mine', 'POST', '/api/v1/external/instagram/rules'), grants)).toThrow();
    expect(() => authorizePartnerRequest(request('mine'), [])).toThrow();
  });

  it('derives Studio access from the actor', () => {
    const input = request('mine');
    input.actor = { userId: 'different', role: 'STORE_OWNER' };
    expect(() => authorizeStudioRequest(input)).toThrow();
    input.actor = { userId: 'mine', role: 'STORE_OWNER' };
    expect(authorizeStudioRequest(input).id).toBe('studio:mine');
  });

  it('isolates the Studio and server credential routes', async () => {
    vi.stubEnv('INSTAGRAM_PARTNER_GRANTS', JSON.stringify(grants));
    const app = Fastify();
    const findUnique = vi.fn().mockResolvedValue(null);
    app.decorate('prisma', { instagramAccount: { findUnique } });
    app.addHook('onRequest', async (req) => {
      if (req.headers.authorization === 'Bearer studio-test') req.actor = { userId: 'mine', role: 'STORE_OWNER' };
    });
    app.register(externalInstagramRoutes, { prefix: '/api/v1' });
    app.register(studioInstagramRoutes, { prefix: '/api/v1' });
    try {
      const external = '/api/v1/external/instagram/status';
      const studio = '/api/v1/studio/instagram/status';
      const keyHeaders = { 'x-api-key': key };
      const studioHeaders = { authorization: 'Bearer studio-test' };
      expect((await app.inject({ url: external + '?tenantId=mine', headers: keyHeaders })).statusCode).toBe(200);
      expect((await app.inject({ url: external + '?tenantId=other', headers: keyHeaders })).statusCode).toBe(403);
      expect((await app.inject({ url: studio + '?tenantId=mine', headers: keyHeaders })).statusCode).toBe(401);
      expect((await app.inject({ url: studio + '?tenantId=mine', headers: studioHeaders })).statusCode).toBe(200);
      expect((await app.inject({ url: studio + '?tenantId=other', headers: studioHeaders })).statusCode).toBe(403);
      expect(findUnique).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
      vi.unstubAllEnvs();
    }
  });
});

it('binds OAuth state to the redirect, tenant and credential and consumes it once', async () => {
  const create = vi.fn();
  const updateMany = vi.fn();
  const app = { prisma: { instagramOAuthState: { create, updateMany } } } as unknown as FastifyInstance;
  const principal = { id: 'partner:test', redirectUris: [redirectUri] };
  const { url } = await generatePartnerConnectUrl(app, 'mine', redirectUri, principal);
  const state = new URL(url).searchParams.get('state')!;
  const storedHash = create.mock.calls[0]?.[0].data.stateHash;
  let consumed = false;
  updateMany.mockImplementation(({ where }) => {
    if (where.stateHash !== storedHash || consumed) return { count: 0 };
    consumed = true;
    return { count: 1 };
  });
  const input = { tenantId: 'mine', code: 'code', state, redirectUri };
  await expect(connectPartnerAccount(app, { ...input, tenantId: 'other' }, principal)).rejects.toMatchObject({ code: 'INVALID_OAUTH_STATE' });
  await expect(connectPartnerAccount(app, input, { ...principal, id: 'partner:other' })).rejects.toMatchObject({ code: 'INVALID_OAUTH_STATE' });
  await expect(connectPartnerAccount(app, { ...input, redirectUri: 'https://other.test' }, principal)).rejects.toMatchObject({ code: 'INVALID_OAUTH_STATE' });
  await expect(connectPartnerAccount(app, input, principal)).rejects.toThrow('Exchange reached');
  await expect(connectPartnerAccount(app, input, principal)).rejects.toMatchObject({ code: 'INVALID_OAUTH_STATE' });
});
