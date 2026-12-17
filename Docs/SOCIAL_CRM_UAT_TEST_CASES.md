# Social CRM & Meta App Review — UAT Test Cases

This document provides step-by-step User Acceptance Testing (UAT) procedures for testing all Meta permissions in Standard Access with an eligible app-role account (Admin, Developer, or Tester).

---

## Prerequisites for Reviewers & Testers

1. **Test Environment**:
   - Web application URL: `https://<YOUR_UAT_DOMAIN>` (or local tunnel via ngrok/localtunnel).
   - Logged-in role: `STORE_OWNER` or `INFLUENCER`.
2. **Meta Role Account**:
   - The Facebook user account used for testing must be added to the Meta Developer App as an **Administrator**, **Developer**, or **Tester**.
   - The user must be an Admin of at least one test Facebook Page and/or Instagram Professional Account.

---

## Test Suite 1: Facebook Page Connection & Webhook Subscription

### TC-FB-01: Connect Facebook Page via Official OAuth
- **Permissions Tested**: `pages_show_list`, `pages_manage_metadata`
- **Navigation**: `/store-admin/integrations`
- **Steps**:
  1. Under the **Facebook Page** integration card, click **Connect Page with Facebook**.
  2. Complete the Facebook Login dialog, granting permissions for your test Page.
  3. You will be redirected back to `/store-admin/integrations` with available Pages populated.
  4. Select your test Page from the dropdown and click **Confirm Connection**.
- **Expected Result**:
  - The Page status changes to `Connected`.
  - Backend securely exchanges the authorization code for a long-lived Page Access Token.
  - Backend subscribes the Page to webhook topics (`messages`, `message_echoes`, `feed`) via `POST /{page_id}/subscribed_apps`.
  - Token is stored encrypted with AES-256-GCM.

---

## Test Suite 2: Facebook Messenger Two-Way Inbox

### TC-FB-02: Receive Inbound Customer Message
- **Permissions Tested**: `pages_messaging`
- **Navigation**: `/store-admin/instagram-chat` → Click **Messenger** tab.
- **Steps**:
  1. Using a personal Facebook account (or second test user), visit your test Facebook Page.
  2. Click **Send Message** and send: `"Hi, is this product in stock?"`.
- **Expected Result**:
  - Meta transmits a webhook event to `POST /api/webhooks/facebook`.
  - The webhook event is verified against raw request bytes using timing-safe HMAC SHA-256 and persisted.
  - The conversation appears in the Messenger inbox with an unread badge.

### TC-FB-03: Send Outbound Direct Message Reply
- **Permissions Tested**: `pages_messaging`
- **Navigation**: `/store-admin/instagram-chat` → **Messenger** tab → Select conversation.
- **Steps**:
  1. Open the conversation thread from TC-FB-02.
  2. In the reply box, type: `"Hello! Yes, the item is in stock with fast shipping."`.
  3. Click **Send**.
- **Expected Result**:
  - Message status updates to `Sent` in the inbox.
  - The customer receives the reply inside their Facebook Messenger conversation.

---

## Test Suite 3: Facebook Comment Management & Moderation

### TC-FB-04: View Page Posts and Customer Comments
- **Permissions Tested**: `pages_read_engagement`, `pages_read_user_content`
- **Navigation**: `/store-admin/facebook-comments` (or `/store-admin/instagram-chat` → **Facebook Comments & Moderation** tab).
- **Steps**:
  1. Select your connected test Page.
  2. Posts from the Page load in the left column.
  3. Select a post that has existing comments.
- **Expected Result**:
  - The right column displays the comments on the post, commenter name, timestamp, and like counts.

### TC-FB-05: Post a Public Reply to a Comment
- **Permissions Tested**: `pages_manage_engagement`
- **Steps**:
  1. On any customer comment, click **Reply**.
  2. Type: `"Thank you for your feedback! Let us know if you need any assistance."`.
  3. Click **Send**.
- **Expected Result**:
  - The reply is published via `POST /{comment_id}/comments`.
  - The reply appears indented under the comment on Facebook.

### TC-FB-06: Hide and Unhide a Comment
- **Permissions Tested**: `pages_manage_engagement`
- **Steps**:
  1. On a comment, click the **Hide Comment** icon (eye icon).
  2. Confirm the comment displays a `Hidden` status badge.
  3. Click the icon again to **Unhide**.
- **Expected Result**:
  - Backend executes `POST /{comment_id}` with `{ is_hidden: true }`.
  - Visibility toggles immediately on Facebook.

### TC-FB-07: Send a Private Reply (Comment-to-DM)
- **Permissions Tested**: `pages_manage_engagement`, `pages_messaging`
- **Steps**:
  1. On a customer comment, click **Send DM**.
  2. In the private reply box, enter: `"Hi! Here is your exclusive checkout link: https://megainfluencer.com/sample"`.
  3. Click **Send DM**.
- **Expected Result**:
  - Backend executes `POST /{comment_id}/private_replies` via Meta Graph API.
  - The commenter receives a private direct message from the Facebook Page referencing their comment.

---

## Test Suite 4: User Data Deletion Callback

### TC-META-08: Process User Data Deletion Request
- **Compliance Requirement**: Meta Platform Terms §4.b
- **Navigation**: `/data-deletion-status`
- **Steps**:
  1. Send a simulated Meta signed data deletion request:
     ```bash
     curl -X POST "https://<YOUR_UAT_DOMAIN>/api/v1/auth/facebook/data-deletion" \
       -H "Content-Type: application/json" \
       -d '{"signed_request":"<VALID_META_SIGNED_REQUEST>"}'
     ```
  2. Inspect the response:
     ```json
     {
       "url": "https://<YOUR_UAT_DOMAIN>/data-deletion-status?code=del_...",
       "confirmation_code": "del_..."
     }
     ```
  3. Open the returned URL in your browser.
- **Expected Result**:
  - The `/data-deletion-status` page displays `STATUS: COMPLETED` with the tracking code.
  - Stored access tokens and page connections are immediately dissociated.

---

## Test Suite 5: Social Content Publishing

### TC-PUB-09: Publish Organic Post to Facebook Page
- **Permissions Tested**: `pages_manage_posts`
- **Navigation**: `/store-admin/publishing`
- **Steps**:
  1. Under **Publish Destinations**, select your connected test Facebook Page.
  2. In the caption box, enter: `"Special announcement: Autumn promotional launch now live on our store!"`.
  3. Optionally add a public image URL in the image field.
  4. Click **Publish to Social Profiles**.
- **Expected Result**:
  - Backend executes `POST /{page_id}/feed` (or `POST /{page_id}/photos`) with the Page Access Token.
  - Target status updates to `PUBLISHED` with provider post ID.
  - A clickable `View Live Post` link appears, leading directly to the live post on Facebook.

### TC-PUB-10: Publish Media to Instagram Business / Creator Profile
- **Permissions Tested**: `instagram_business_content_publish`
- **Navigation**: `/store-admin/publishing`
- **Steps**:
  1. Under **Publish Destinations**, select your connected Instagram Business or Creator account.
  2. In the caption box, enter: `"New creative drop! Tap the link in bio to shop."`.
  3. Enter a valid public image URL (e.g., `https://images.unsplash.com/photo-1523275335684-37898b6baf30`).
  4. Click **Publish to Social Profiles**.
- **Expected Result**:
  - Backend creates a media container via `POST /{ig_user_id}/media`.
  - Backend publishes the container via `POST /{ig_user_id}/media_publish`.
  - Target status updates to `PUBLISHED` with provider media ID and Instagram permalink.

---

## Test Suite 6: Native Meta Insights

### TC-INS-11: View Facebook Page Insights
- **Permissions Tested**: `read_insights`, `pages_read_engagement`
- **Navigation**: `/store-admin/social-insights`
- **Steps**:
  1. Under the channel dropdown, select your connected Facebook Page.
  2. Select the period (Daily, 7 Days, or 28 Days).
  3. Observe the metric cards: Page Impressions, Post Engagements, Page Views, and New Followers.
- **Expected Result**:
  - Live metric values query `GET /{page_id}/insights?metric=page_impressions,page_post_engagements,page_views_total,page_daily_follows_unique`.
  - Metrics are rendered clearly with time period indications.
  - Snapshot is saved in `SocialInsightSnapshot` table.

### TC-INS-12: View Instagram Account & Post Insights
- **Permissions Tested**: `instagram_business_manage_insights`
- **Navigation**: `/store-admin/social-insights`
- **Steps**:
  1. Under the channel dropdown, select your connected Instagram Business or Creator account.
  2. Observe the account-level metrics: Impressions, Reach, Profile Views.
  3. Under **Instagram Post-Level Media Insights**, enter a valid Instagram Media ID (e.g. from TC-PUB-10) and click **Fetch Post Insights**.
- **Expected Result**:
  - Account metrics query `GET /{ig_user_id}/insights?metric=impressions,reach,profile_views`.
  - Media post metrics query `GET /{media_id}/insights?metric=reach,impressions,saved,shares`.
  - If the test account has fewer than 100 followers, the metric is gracefully displayed as `Unavailable` with an explanatory badge rather than showing misleading zero values.
