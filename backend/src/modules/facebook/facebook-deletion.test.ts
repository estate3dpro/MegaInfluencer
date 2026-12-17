import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  parseMetaSignedRequest,
  getMetaUserDataDeletionStatus,
} from './facebook-deletion.js';

describe('Meta User Data Deletion Callback', () => {
  const testSecret = '0123456789abcdef0123456789abcdef';

  function createSignedRequest(payload: object, secret: string) {
    const jsonStr = JSON.stringify(payload);
    const encodedPayload = Buffer.from(jsonStr, 'utf8').toString('base64url');
    const signature = createHmac('sha256', secret).update(encodedPayload).digest('base64url');
    return `${signature}.${encodedPayload}`;
  }

  it('correctly parses a valid Meta signed_request', () => {
    const payload = {
      user_id: '100092837465',
      algorithm: 'HMAC-SHA256',
      issued_at: Math.floor(Date.now() / 1000),
    };

    const signedRequest = createSignedRequest(payload, testSecret);
    const parsed = parseMetaSignedRequest(signedRequest, testSecret);

    expect(parsed.user_id).toBe('100092837465');
  });

  it('rejects signed_request with tampered signature', () => {
    const payload = {
      user_id: '100092837465',
      algorithm: 'HMAC-SHA256',
      issued_at: Math.floor(Date.now() / 1000),
    };

    const signedRequest = createSignedRequest(payload, 'wrong_secret_key_123456789012');
    expect(() => parseMetaSignedRequest(signedRequest, testSecret)).toThrow();
  });

  it('rejects malformed signed_request formats', () => {
    expect(() => parseMetaSignedRequest('invalid-no-dot', testSecret)).toThrow();
    expect(() => parseMetaSignedRequest('', testSecret)).toThrow();
  });

  it('returns valid status details for confirmation code', () => {
    const validCode = 'del_0123456789abcdef';
    const status = getMetaUserDataDeletionStatus(validCode);

    expect(status.status).toBe('COMPLETED');
    expect(status.confirmationCode).toBe(validCode);
    expect(status.message).toContain('Meta Platform Terms');
  });

  it('rejects invalid confirmation code format', () => {
    expect(() => getMetaUserDataDeletionStatus('bad_code')).toThrow();
  });
});
