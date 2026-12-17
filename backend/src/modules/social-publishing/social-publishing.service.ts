import type { FastifyInstance } from 'fastify';
import { AppError } from '../../shared/errors/app-error.js';
import { decryptToken } from '../instagram/instagram.crypto.js';
import { publishToFacebookPage, publishToInstagramBusiness } from './social-publishing.client.js';

export interface CreatePostInput {
  caption: string;
  mediaUrls?: string[];
  mediaType?: 'IMAGE' | 'VIDEO';
  targets: Array<{
    platform: 'FACEBOOK' | 'INSTAGRAM';
    targetAccountId: string;
  }>;
  publishImmediately?: boolean;
}

export async function listPublishableAccounts(app: FastifyInstance, actorId: string) {
  const [facebookAccounts, instagramConnections, instagramPartnerAccounts] = await Promise.all([
    app.prisma.facebookAccount.findMany({
      where: { organization: { ownerId: actorId }, status: 'ACTIVE' },
      select: { id: true, pageId: true, pageName: true },
    }),
    app.prisma.instagramConnection.findMany({
      where: { influencerId: actorId, status: 'ACTIVE' },
      select: { id: true, instagramUserId: true, username: true, displayName: true },
    }),
    app.prisma.instagramAccount.findMany({
      where: { isActive: true },
      select: { id: true, instagramBusinessAccountId: true, username: true },
    }),
  ]);

  const items = [
    ...facebookAccounts.map((fb) => ({
      id: fb.id,
      platform: 'FACEBOOK' as const,
      name: `${fb.pageName} (Facebook Page)`,
      identifier: fb.pageId,
    })),
    ...instagramConnections.map((ig) => ({
      id: ig.id,
      platform: 'INSTAGRAM' as const,
      name: `@${ig.username} (Instagram Creator)`,
      identifier: ig.instagramUserId,
    })),
    ...instagramPartnerAccounts.map((ig) => ({
      id: ig.id,
      platform: 'INSTAGRAM' as const,
      name: `@${ig.username} (Instagram Business)`,
      identifier: ig.instagramBusinessAccountId,
    })),
  ];

  return { items };
}

export async function createAndPublishSocialPost(
  app: FastifyInstance,
  actorId: string,
  input: CreatePostInput
) {
  if (!input.caption?.trim()) {
    throw new AppError('CAPTION_REQUIRED', 'Caption is required for social posts.', 400);
  }
  if (!input.targets || input.targets.length === 0) {
    throw new AppError('TARGET_REQUIRED', 'At least one target account must be selected.', 400);
  }

  // Find user's organization if store owner
  const org = await app.prisma.organization.findFirst({
    where: { ownerId: actorId },
    select: { id: true },
  });

  const post = await app.prisma.socialPost.create({
    data: {
      organizationId: org?.id,
      influencerId: actorId,
      caption: input.caption.trim(),
      mediaUrls: input.mediaUrls || [],
      mediaType: input.mediaType || 'IMAGE',
      status: input.publishImmediately ? 'PUBLISHING' : 'DRAFT',
      targets: {
        create: input.targets.map((t) => ({
          platform: t.platform,
          targetAccountId: t.targetAccountId,
          status: 'PENDING',
        })),
      },
    },
    include: { targets: true },
  });

  if (!input.publishImmediately) {
    return post;
  }

  return executePostPublishing(app, actorId, post.id);
}

export async function executePostPublishing(
  app: FastifyInstance,
  actorId: string,
  postId: string
) {
  const post = await app.prisma.socialPost.findFirst({
    where: {
      id: postId,
      OR: [
        { influencerId: actorId },
        { organization: { ownerId: actorId } },
      ],
    },
    include: { targets: true },
  });

  if (!post) {
    throw new AppError('POST_NOT_FOUND', 'Social post draft not found.', 404);
  }

  let anySuccess = false;
  let anyFailure = false;

  for (const target of post.targets) {
    try {
      if (target.platform === 'FACEBOOK') {
        const account = await app.prisma.facebookAccount.findFirst({
          where: { id: target.targetAccountId, status: 'ACTIVE' },
        });
        if (!account || !account.encryptedToken) {
          throw new AppError('ACCOUNT_NOT_AVAILABLE', 'Facebook Page is not connected or active.', 400);
        }

        const token = decryptToken(account.encryptedToken);
        const result = await publishToFacebookPage(
          account.pageId,
          token,
          post.caption,
          post.mediaUrls
        );

        await app.prisma.socialPostTarget.update({
          where: { id: target.id },
          data: {
            status: 'PUBLISHED',
            providerPostId: result.providerPostId,
            permalink: result.permalink,
            error: null,
          },
        });
        anySuccess = true;
      } else if (target.platform === 'INSTAGRAM') {
        // Find connection or partner account
        const connection = await app.prisma.instagramConnection.findFirst({
          where: { id: target.targetAccountId, status: 'ACTIVE' },
        });
        const partner = !connection
          ? await app.prisma.instagramAccount.findFirst({
              where: { id: target.targetAccountId, isActive: true },
            })
          : null;

        if (!connection && !partner) {
          throw new AppError('ACCOUNT_NOT_AVAILABLE', 'Instagram account not found or inactive.', 400);
        }

        const token = connection
          ? decryptToken(connection.encryptedAccessToken)
          : decryptToken((partner as any).accessToken);
        const igUserId = connection ? connection.instagramUserId : (partner as any).instagramBusinessAccountId;

        const imageUrl = post.mediaUrls[0];
        if (!imageUrl) {
          throw new AppError('IMAGE_REQUIRED', 'Instagram publishing requires a public image URL.', 400);
        }

        const result = await publishToInstagramBusiness(
          igUserId,
          token,
          post.caption,
          imageUrl
        );

        await app.prisma.socialPostTarget.update({
          where: { id: target.id },
          data: {
            status: 'PUBLISHED',
            providerPostId: result.providerPostId,
            permalink: result.permalink,
            error: null,
          },
        });
        anySuccess = true;
      }
    } catch (err: any) {
      anyFailure = true;
      await app.prisma.socialPostTarget.update({
        where: { id: target.id },
        data: {
          status: 'FAILED',
          error: err.message || 'Publishing operation failed.',
        },
      });
    }
  }

  const finalStatus = anySuccess && !anyFailure ? 'PUBLISHED' : anySuccess && anyFailure ? 'PARTIAL' : 'FAILED';

  return app.prisma.socialPost.update({
    where: { id: post.id },
    data: {
      status: finalStatus,
      publishedAt: anySuccess ? new Date() : null,
    },
    include: { targets: true },
  });
}

export async function listSocialPosts(app: FastifyInstance, actorId: string) {
  const items = await app.prisma.socialPost.findMany({
    where: {
      OR: [
        { influencerId: actorId },
        { organization: { ownerId: actorId } },
      ],
    },
    include: { targets: true },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });

  return { items };
}
