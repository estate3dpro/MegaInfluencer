import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { config } from '../../config/env.js';
import { requireRole } from '../../shared/auth/authorization.js';
import { AppError, ForbiddenError } from '../../shared/errors/app-error.js';

const grantSchema = z.array(z.object({
  id: z.string().min(1),
  keySha256: z.string().regex(/^[a-f0-9]{64}$/i),
  tenants: z.array(z.string().min(1)).min(1),
  operations: z.array(z.enum(['read', 'connect', 'rules:write', 'messages:send', 'simulate'])).min(1),
  redirectUris: z.array(z.url()).default([]),
})).superRefine((grants, ctx) => {
  if (new Set(grants.map(({ id }) => id)).size !== grants.length ||
      new Set(grants.map(({ keySha256 }) => keySha256.toLowerCase())).size !== grants.length) {
    ctx.addIssue({ code: 'custom', message: 'Credential IDs and key digests must be unique.' });
  }
});
type Grant = z.infer<typeof grantSchema>[number];

export function readPartnerGrants(raw: string | undefined): Grant[] {
  if (!raw?.trim()) return [];
  try {
    return grantSchema.parse(JSON.parse(raw));
  } catch {
    throw new Error('INSTAGRAM_PARTNER_GRANTS must contain valid partner credential grants.');
  }
}

export function authorizePartnerRequest(request: FastifyRequest, grants: Grant[]) {
  const key = request.headers['x-api-key'];
  if (typeof key !== 'string' || !key) throw new AppError('UNAUTHORIZED', 'Missing x-api-key header.', 401);
  const digest = createHash('sha256').update(key).digest();
  const grant = grants.find((candidate) => timingSafeEqual(digest, Buffer.from(candidate.keySha256, 'hex')));
  if (!grant) throw new AppError('UNAUTHORIZED', 'Invalid x-api-key header.', 401);
  const query = request.query as { tenantId?: unknown } | undefined;
  const body = request.body as { tenantId?: unknown } | undefined;
  const tenantIds = [query?.tenantId, body?.tenantId].filter((value) => value !== undefined);
  if (!tenantIds.length || tenantIds.some((value) => typeof value !== 'string' || !value.trim())) {
    throw new AppError('TENANT_ID_REQUIRED', 'A tenantId is required.', 400);
  }
  if (tenantIds.some((value) => !grant.tenants.includes(value as string))) throw new ForbiddenError();
  const route = request.routeOptions.url;
  if (!route) throw new ForbiddenError();
  const operation = route.includes('/simulate/') ? 'simulate'
    : route.endsWith('/connect-url') || route.endsWith('/connect-account') ? 'connect'
    : request.method === 'GET' ? 'read'
    : route.includes('/rules') ? 'rules:write'
    : 'messages:send';
  if (!grant.operations.includes(operation)) throw new ForbiddenError();
  return { id: `partner:${grant.id}`, redirectUris: grant.redirectUris };
}

export function authorizeStudioRequest(request: FastifyRequest) {
  const actor = requireRole(request, ['ADMIN', 'STORE_OWNER']);
  const query = request.query as { tenantId?: unknown } | undefined;
  const body = request.body as { tenantId?: unknown } | undefined;
  for (const value of [query?.tenantId, body?.tenantId]) {
    if (value !== undefined && value !== actor.userId) throw new ForbiddenError();
  }
  return { id: `studio:${actor.userId}`, redirectUris: config.instagramStudioRedirectUris };
}
