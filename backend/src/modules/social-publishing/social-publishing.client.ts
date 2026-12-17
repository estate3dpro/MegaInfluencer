import { z } from 'zod';
import { config } from '../../config/env.js';
import { AppError } from '../../shared/errors/app-error.js';

const graphVersion = config.metaFacebookGraphVersion || 'v21.0';
const graphBase = `https://graph.facebook.com/${graphVersion}`;

export interface PublishResult {
  providerPostId: string;
  permalink?: string;
}

/**
 * Publishes organic content to a Facebook Page via Graph API v21.0.
 * Requires 'pages_manage_posts' and 'pages_read_engagement' scopes.
 */
export async function publishToFacebookPage(
  pageId: string,
  pageToken: string,
  caption: string,
  mediaUrls: string[] = []
): Promise<PublishResult> {
  const cleanToken = pageToken.trim();

  // If there's an image, publish via /{page-id}/photos
  if (mediaUrls.length > 0 && mediaUrls[0]) {
    const url = new URL(`${graphBase}/${encodeURIComponent(pageId)}/photos`);
    const res = await fetch(url.toString(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        caption,
        url: mediaUrls[0],
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = (data as any)?.error?.message || 'Failed to publish photo to Facebook Page.';
      throw new AppError('FACEBOOK_PUBLISH_FAILED', msg, 502);
    }

    const postId = (data as any).post_id || (data as any).id;
    return {
      providerPostId: String(postId),
      permalink: `https://www.facebook.com/${postId}`,
    };
  }

  // Text/status post via /{page-id}/feed
  const url = new URL(`${graphBase}/${encodeURIComponent(pageId)}/feed`);
  const res = await fetch(url.toString(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cleanToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ message: caption }),
    signal: AbortSignal.timeout(15_000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as any)?.error?.message || 'Failed to publish post to Facebook Page.';
    throw new AppError('FACEBOOK_PUBLISH_FAILED', msg, 502);
  }

  const postId = (data as any).id;
  return {
    providerPostId: String(postId),
    permalink: `https://www.facebook.com/${postId}`,
  };
}

/**
 * Publishes media to an Instagram Business or Creator account using the 2-step Container API.
 * Requires 'instagram_business_content_publish' scope.
 */
export async function publishToInstagramBusiness(
  igUserId: string,
  accessToken: string,
  caption: string,
  imageUrl: string
): Promise<PublishResult> {
  const cleanToken = accessToken.trim();
  if (!imageUrl) {
    throw new AppError('INVALID_MEDIA', 'Instagram publishing requires a public image URL.', 400);
  }

  // Step 1: Create media container
  const containerUrl = new URL(`${graphBase}/${encodeURIComponent(igUserId)}/media`);
  const containerRes = await fetch(containerUrl.toString(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cleanToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      image_url: imageUrl,
      caption,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const containerData = await containerRes.json().catch(() => ({}));
  if (!containerRes.ok) {
    const msg = (containerData as any)?.error?.message || 'Failed to create Instagram media container.';
    throw new AppError('INSTAGRAM_CONTAINER_FAILED', msg, 502);
  }

  const creationId = (containerData as any).id;
  if (!creationId) {
    throw new AppError('INSTAGRAM_CONTAINER_FAILED', 'No creation_id returned from Instagram.', 502);
  }

  // Step 2: Publish media container
  const publishUrl = new URL(`${graphBase}/${encodeURIComponent(igUserId)}/media_publish`);
  const publishRes = await fetch(publishUrl.toString(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cleanToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      creation_id: creationId,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const publishData = await publishRes.json().catch(() => ({}));
  if (!publishRes.ok) {
    const msg = (publishData as any)?.error?.message || 'Failed to publish Instagram media container.';
    throw new AppError('INSTAGRAM_PUBLISH_FAILED', msg, 502);
  }

  const mediaId = (publishData as any).id;

  // Step 3: Fetch media permalink
  let permalink: string | undefined;
  try {
    const mediaInfoUrl = new URL(`${graphBase}/${encodeURIComponent(mediaId)}`);
    mediaInfoUrl.searchParams.set('fields', 'permalink');
    mediaInfoUrl.searchParams.set('access_token', cleanToken);
    const mediaInfoRes = await fetch(mediaInfoUrl.toString(), { signal: AbortSignal.timeout(5_000) });
    if (mediaInfoRes.ok) {
      const infoData = await mediaInfoRes.json();
      permalink = infoData?.permalink;
    }
  } catch {
    // Non-blocking fallback
    permalink = `https://www.instagram.com/p/${mediaId}/`;
  }

  return {
    providerPostId: String(mediaId),
    permalink: permalink || `https://www.instagram.com/p/${mediaId}/`,
  };
}
