# Meta App Review Permission Matrix

This document maps all **15 Meta permissions** (5 existing approved + 10 proposed) for the MegaInfluencer platform, outlining the user-facing feature, Graph API endpoints, required token type, and UAT test navigation paths.

---

## 1. Summary Overview

- **App ID**: `28109191625353893` (App Name: `MegaInfluencer` / `Auto_DM-IG`)
- **Meta Graph API Version**: `v21.0`
- **Authentication Providers**:
  - **Facebook Login for Business**: Manages Facebook Pages and Page Messenger.
  - **Instagram Login**: Manages creator profiles, Instagram Messaging, and Instagram comments.
- **Review Mode**: Standard Access testing for Developer/Tester accounts prior to Advanced Access request.

---

## 2. Permission Matrix (15 Total)

| # | Permission Name | Family | User-Facing Feature | Graph API Endpoints Used | Token Type | Required Account Type | UAT Navigation Path |
|---|---|---|---|---|---|---|---|
| **1** | `instagram_basic` | Instagram | Profile handle, avatar, and media display in Creator Portal. | `GET /{ig_user_id}?fields=id,username,profile_picture_url` | Instagram User Token | Instagram Creator/Business | `/influencer/profile` |
| **2** | `instagram_business_basic` | Instagram | Professional business identity and linked Page resolution. | `GET /{ig_business_id}?fields=name,username` | Instagram User Token | Instagram Business | `/influencer/dashboard` |
| **3** | `instagram_manage_messages` | Instagram | Creator 2-way DM chat inbox and real-time customer messaging. | `POST /{ig_user_id}/messages`<br>`GET /{thread_id}/messages` | Instagram User Token | Instagram Creator | `/influencer/instagram-chat` |
| **4** | `instagram_business_manage_messages` | Instagram | Business-tier two-way DM inbox & Comment-to-DM link delivery. | `POST /{ig_business_id}/messages`<br>`GET /me/conversations` | Page Access Token | Instagram Business | `/influencer/instagram-chat` |
| **5** | `instagram_business_manage_comments` | Instagram | Comment-to-DM automation and manual comment moderation. | `GET /{media_id}/comments`<br>`POST /{comment_id}/replies` | Page Access Token | Instagram Business | `/influencer/instagram-automation` |
| **6** | `pages_show_list` | Facebook | Discovers and lists Facebook Pages owned by the business during OAuth. | `GET /me/accounts?fields=id,name,access_token,tasks` | User Access Token | Facebook Page Admin | `/store-admin/integrations` |
| **7** | `pages_messaging` | Facebook | Store Owner Facebook Messenger unified inbox & outbound replies. | `POST /{page_id}/messages`<br>`GET /{page_id}/conversations` | Page Access Token | Facebook Page Admin | `/store-admin/instagram-chat` (Messenger tab) |
| **8** | `pages_manage_metadata` | Facebook | Subscribing connected Pages to real-time Messenger & feed webhooks. | `POST /{page_id}/subscribed_apps` | Page Access Token | Facebook Page Admin | `/store-admin/integrations` (Connect Page) |
| **9** | `pages_read_engagement` | Facebook | Reading Page post metadata, comment counts, and reactions. | `GET /{page_id}/posts?fields=id,message,created_time,permalink_url` | Page Access Token | Facebook Page Admin | `/store-admin/facebook-comments` |
| **10** | `pages_read_user_content` | Facebook | Reading customer comment text on Page posts for support & moderation. | `GET /{post_id}/comments?fields=id,message,created_time,from` | Page Access Token | Facebook Page Admin | `/store-admin/facebook-comments` |
| **11** | `pages_manage_engagement` | Facebook | Posting public replies, hiding, and deleting Page comments. | `POST /{comment_id}/comments`<br>`POST /{comment_id}` (`is_hidden`)<br>`DELETE /{comment_id}` | Page Access Token | Facebook Page Admin | `/store-admin/facebook-comments` |
| **12** | `pages_manage_posts` | Facebook | Publishing organic announcements, campaign updates, and posts. | `POST /{page_id}/feed` | Page Access Token | Facebook Page Admin | `/store-admin/publishing` |
| **13** | `read_insights` | Facebook | Viewing Page impressions, post reach, and user engagement metrics. | `GET /{page_id}/insights?metric=page_impressions,page_post_engagements` | Page Access Token | Facebook Page Admin | `/store-admin/analytics` |
| **14** | `instagram_business_content_publish` | Instagram | Publishing promotional creator media and campaign posts. | `POST /{ig_user_id}/media`<br>`POST /{ig_user_id}/media_publish` | Page Access Token | Instagram Business | `/store-admin/publishing` |
| **15** | `instagram_business_manage_insights` | Instagram | Analytics on Instagram post reach, saves, impressions, and shares. | `GET /{media_id}/insights?metric=reach,impressions,saved,shares` | Page Access Token | Instagram Business | `/store-admin/analytics` |

---

## 3. Data Protection & Deletion Callback

In compliance with Meta Platform Terms, the platform provides a dedicated Data Deletion Request callback:
- **Callback Endpoint**: `POST /api/v1/auth/facebook/data-deletion` (also aliases `POST /facebook/data-deletion`)
- **Verification Method**: Timing-safe HMAC SHA-256 validation of `signed_request` against `FACEBOOK_LOGIN_APP_SECRET`.
- **Status Verification Page**: `GET /data-deletion-status?code={confirmation_code}`
