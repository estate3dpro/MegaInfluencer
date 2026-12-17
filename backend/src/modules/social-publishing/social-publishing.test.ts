import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAndPublishSocialPost,
  listPublishableAccounts,
  listSocialPosts,
} from './social-publishing.service.js';
import * as publishingClient from './social-publishing.client.js';
import * as cryptoModule from '../instagram/instagram.crypto.js';

describe('Social Content Publishing Service', () => {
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
          { id: testFbAccountId, pageId: 'page_123', pageName: 'My Fashion Brand' },
        ]),
        findFirst: vi.fn().mockResolvedValue({
          id: testFbAccountId,
          pageId: 'page_123',
          pageName: 'My Fashion Brand',
          encryptedToken: 'enc_fb_token',
          status: 'ACTIVE',
        }),
      },
      instagramConnection: {
        findMany: vi.fn().mockResolvedValue([
          { id: testIgConnectionId, instagramUserId: 'ig_user_456', username: 'fashion_creator', displayName: 'Fashion Creator' },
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
      organization: {
        findFirst: vi.fn().mockResolvedValue({ id: 'org_123' }),
      },
      socialPost: {
        create: vi.fn().mockImplementation(({ data }) => ({
          id: 'post_1',
          ...data,
          targets: data.targets.create.map((t: any, idx: number) => ({ id: `target_${idx}`, ...t })),
        })),
        findFirst: vi.fn(),
        update: vi.fn().mockImplementation(({ data }) => ({
          id: 'post_1',
          status: data.status,
          publishedAt: data.publishedAt,
        })),
        findMany: vi.fn().mockResolvedValue([]),
      },
      socialPostTarget: {
        update: vi.fn().mockResolvedValue({}),
      },
    };

    mockApp = {
      prisma: mockPrisma,
    };

    vi.spyOn(cryptoModule, 'decryptToken').mockReturnValue('decrypted_token');
  });

  it('lists publishable Facebook and Instagram accounts', async () => {
    const result = await listPublishableAccounts(mockApp, testUserId);

    expect(result.items.length).toBe(2);
    expect(result.items[0].platform).toBe('FACEBOOK');
    expect(result.items[0].name).toContain('My Fashion Brand');
    expect(result.items[1].platform).toBe('INSTAGRAM');
    expect(result.items[1].name).toContain('@fashion_creator');
  });

  it('creates a social post draft without immediate publishing', async () => {
    const post = await createAndPublishSocialPost(mockApp, testUserId, {
      caption: 'Check out our new autumn collection!',
      targets: [{ platform: 'FACEBOOK', targetAccountId: testFbAccountId }],
      publishImmediately: false,
    });

    expect(post.status).toBe('DRAFT');
    expect(mockPrisma.socialPost.create).toHaveBeenCalled();
  });

  it('publishes immediately to a Facebook Page', async () => {
    vi.spyOn(publishingClient, 'publishToFacebookPage').mockResolvedValue({
      providerPostId: 'fb_post_999',
      permalink: 'https://www.facebook.com/fb_post_999',
    });

    mockPrisma.socialPost.findFirst.mockResolvedValue({
      id: 'post_1',
      caption: 'Live announcement on Facebook!',
      mediaUrls: [],
      targets: [{ id: 'target_0', platform: 'FACEBOOK', targetAccountId: testFbAccountId }],
    });

    const result = await createAndPublishSocialPost(mockApp, testUserId, {
      caption: 'Live announcement on Facebook!',
      targets: [{ platform: 'FACEBOOK', targetAccountId: testFbAccountId }],
      publishImmediately: true,
    });

    expect(publishingClient.publishToFacebookPage).toHaveBeenCalledWith(
      'page_123',
      'decrypted_token',
      'Live announcement on Facebook!',
      []
    );
    expect(mockPrisma.socialPostTarget.update).toHaveBeenCalledWith({
      where: { id: 'target_0' },
      data: {
        status: 'PUBLISHED',
        providerPostId: 'fb_post_999',
        permalink: 'https://www.facebook.com/fb_post_999',
        error: null,
      },
    });
    expect(result.status).toBe('PUBLISHED');
  });

  it('publishes immediately to Instagram Business', async () => {
    vi.spyOn(publishingClient, 'publishToInstagramBusiness').mockResolvedValue({
      providerPostId: 'ig_media_888',
      permalink: 'https://www.instagram.com/p/ig_media_888/',
    });

    mockPrisma.socialPost.findFirst.mockResolvedValue({
      id: 'post_2',
      caption: 'Photo drop on Instagram!',
      mediaUrls: ['https://example.com/photo.jpg'],
      targets: [{ id: 'target_1', platform: 'INSTAGRAM', targetAccountId: testIgConnectionId }],
    });

    const result = await createAndPublishSocialPost(mockApp, testUserId, {
      caption: 'Photo drop on Instagram!',
      mediaUrls: ['https://example.com/photo.jpg'],
      targets: [{ platform: 'INSTAGRAM', targetAccountId: testIgConnectionId }],
      publishImmediately: true,
    });

    expect(publishingClient.publishToInstagramBusiness).toHaveBeenCalledWith(
      'ig_user_456',
      'decrypted_token',
      'Photo drop on Instagram!',
      'https://example.com/photo.jpg'
    );
    expect(mockPrisma.socialPostTarget.update).toHaveBeenCalledWith({
      where: { id: 'target_1' },
      data: {
        status: 'PUBLISHED',
        providerPostId: 'ig_media_888',
        permalink: 'https://www.instagram.com/p/ig_media_888/',
        error: null,
      },
    });
    expect(result.status).toBe('PUBLISHED');
  });

  it('handles target failure gracefully', async () => {
    vi.spyOn(publishingClient, 'publishToFacebookPage').mockRejectedValue(
      new Error('Meta API rate limit reached')
    );

    mockPrisma.socialPost.findFirst.mockResolvedValue({
      id: 'post_3',
      caption: 'Will fail gracefully',
      mediaUrls: [],
      targets: [{ id: 'target_failed', platform: 'FACEBOOK', targetAccountId: testFbAccountId }],
    });

    const result = await createAndPublishSocialPost(mockApp, testUserId, {
      caption: 'Will fail gracefully',
      targets: [{ platform: 'FACEBOOK', targetAccountId: testFbAccountId }],
      publishImmediately: true,
    });

    expect(mockPrisma.socialPostTarget.update).toHaveBeenCalledWith({
      where: { id: 'target_failed' },
      data: {
        status: 'FAILED',
        error: 'Meta API rate limit reached',
      },
    });
    expect(result.status).toBe('FAILED');
  });
});
