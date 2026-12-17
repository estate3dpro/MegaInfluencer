# MegaInfluencer developer onboarding

MegaInfluencer helps Shopify merchants work with creators and reward customer referrals. Merchants connect a store, sync its catalog, run campaigns, and review attributed orders. Creators apply to campaigns, promote assigned products, and use Instagram automations to send followers tracked links. Customers shop through Shopify and can participate in a merchant's referral and rewards program.

## Applications in this repository

| Directory | Purpose | Where to start |
| --- | --- | --- |
| [backend](backend/) | Fastify 5 and TypeScript API. Owns authentication, business rules, webhook handling, and PostgreSQL persistence through Prisma. | [Server entry point](backend/src/server.ts), [app assembly](backend/src/app.ts), [route registration](backend/src/routes/index.ts), [Prisma schema](backend/prisma/schema.prisma) |
| [frontend](frontend/) | React 19 and TanStack Start app for platform admins, merchants, and creators. Uses TanStack Router and Query. | [File-based routes](frontend/src/routes/), [feature modules](frontend/src/features/), [frontend instructions](frontend/AGENTS.md) |
| [customer-portal](customer-portal/) | Separate React and Vite app for customer referrals, points, tiers, milestones, and rewards. | [Portal entry point](customer-portal/src/App.tsx) |
| [megachatxprasadam](megachatxprasadam/) | Shopify CLI and React Router app. Connects Shopify shops, provides bridge endpoints, and forwards Shopify events to the core API. | [Shopify app routes](megachatxprasadam/app/routes/), [webhook forwarder](megachatxprasadam/app/routes/webhooks.forward.jsx), [bridge README](megachatxprasadam/README.md) |
| [megainfluencer](megainfluencer/) | Next.js 16 public marketing site. | [App Router source](megainfluencer/src/app/), [package scripts](megainfluencer/package.json) |

The main web app and customer portal call the core API. Shopify owns storefront checkout, while Meta delivers Instagram comments and messages to the API. The API owns MegaInfluencer's campaign, attribution, commission, and rewards records.

## Run locally

Use a supported Node.js version that satisfies the package scripts for the apps you plan to run. Each app has its own package manifest. Start with the API and main web app. Use a local PostgreSQL database and development credentials.

### Core API

From the repository root in PowerShell:

```powershell
Set-Location backend
Copy-Item .env.example .env
```

Create a local PostgreSQL database and edit `backend/.env`. Set `DATABASE_URL` and a high-entropy `JWT_SECRET`. Set `CLIENT_ORIGIN` to the actual browser origins of the local apps you run, as a comma-separated list. Set `FRONTEND_ORIGIN` to the main web app's origin for API-generated redirects and URLs that use it.

```powershell
npm ci
npm run prisma:generate
npm run prisma:migrate
npm run dev
```

The API defaults to port 3000. Both `GET /health` and `GET /ready` query PostgreSQL. Run the following in another terminal:

```powershell
Invoke-RestMethod http://localhost:3000/health
```

For a local platform admin, set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally `ADMIN_NAME` in the backend environment, then run `npm run admin:bootstrap` from `backend/`. Public registration supports store-owner and influencer accounts.

### Main web app

From the repository root in a new terminal:

```powershell
Set-Location frontend
Copy-Item .env.example .env
npm ci
npm run dev
```

The example sets `VITE_API_BASE_URL=http://localhost:3000/api/v1`. Use the URL printed by Vite and make sure it matches your API origin settings. You can sign in with the local admin account or register a store owner or creator to explore their dashboards.

### Other apps and provider setup

| App or integration | Local setup |
| --- | --- |
| Customer portal | From `customer-portal/`, run `npm ci` and `npm run dev`. Vite is configured for port 5174. The portal defaults to the API at `http://localhost:3000` and supports `VITE_API_BASE_URL`. |
| Shopify bridge | From `megachatxprasadam/`, install dependencies and run `npm run dev` with a Shopify development store and linked app configuration. Follow the bridge README and its `.env.example`. Keep the bridge webhook URL and shared secret aligned with the receiving API. |
| Marketing site | From `megainfluencer/`, run `npm ci` and `npm run dev -- --port 3001` if the API is already using port 3000. |
| Instagram | Use a development Meta app and test account. Configure the app credentials, token encryption key, webhook verification settings, and registered callback URLs. Provider callbacks need a publicly reachable HTTPS URL. Check [backend configuration](backend/src/config/env.ts) alongside [the env example](backend/.env.example) for the settings each integration uses. |

Set up provider credentials when testing an end-to-end Shopify or Instagram workflow. Use the route files to match each registered callback and webhook path to the app configuration.

## Core workflows

### Store setup and creator campaigns

1. A merchant workspace is represented by an `Organization`. Shopify catalog records become `ShopifyProduct` and `ShopifyCollection` rows.
2. A store owner creates and publishes a campaign. Compensation can be fixed, barter, commission, or hybrid.
3. Creators apply through the influencer portal. The merchant reviews applications and accepted creators receive campaign assignments. Store and product assignments determine what a creator can promote.
4. Campaign payouts and barter sample fulfillment have their own records. Sales commissions live in the affiliate commission ledger.

Start in [campaigns](backend/src/modules/campaigns/), [store](backend/src/modules/store/), and [product assignments](backend/src/modules/product-assignments/).

### Instagram comment automation and inboxes

1. Creator OAuth stores a connection in `InstagramConnection`. The external MegaChat partner integration stores tenant-linked accounts in `InstagramAccount`.
2. A comment or DM reaches the appropriate webhook route. The handler resolves the account and checks for duplicate events.
3. A matching creator automation can send a private reply with a tracked link. Partner rules can send both a public reply and a DM. Delivery logs help explain which actions ran and whether Meta accepted them.
4. Manual comment replies and direct messages have separate inbox modules. Direct conversations track the messaging window, and individual messages track delivery state.

Start in [creator Instagram](backend/src/modules/instagram/), [partner Instagram](backend/src/modules/instagram-partner/), [automations](backend/src/modules/instagram-automations/), [comment inbox](backend/src/modules/instagram-inbox/), and [direct inbox](backend/src/modules/instagram-direct-inbox/).

### Affiliate click, order attribution, and commission

1. A merchant or creator creates a tracked link. The redirect handler records the click and sends the shopper to the storefront with tracking information.
2. Shopify reports order events through the bridge. The API uses order evidence such as an affiliate link, creator code, or discount code to resolve attribution.
3. `ShopifyOrder` stores attribution state and evidence. `OrderAttributionAudit` records locks and changes. Follow the attribution service when evaluating reassignment or replay behavior.
4. Commission rules can apply store-wide, only to assigned products, only when an assigned product is present, or at different rates for assigned and other items. `AffiliateCommission` records the calculated amount and its lifecycle.

Start in [affiliate links](backend/src/modules/affiliate-links/), [creator attribution](backend/src/modules/affiliate-links/creator-attribution.service.ts), and [commission calculation](backend/src/modules/store/commission-calculator.ts).

In the influencer portal, open **Instagram Automation → New automation**, choose a connected post and an assigned storefront product, then set a keyword and preview the reply. A product rule creates a dedicated affiliate link. Use `{productLink}` to place the URL in the DM, or let the editor append it. Configure an HTTPS `PUBLIC_BASE_URL` for the API tracking redirect. After a real eligible test comment, follow the delivered link and complete a test checkout to verify the rule's recorded sends, clicks, attributed orders, and commission.

### Customer referrals and rewards

1. Merchants set referral rules, offers, milestones, and reward items in store settings.
2. Customers share referral links or QR codes. Eligible purchases contribute to rewards according to the store's program.
3. Customers view progress and redeem eligible rewards through the customer portal. Profiles and claim records hold the points, tier, and redemption state.

Start in [customer API](backend/src/modules/customer/), [store referral settings](backend/src/modules/store/referral-settings.routes.ts), and the [customer portal](customer-portal/).

## API entry points

| Path | Purpose |
| --- | --- |
| `GET /health`, `GET /ready` | API and database checks |
| `/api/v1/auth/*` | Identity and session endpoints, including the Instagram OAuth callback |
| `/api/v1/store/*`, `/api/v1/influencer/*`, `/api/v1/admin/*`, `/api/v1/customer/*` | Role-specific application endpoints |
| `/api/v1/campaigns` | Campaign workflows |
| `GET /r/:slug`, `GET /api/v1/r/:slug` | Affiliate tracking redirects |
| `POST /webhooks/shopify/orders` | Shopify order ingestion |
| `GET/POST /api/webhooks/instagram`, `GET/POST /webhooks/instagram` | Shared Meta webhook verification and delivery for creator and partner accounts |
| `GET /api/v1/instagram-direct-inbox` | Search and paginate authorized DM conversations |
| `GET/POST /api/v1/instagram-direct-inbox/:conversationId/messages` | Read paginated history or send a text reply within the dashboard reply window |
| `WS /api/v1/instagram-direct-inbox/socket` | Authenticated live inbox updates. Deploy the API with WebSocket upgrades enabled and the dashboard origin allowed. The current publisher runs in one API process. |
| `/api/v1/external/instagram/*` | External partner API for accounts, rules, analytics, and messaging |
| `/api/v1/studio/instagram/*` | JWT-authenticated Instagram Studio for a store owner or admin's own connected account |

Use the [route registry](backend/src/routes/index.ts) and each module's route file to confirm methods, prefixes, authorization, and payloads before changing a client or provider configuration.

### Instagram Studio and MegaChat credentials

Before deploying the partner access change, configure `INSTAGRAM_PARTNER_GRANTS` on the API and coordinate the credential rollout with MegaChat. Each JSON entry contains an `id`, the hexadecimal SHA-256 digest of a high-entropy key in `keySha256`, exact `tenants`, permitted `operations`, and, for OAuth, exact `redirectUris`. Operations are `read`, `connect`, `rules:write`, `messages:send`, and `simulate`. The caller sends the original key in `x-api-key`. Existing keys can be transitioned by configuring their digests during an overlap window, then removing old grants after the client has switched keys. Replace the previously browser-distributed default key with a new secret.

The Instagram partner connect URL returns OAuth state in the authorization URL. MegaChat must return that state together with the code, tenant ID, and exact redirect URI to `connect-account`. The state is single-use and expires after ten minutes. Browser Studio requests use the signed-in user's JWT and their own user ID. Configure exact Studio callback URLs through `INSTAGRAM_STUDIO_REDIRECT_URIS` if using the Studio connect-URL endpoint.

For UAT, configure a disposable `TEST_DATABASE_URL`, eligible Meta app-role accounts, approved callback URLs, and a partner credential limited to the UAT tenant. Verify that a second tenant is denied, OAuth state rejects a replay, a real inbound DM can be answered within its reply window, and a Page token for another account is rejected. Simulators require `INSTAGRAM_SIMULATORS_ENABLED=true` and a non-production API environment. Human Agent sends are disabled pending separate feature approval.

## Data and authorization

### Facebook Pages UAT

Configure an eligible Meta app-role account and a Facebook Page in an isolated HTTPS environment. Set `FACEBOOK_LOGIN_APP_ID`, `FACEBOOK_LOGIN_APP_SECRET`, `FACEBOOK_WEBHOOK_VERIFY_TOKEN`, `PUBLIC_BASE_URL`, `FRONTEND_ORIGIN`, and `ENCRYPTION_KEY`. For Facebook Login for Business, use a User access token configuration and set `FACEBOOK_LOGIN_CONFIG_ID`. Apply the checked-in migrations to the disposable database. Register the exact callback `/api/v1/facebook/callback` under the API origin and configure the Page webhook at `/api/webhooks/facebook`. Enable `messages` and `message_echoes` at the app level before testing a Page subscription. Coordinate any callback change to a Meta app already used by production integrations.

Sign in as a store owner, open **Integrations → Facebook Pages**, select a workspace, continue with Facebook, and choose a Page returned by Meta. Verify the connection shows **Connected**, and verify that a second store cannot connect the same Page. Test a denied consent, a replayed callback, and a disconnected Page. Disconnect clears the local Page token and stops collecting new receipts for that Page. Meta Page subscriptions can be shared with a pre-existing integration and are left in place.

Open **Store Admin → Social Inbox → Messenger**. From an eligible account, send the Page a message and an attachment. Check that the thread appears, that replaying delivery does not increase its unread count, and that an outbound reply appears both in MegaInfluencer and in the native Messenger client. After the response window closes, confirm the API rejects replies. The Facebook worker starts in the API process when a Facebook Login app secret is configured. After eight failed attempts, inspect the receipt marked `FAILED` before replaying it. The WebSocket publisher is process-local, so cross-instance live updates still require shared pub/sub.

| Area | Models to read first |
| --- | --- |
| Identity and tenancy | `User`, `AuthSession`, `Organization`, `InfluencerProfile`, `CustomerProfile` |
| Catalog and access | `ShopifyProduct`, `ShopifyCollection`, `StoreInfluencerAssignment`, `ProductInfluencerAssignment` |
| Campaigns | `Campaign`, `CampaignApplication`, `CampaignAssignment`, `CampaignPayout`, `BarterSampleFulfillment` |
| Sales | `AffiliateLink`, `AffiliateLinkClick`, `ShopifyOrder`, `OrderAttributionAudit`, `AffiliateCommission`, `DiscountCode` |
| Instagram | `InstagramConnection`, `InstagramAccount`, `InstagramWebhookDelivery`, `InstagramAutomationDelivery`, `InstagramCommentLog`, `InstagramDirectConversation`, `InstagramDirectMessage` |
| Customer rewards | `StoreReferralConfig`, `StoreReferralOffer`, `StoreRewardItem`, `StoreReferralMilestone`, `CustomerRewardClaim`, `CustomerMilestoneClaim` |

The API uses JWT authentication, stored session records, and role and organization checks. Trace access rules through [the auth plugin](backend/src/plugins/auth.ts) and [shared authorization helpers](backend/src/shared/auth/). When changing a tenant-scoped query, verify ownership in the API using authenticated context.

Instagram credentials are stored encrypted. The [token diagnostic script](backend/src/scripts/get-token.ts) prints decrypted tokens to stdout. Use connection status, webhook logs, and delivery records for routine troubleshooting. Keep provider credentials and raw tokens out of issue reports and shared logs.

## Develop and troubleshoot

- **Trace a UI change.** Start with the page under `frontend/src/routes/`, follow its feature imports to the API client, then find the server handler in the matching backend module. Check the Prisma schema when changing stored fields.
- **Check an authorization failure.** Verify the current session, account role, and organization or assignment tied to the record. Check the request origin and CORS settings for browser-only failures.
- **Check a missing Instagram reply.** Confirm the connection and account ID, identify which webhook path received the event, then inspect rule matching and delivery status. For manual DMs, also check the conversation's messaging window.
- **Check a missing commission.** Follow the click, the Shopify order event, the stored attribution evidence, and the applicable commission mode. Review the audit and commission records before running reconciliation.
- **Check changes locally.** From `backend/`, run `npm run typecheck` and `npm test`. Use a disposable PostgreSQL database via `TEST_DATABASE_URL` for database integration tests. From `frontend/`, run `npm run lint` and `npm run build`. Build the customer portal or other app from its own directory when changing it. For webhook and financial changes, verify that repeated deliveries preserve consistent results.
- **Handle schema changes with Prisma migrations.** Create migrations against a development database with `npx prisma migrate dev --name <change>`. Apply checked-in migrations through `npm run prisma:migrate`, which runs `prisma migrate deploy`.

## Further reading

- [System analysis and file inventory](SYSTEM_ANALYSIS.md)
- [Campaign creation specification](Docs/Campaign_Creation_Specification.md)
- [Influencer storefront specification](Docs/Influencer_Storefront_Specification.md)
- [Feature checklist](Docs/CHECKLIST.md)

This guide describes the checked-out code and local setup. Confirm deployment URLs, provider app registrations, and environment credentials with the team before connecting to a shared environment.
