import type { FastifyInstance } from 'fastify';
import { AppError } from '../../shared/errors/app-error.js';
import { decryptToken } from '../instagram/instagram.crypto.js';
import {
  deleteFacebookComment,
  hideFacebookComment,
  listFacebookPagePosts,
  listFacebookPostComments,
  replyToFacebookComment,
  sendFacebookCommentPrivateReply,
} from './facebook.client.js';

async function getAuthorizedPageToken(app: FastifyInstance, actorId: string, accountId: string) {
  const account = await app.prisma.facebookAccount.findFirst({
    where: { id: accountId, organization: { ownerId: actorId }, status: 'ACTIVE' },
  });
  if (!account || !account.encryptedToken) {
    throw new AppError('FACEBOOK_ACCOUNT_NOT_FOUND', 'Active Facebook Page account not found.', 404);
  }
  const token = decryptToken(account.encryptedToken);
  return { account, token };
}

export async function fetchFacebookPagePosts(
  app: FastifyInstance,
  actorId: string,
  accountId: string,
  limit = 20
) {
  const { account, token } = await getAuthorizedPageToken(app, actorId, accountId);
  return listFacebookPagePosts(account.pageId, token, limit);
}

export async function fetchFacebookPostComments(
  app: FastifyInstance,
  actorId: string,
  accountId: string,
  postId: string,
  limit = 50
) {
  const { token } = await getAuthorizedPageToken(app, actorId, accountId);
  return listFacebookPostComments(postId, token, limit);
}

export async function postFacebookCommentReply(
  app: FastifyInstance,
  actorId: string,
  accountId: string,
  commentId: string,
  message: string
) {
  const { token } = await getAuthorizedPageToken(app, actorId, accountId);
  return replyToFacebookComment(commentId, token, message);
}

export async function toggleFacebookCommentHide(
  app: FastifyInstance,
  actorId: string,
  accountId: string,
  commentId: string,
  isHidden: boolean
) {
  const { token } = await getAuthorizedPageToken(app, actorId, accountId);
  return hideFacebookComment(commentId, token, isHidden);
}

export async function removeFacebookCommentAction(
  app: FastifyInstance,
  actorId: string,
  accountId: string,
  commentId: string
) {
  const { token } = await getAuthorizedPageToken(app, actorId, accountId);
  return deleteFacebookComment(commentId, token);
}

export async function sendFacebookCommentPrivateReplyAction(
  app: FastifyInstance,
  actorId: string,
  accountId: string,
  commentId: string,
  message: string
) {
  const { token } = await getAuthorizedPageToken(app, actorId, accountId);
  return sendFacebookCommentPrivateReply(commentId, token, message);
}
