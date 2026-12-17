import { z } from 'zod';
import { config } from '../../config/env.js';
import { AppError } from '../../shared/errors/app-error.js';

const version = config.metaFacebookGraphVersion;
const graph = `https://graph.facebook.com/${version}`;
const pageSchema = z.object({
  id: z.string(), name: z.string(), access_token: z.string().min(1), tasks: z.array(z.string()).default([]),
});
export const facebookPageScopes = [
  'pages_show_list',
  'pages_manage_metadata',
  'pages_messaging',
  'pages_read_engagement',
  'pages_read_user_content',
  'pages_manage_engagement',
  'pages_manage_posts',
  'read_insights',
];

function credentials() {
  const { facebookLoginAppId: id, facebookLoginAppSecret: secret, publicBaseUrl } = config;
  if (!id || !secret || !publicBaseUrl || !config.frontendOrigin) {
    throw new AppError('FACEBOOK_NOT_CONFIGURED', 'Facebook Login has not been configured.', 503);
  }
  return { id, secret, redirectUri: `${publicBaseUrl}/api/v1/facebook/callback`, frontendOrigin: config.frontendOrigin };
}

async function graphRequest<T>(path: string, schema: z.ZodType<T>, options: { token?: string; params?: URLSearchParams; method?: 'POST' | 'DELETE'; body?: object } = {}) {
  const url = new URL(`${graph}/${path}`);
  if (options.params) url.search = options.params.toString();
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers: {
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new AppError('FACEBOOK_UNAVAILABLE', 'Facebook could not be reached.', 502);
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = z.object({ error: z.object({ code: z.number() }) }).safeParse(payload);
    const code = error.success ? error.data.error.code : undefined;
    if (code === 190) throw new AppError('FACEBOOK_RECONNECT_REQUIRED', 'Facebook authorization has expired. Reconnect the Page.', 409);
    if (code === 10 || code === 200) throw new AppError('FACEBOOK_PERMISSION_REQUIRED', 'Facebook denied this Page operation.', 403);
    if (response.status === 429 || code === 4 || code === 17 || code === 32 || code === 613) {
      throw new AppError('FACEBOOK_RATE_LIMITED', 'Facebook has rate-limited the request.', 429);
    }
    throw new AppError('FACEBOOK_GRAPH_ERROR', 'Facebook rejected the requested operation.', 502);
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new AppError('FACEBOOK_INVALID_RESPONSE', 'Facebook returned an unexpected response.', 502);
  return parsed.data;
}

export async function sendFacebookReply(pageId: string, token: string, recipientId: string, text: string) {
  return graphRequest(`${encodeURIComponent(pageId)}/messages`, z.object({ message_id: z.string().min(1) }), {
    method: 'POST', token,
    body: { messaging_type: 'RESPONSE', recipient: { id: recipientId }, message: { text } },
  });
}

export function facebookConsentUrl(state: string) {
  const { id, redirectUri } = credentials();
  const url = new URL(`https://www.facebook.com/${version}/dialog/oauth`);
  url.search = new URLSearchParams({
    client_id: id, redirect_uri: redirectUri, state, response_type: 'code',
    ...(config.facebookLoginConfigId
      ? { config_id: config.facebookLoginConfigId }
      : { scope: facebookPageScopes.join(',') }),
  }).toString();
  return url.toString();
}

export function facebookStudioReturnUrl() {
  return new URL('/store-admin/integrations', credentials().frontendOrigin);
}

export async function exchangeFacebookCode(code: string) {
  const { id, secret, redirectUri } = credentials();
  const tokenSchema = z.object({ access_token: z.string().min(1) });
  const short = await graphRequest('oauth/access_token', tokenSchema, {
    params: new URLSearchParams({ client_id: id, client_secret: secret, redirect_uri: redirectUri, code }),
  });
  const long = await graphRequest('oauth/access_token', tokenSchema, {
    params: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token }),
  });
  return long.access_token;
}

export async function listGrantedFacebookScopes(token: string) {
  const response = await graphRequest('me/permissions', z.object({
    data: z.array(z.object({ permission: z.string(), status: z.string() })),
  }), { token });
  return response.data.filter(({ status }) => status === 'granted').map(({ permission }) => permission);
}

export async function listManagedFacebookPages(token: string) {
  const result: z.infer<typeof pageSchema>[] = [];
  const seen = new Set<string>();
  let after: string | undefined;
  do {
    const page = await graphRequest('me/accounts', z.object({
      data: z.array(pageSchema),
      paging: z.object({ next: z.string().optional(), cursors: z.object({ after: z.string().optional() }).optional() }).optional(),
    }), { token, params: new URLSearchParams({ fields: 'id,name,access_token,tasks', limit: '100', ...(after ? { after } : {}) }) });
    result.push(...page.data);
    after = page.paging?.next ? page.paging.cursors?.after : undefined;
    if (after && (seen.has(after) || seen.size >= 49)) {
      throw new AppError('FACEBOOK_PAGE_LIMIT', 'The managed Pages list could not be completed.', 502);
    }
    if (after) seen.add(after);
  } while (after);
  return result;
}

export async function subscribeFacebookPage(pageId: string, token: string) {
  const path = `${encodeURIComponent(pageId)}/subscribed_apps`;
  const { id: appId } = credentials();
  const subscriptions = await graphRequest(path, z.object({
    data: z.array(z.object({ id: z.string(), subscribed_fields: z.array(z.string()).default([]) })),
  }), { token, params: new URLSearchParams({ fields: 'id,subscribed_fields', limit: '100' }) });
  const current = subscriptions.data.find(({ id }) => id === appId)?.subscribed_fields ?? [];
  const fields = [...new Set([...current, 'messages', 'message_echoes', 'feed'])];
  if (fields.length === current.length) return;
  await graphRequest(path, z.object({ success: z.literal(true) }), {
    token, method: 'POST', params: new URLSearchParams({ subscribed_fields: fields.join(',') }),
  });
}

export const facebookPostItemSchema = z.object({
  id: z.string(),
  message: z.string().optional(),
  created_time: z.string().optional(),
  permalink_url: z.string().optional(),
});

export const facebookCommentItemSchema = z.object({
  id: z.string(),
  message: z.string(),
  created_time: z.string(),
  from: z.object({ id: z.string(), name: z.string() }).optional(),
  like_count: z.number().default(0),
  comment_count: z.number().default(0),
  is_hidden: z.boolean().default(false),
  can_comment: z.boolean().optional(),
  can_remove: z.boolean().optional(),
  can_hide: z.boolean().optional(),
  parent: z.object({ id: z.string() }).optional(),
});

export async function listFacebookPagePosts(pageId: string, token: string, limit = 20) {
  return graphRequest(`${encodeURIComponent(pageId)}/posts`, z.object({
    data: z.array(facebookPostItemSchema),
    paging: z.object({ next: z.string().optional(), previous: z.string().optional() }).optional(),
  }), {
    token,
    params: new URLSearchParams({ fields: 'id,message,created_time,permalink_url', limit: String(limit) }),
  });
}

export async function listFacebookPostComments(postId: string, token: string, limit = 50) {
  return graphRequest(`${encodeURIComponent(postId)}/comments`, z.object({
    data: z.array(facebookCommentItemSchema),
    paging: z.object({ next: z.string().optional(), previous: z.string().optional() }).optional(),
  }), {
    token,
    params: new URLSearchParams({
      fields: 'id,message,created_time,from,like_count,comment_count,is_hidden,can_comment,can_remove,can_hide,parent',
      limit: String(limit),
      order: 'reverse_chronological',
    }),
  });
}

export async function replyToFacebookComment(commentId: string, token: string, message: string) {
  return graphRequest(`${encodeURIComponent(commentId)}/comments`, z.object({ id: z.string() }), {
    token,
    method: 'POST',
    body: { message },
  });
}

export async function hideFacebookComment(commentId: string, token: string, isHidden: boolean) {
  return graphRequest(encodeURIComponent(commentId), z.object({ success: z.boolean() }), {
    token,
    method: 'POST',
    body: { is_hidden: isHidden },
  });
}

export async function deleteFacebookComment(commentId: string, token: string) {
  return graphRequest(encodeURIComponent(commentId), z.object({ success: z.boolean() }), {
    token,
    method: 'DELETE',
  });
}

export async function sendFacebookCommentPrivateReply(commentId: string, token: string, message: string) {
  return graphRequest(`${encodeURIComponent(commentId)}/private_replies`, z.object({
    id: z.string().optional(),
    recipient_id: z.string().optional(),
    message_id: z.string().optional(),
    success: z.boolean().optional(),
  }), {
    token,
    method: 'POST',
    body: { message },
  });
}
