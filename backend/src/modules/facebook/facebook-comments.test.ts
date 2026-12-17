import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  fetchFacebookPagePosts,
  fetchFacebookPostComments,
  postFacebookCommentReply,
  toggleFacebookCommentHide,
  removeFacebookCommentAction,
  sendFacebookCommentPrivateReplyAction,
} from './facebook-comments.service.js';
import * as facebookClient from './facebook.client.js';
import * as cryptoModule from '../instagram/instagram.crypto.js';

describe('Facebook Comments & Moderation Service', () => {
  const testUserId = 'test_owner_1';
  const testAccountId = 'caccount123';
  const testPageId = '10987654321';
  const testEncryptedToken = 'encrypted_token_abc';
  const testDecryptedToken = 'EAABtestPageToken';

  let mockPrisma: any;
  let mockApp: any;

  beforeEach(() => {
    vi.restoreAllMocks();

    mockPrisma = {
      facebookAccount: {
        findFirst: vi.fn().mockResolvedValue({
          id: testAccountId,
          pageId: testPageId,
          encryptedToken: testEncryptedToken,
          status: 'ACTIVE',
        }),
      },
    };

    mockApp = {
      prisma: mockPrisma,
    };

    vi.spyOn(cryptoModule, 'decryptToken').mockReturnValue(testDecryptedToken);
  });

  it('fetches posts for a connected Facebook Page', async () => {
    const mockPosts = {
      data: [{ id: 'post_1', message: 'Hello Facebook' }],
    };
    vi.spyOn(facebookClient, 'listFacebookPagePosts').mockResolvedValue(mockPosts as any);

    const result = await fetchFacebookPagePosts(mockApp, testUserId, testAccountId, 10);

    expect(mockPrisma.facebookAccount.findFirst).toHaveBeenCalledWith({
      where: { id: testAccountId, organization: { ownerId: testUserId }, status: 'ACTIVE' },
    });
    expect(facebookClient.listFacebookPagePosts).toHaveBeenCalledWith(testPageId, testDecryptedToken, 10);
    expect(result).toEqual(mockPosts);
  });

  it('fetches comments for a specific post', async () => {
    const mockComments = {
      data: [{ id: 'comment_1', message: 'Nice product!', like_count: 2, comment_count: 0, is_hidden: false, created_time: '2026-11-24T10:00:00Z' }],
    };
    vi.spyOn(facebookClient, 'listFacebookPostComments').mockResolvedValue(mockComments as any);

    const result = await fetchFacebookPostComments(mockApp, testUserId, testAccountId, 'post_1', 25);

    expect(facebookClient.listFacebookPostComments).toHaveBeenCalledWith('post_1', testDecryptedToken, 25);
    expect(result).toEqual(mockComments);
  });

  it('posts a public reply to a comment', async () => {
    vi.spyOn(facebookClient, 'replyToFacebookComment').mockResolvedValue({ id: 'reply_comment_2' });

    const result = await postFacebookCommentReply(mockApp, testUserId, testAccountId, 'comment_1', 'Thank you for your comment!');

    expect(facebookClient.replyToFacebookComment).toHaveBeenCalledWith('comment_1', testDecryptedToken, 'Thank you for your comment!');
    expect(result).toEqual({ id: 'reply_comment_2' });
  });

  it('hides or unhides a comment', async () => {
    vi.spyOn(facebookClient, 'hideFacebookComment').mockResolvedValue({ success: true });

    const result = await toggleFacebookCommentHide(mockApp, testUserId, testAccountId, 'comment_1', true);

    expect(facebookClient.hideFacebookComment).toHaveBeenCalledWith('comment_1', testDecryptedToken, true);
    expect(result).toEqual({ success: true });
  });

  it('deletes a comment', async () => {
    vi.spyOn(facebookClient, 'deleteFacebookComment').mockResolvedValue({ success: true });

    const result = await removeFacebookCommentAction(mockApp, testUserId, testAccountId, 'comment_1');

    expect(facebookClient.deleteFacebookComment).toHaveBeenCalledWith('comment_1', testDecryptedToken);
    expect(result).toEqual({ success: true });
  });

  it('sends a private reply (Comment-to-DM) from a comment', async () => {
    vi.spyOn(facebookClient, 'sendFacebookCommentPrivateReply').mockResolvedValue({
      recipient_id: 'user_123',
      message_id: 'm_456',
    });

    const result = await sendFacebookCommentPrivateReplyAction(
      mockApp,
      testUserId,
      testAccountId,
      'comment_1',
      'Here is the link you asked for!'
    );

    expect(facebookClient.sendFacebookCommentPrivateReply).toHaveBeenCalledWith(
      'comment_1',
      testDecryptedToken,
      'Here is the link you asked for!'
    );
    expect(result).toEqual({ recipient_id: 'user_123', message_id: 'm_456' });
  });

  it('rejects request if Facebook Account is not owned by user', async () => {
    mockPrisma.facebookAccount.findFirst.mockResolvedValue(null);

    await expect(fetchFacebookPagePosts(mockApp, testUserId, 'wrong_id')).rejects.toThrow();
  });
});
