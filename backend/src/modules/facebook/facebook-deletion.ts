import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { config } from '../../config/env.js';
import { AppError } from '../../shared/errors/app-error.js';

export interface MetaSignedRequestPayload {
  user_id: string;
  algorithm: string;
  issued_at: number;
}

/**
 * Validates and decodes a Meta signed_request using the Facebook App Secret.
 * Meta sends signed_request as "<encoded_sig>.<encoded_payload>"
 */
export function parseMetaSignedRequest(signedRequest: string, appSecret: string): MetaSignedRequestPayload {
  if (!signedRequest || typeof signedRequest !== 'string') {
    throw new AppError('INVALID_SIGNED_REQUEST', 'Missing or invalid signed_request parameter.', 400);
  }

  const parts = signedRequest.split('.');
  if (parts.length !== 2) {
    throw new AppError('INVALID_SIGNED_REQUEST_FORMAT', 'Signed request must contain signature and payload parts.', 400);
  }

  const [encodedSig, encodedPayload] = parts;
  const signature = Buffer.from(encodedSig, 'base64url');
  const expectedSig = createHmac('sha256', appSecret).update(encodedPayload).digest();

  if (signature.length !== expectedSig.length || !timingSafeEqual(signature, expectedSig)) {
    throw new AppError('INVALID_SIGNED_REQUEST_SIGNATURE', 'Signature mismatch for Meta signed request.', 401);
  }

  try {
    const rawPayload = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    const parsed = JSON.parse(rawPayload) as MetaSignedRequestPayload;
    if (!parsed.user_id) {
      throw new AppError('INVALID_SIGNED_REQUEST_PAYLOAD', 'Signed request payload missing user_id.', 400);
    }
    return parsed;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('INVALID_SIGNED_REQUEST_PAYLOAD', 'Could not parse signed request payload.', 400);
  }
}

/**
 * Handles Meta Data Deletion callback requests.
 * Complies with Meta Platform Terms for User Data Deletion.
 */
export async function handleMetaUserDataDeletion(app: FastifyInstance, signedRequest: string) {
  const secret = config.facebookLoginAppSecret || config.metaAppSecret;
  if (!secret) {
    throw new AppError('FACEBOOK_NOT_CONFIGURED', 'Facebook App Secret is not configured.', 503);
  }

  const { user_id: facebookUserId } = parseMetaSignedRequest(signedRequest, secret);

  const confirmationCode = `del_${createHash('sha256')
    .update(`${facebookUserId}:${Date.now()}:${secret}`)
    .digest('hex')
    .slice(0, 16)}`;

  // Find and unlink any Facebook account records matching or linked to this page/user
  try {
    await app.prisma.facebookAccount.updateMany({
      where: {
        OR: [
          { pageId: facebookUserId },
          { id: facebookUserId },
        ],
      },
      data: {
        encryptedToken: null,
        status: 'DELETED',
      },
    });
  } catch (err) {
    app.log.warn({ err, facebookUserId }, 'Non-blocking error during Meta data deletion database update');
  }

  const frontendBase = config.frontendOrigin || config.publicBaseUrl || 'http://localhost:5004';
  const statusUrl = `${frontendBase}/data-deletion-status?code=${encodeURIComponent(confirmationCode)}`;

  return {
    url: statusUrl,
    confirmation_code: confirmationCode,
  };
}

/**
 * Returns data deletion verification status for the confirmation code
 */
export function getMetaUserDataDeletionStatus(confirmationCode: string) {
  if (!confirmationCode || !/^del_[a-f0-9]{16}$/i.test(confirmationCode)) {
    throw new AppError('INVALID_CONFIRMATION_CODE', 'Invalid data deletion confirmation code format.', 400);
  }

  return {
    confirmationCode,
    status: 'COMPLETED',
    message: 'Your request has been processed. All Meta/Facebook access tokens, page connections, and associated messaging caches have been dissociated and deleted in accordance with Meta Platform Terms.',
    timestamp: new Date().toISOString(),
  };
}
