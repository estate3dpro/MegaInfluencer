import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function numberFromEnv(name: string, fallback: number): number {
  const value = process.env[name];
  if (!value) return fallback;

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
    throw new Error(`${name} must be a valid port number.`);
  }

  return parsed;
}

function optionalUrl(name: string, fallback?: string): string | undefined {
  const raw = process.env[name]?.trim() || fallback;
  if (!raw) return undefined;

  // Handle accidental comma-separated values (e.g. copied from CLIENT_ORIGIN)
  const value = raw.split(',')[0].trim();
  try {
    return new URL(value).origin;
  } catch {
    throw new Error(`${name} must be an absolute URL.`);
  }
}

function graphVersion(name: string, fallback: string) {
  const value = process.env[name]?.trim() || fallback;
  if (!/^v\d+\.\d+$/.test(value)) throw new Error(`${name} must be a Graph API version such as ${fallback}.`);
  return value;
}

function localWebhookOrigin(): string | undefined {
  if (process.env.SEND_META_WEBHOOKS_TO_LOCAL !== 'true') return undefined;

  const value = process.env.LOCAL_URL?.trim();
  if (!value) throw new Error('LOCAL_URL is required when SEND_META_WEBHOOKS_TO_LOCAL=true.');

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('LOCAL_URL must be a valid HTTPS URL.');
  }

  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('LOCAL_URL must be an HTTPS URL without credentials.');
  }

  const productionOrigin = process.env.PUBLIC_BASE_URL?.trim();
  if (productionOrigin && url.origin === new URL(productionOrigin).origin) {
    throw new Error('LOCAL_URL must not point to the production API.');
  }

  return url.origin;
}

const localOrigin = localWebhookOrigin();

export const config = Object.freeze({
  databaseUrl: required('DATABASE_URL'),
  jwtSecret: required('JWT_SECRET'),
  host: process.env.HOST ?? '0.0.0.0',
  port: numberFromEnv('PORT', 3000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  logLevel: process.env.LOG_LEVEL ?? 'info',
  clientOrigins: (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  storefrontOrigins: (process.env.STOREFRONT_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  frontendOrigin: optionalUrl('FRONTEND_ORIGIN', 'http://localhost:8081'),
  publicBaseUrl: optionalUrl('PUBLIC_BASE_URL'),
  instagramAppId: process.env.INSTAGRAM_APP_ID?.trim(),
  instagramAppSecret: process.env.INSTAGRAM_APP_SECRET?.trim(),
  metaAppId: process.env.META_APP_ID?.trim() || process.env.INSTAGRAM_APP_ID?.trim(),
  metaAppSecret: process.env.META_APP_SECRET?.trim() || process.env.FACEBOOK_APP_SECRET?.trim() || process.env.INSTAGRAM_APP_SECRET?.trim(),
  webhookVerifyToken: process.env.WEBHOOK_VERIFY_TOKEN?.trim(),
  metaInstagramVerifyToken: process.env.META_INSTAGRAM_VERIFY_TOKEN?.trim() || process.env.WEBHOOK_VERIFY_TOKEN?.trim(),
  metaFacebookGraphVersion: graphVersion('META_FACEBOOK_GRAPH_VERSION', 'v21.0'),
  metaInstagramGraphVersion: graphVersion('META_INSTAGRAM_GRAPH_VERSION', 'v23.0'),
  metaPartnerPageScopesEnabled: process.env.META_PARTNER_PAGE_SCOPES_ENABLED === 'true',
  facebookLoginAppId: process.env.FACEBOOK_LOGIN_APP_ID?.trim(),
  facebookLoginAppSecret: process.env.FACEBOOK_LOGIN_APP_SECRET?.trim(),
  facebookLoginConfigId: process.env.FACEBOOK_LOGIN_CONFIG_ID?.trim(),
  facebookWebhookVerifyToken: process.env.FACEBOOK_WEBHOOK_VERIFY_TOKEN?.trim(),
  instagramStudioRedirectUris: (process.env.INSTAGRAM_STUDIO_REDIRECT_URIS ?? '').split(',').map((url) => url.trim()).filter(Boolean),
  instagramSimulatorsEnabled: process.env.INSTAGRAM_SIMULATORS_ENABLED === 'true' && process.env.NODE_ENV !== 'production',
  encryptionKey: process.env.ENCRYPTION_KEY?.trim(),
  shopifyAppSecret: process.env.SHOPIFY_APP_SECRET?.trim(),
  shopifyBridgeWebhookSecret: process.env.SHOPIFY_BRIDGE_WEBHOOK_SECRET?.trim(),
  localWebhookOrigin: localOrigin,
  localWebhookUrl: localOrigin ? `${localOrigin}/webhooks/instagram` : undefined,
});
