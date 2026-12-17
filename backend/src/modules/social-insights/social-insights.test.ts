import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getFacebookInsights,
  getInstagramInsights,
  getInstagramMediaInsightsAction,
  listInsightAccounts,
} from './social-insights.service.js';
import * as insightsClient from './social-insights.client.js';
import * as cryptoModule from '../instagram/instagram.crypto.js';

describe('Social Insights Service', () => {
  const testUserId = 'test_owner_1';
  const testFbAccountId = 'fb_acc_1';
  const testIgConnectionId = 'ig_conn_1';

  let mockPrisma: any;
  let mockApp: any;

  beforeEach(() => {
    vi.restoreAllMocks();

    mockPrisma = {
      facebookAccount: {
        findMany: vi.fn().mockResolvedValue([
          { id: testFbAccountId, pageId: 'page_123', pageName: 'My Brand Page' },
        ]),
        findFirst: vi.fn().mockResolvedValue({
          id: testFbAccountId,
          pageId: 'page_123',
          pageName: 'My Brand Page',
          encryptedToken: 'enc_fb_token',
          status: 'ACTIVE',
        }),
      },
      instagramConnection: {
        findMany: vi.fn().mockResolvedValue([
          { id: testIgConnectionId, instagramUserId: 'ig_user_456', username: 'fashion_creator', displayName: 'Creator' },
        ]),
        findFirst: vi.fn().mockResolvedValue({
          id: testIgConnectionId,
          instagramUserId: 'ig_user_456',
          username: 'fashion_creator',
          encryptedAccessToken: 'enc_ig_token',
          status: 'ACTIVE',
        }),
      },
      instagramAccount: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      socialInsightSnapshot: {
        createMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
    };

    mockApp = {
      prisma: mockPrisma,
    };

    vi.spyOn(cryptoModule, 'decryptToken').mockReturnValue('decrypted_token');
  });

  it('lists accounts available for insights', async () => {
    const result = await listInsightAccounts(mockApp, testUserId);
    expect(result.items.length).toBe(2);
    expect(result.items[0].platform).toBe('FACEBOOK');
    expect(result.items[1].platform).toBe('INSTAGRAM');
  });

  it('fetches native Facebook Page insights', async () => {
    const mockResult: insightsClient.AccountInsightsResult = {
      platform: 'FACEBOOK',
      targetId: 'page_123',
      metrics: [
        { name: 'page_impressions', value: 450, period: 'day', isAvailable: true },
        { name: 'page_post_engagements', value: 85, period: 'day', isAvailable: true },
      ],
    };
    vi.spyOn(insightsClient, 'fetchFacebookPageInsights').mockResolvedValue(mockResult);

    const result = await getFacebookInsights(mockApp, testUserId, testFbAccountId, 'day');

    expect(insightsClient.fetchFacebookPageInsights).toHaveBeenCalledWith('page_123', 'decrypted_token', 'day');
    expect(result.metrics.length).toBe(2);
    expect(result.metrics[0].value).toBe(450);
  });

  it('fetches native Instagram Business insights with unavailable metrics handled gracefully', async () => {
    const mockResult: insightsClient.AccountInsightsResult = {
      platform: 'INSTAGRAM',
      targetId: 'ig_user_456',
      metrics: [
        { name: 'impressions', value: 120, period: 'day', isAvailable: true },
        {
          name: 'reach',
          value: null,
          period: 'day',
          isAvailable: false,
          unavailableReason: 'Meta requires at least 100 followers to display reach.',
        },
      ],
    };
    vi.spyOn(insightsClient, 'fetchInstagramAccountInsights').mockResolvedValue(mockResult);

    const result = await getInstagramInsights(mockApp, testUserId, testIgConnectionId, 'day');

    expect(result.metrics[1].isAvailable).toBe(false);
    expect(result.metrics[1].value).toBeNull();
    expect(result.metrics[1].unavailableReason).toContain('100 followers');
  });

  it('fetches Instagram Media item insights', async () => {
    const mockMediaResult: insightsClient.AccountInsightsResult = {
      platform: 'INSTAGRAM',
      targetId: 'media_999',
      metrics: [
        { name: 'reach', value: 310, period: 'lifetime', isAvailable: true },
        { name: 'saved', value: 14, period: 'lifetime', isAvailable: true },
      ],
    };
    vi.spyOn(insightsClient, 'fetchInstagramMediaInsights').mockResolvedValue(mockMediaResult);

    const result = await getInstagramMediaInsightsAction(
      mockApp,
      testUserId,
      testIgConnectionId,
      'media_999'
    );

    expect(insightsClient.fetchInstagramMediaInsights).toHaveBeenCalledWith('media_999', 'decrypted_token');
    expect(result.metrics[0].value).toBe(310);
  });

  it('rejects access to Facebook account not owned by user', async () => {
    mockPrisma.facebookAccount.findFirst.mockResolvedValue(null);

    await expect(getFacebookInsights(mockApp, testUserId, 'wrong_id')).rejects.toThrow();
  });
});
