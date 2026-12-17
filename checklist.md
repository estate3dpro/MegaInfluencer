now for this i woul# Social CRM release checklist

This checklist covers the working-tree changes reviewed against commit `2a2916f`.

## Before committing

- [ ] Review `.gitignore`. Confirm that replacing `front-site` with `front-sitcer` is intentional. The change also adds `node_modules`.
- [ ] Stage the intended changes, including all six new Prisma migrations, new backend modules, new frontend routes and components, and supporting documentation. Review `git diff --cached --stat` and `git diff --cached`.

## Before deploying

- [x] Backend type-check passed with `npm run typecheck`.
- [ ] Run backend `npm test` and frontend `npm run build` in CI. Both stopped locally with Windows `spawn EPERM`. The frontend also reported a Tailwind native-module load error.
- [ ] Configure the target environment using [the backend env example](backend/.env.example) and [the Meta permission matrix](Docs/META_PERMISSION_MATRIX.md). Verify Facebook Login credentials, exact OAuth callback URLs, webhook verification settings, and permissions for the features you plan to use.
- [ ] Keep the existing `ENCRYPTION_KEY` so stored credentials remain decryptable. Set `PUBLIC_BASE_URL` to the public HTTPS API URL so product tracking links resolve.
- [ ] If you use an external Instagram partner integration, configure `INSTAGRAM_PARTNER_GRANTS` with the credentials mapped to the correct tenant and verify its access in staging.
- [ ] Verify the reverse proxy supports WebSocket upgrades for live Instagram inbox updates.
- [ ] For staging and production, run `npm run prisma:migrate` from `backend/` against the intended database before starting the new API version. Release the matching frontend and check that `/ready` succeeds.

## Staging walkthrough

- [ ] **Facebook Page connection.** As a store admin, open **Integrations → Facebook Page → Connect Page with Facebook**. Authorize the Page, select it, and confirm that it shows as connected.
- [ ] **Social Inbox.** As a store admin, open **Social Inbox**. Use **Conversations** to search across channels, **Instagram** for DMs, and **Messenger** for Facebook Page messages. Send and receive test messages, confirm live Instagram updates, and try contact names, tags, notes, and saved replies. As an influencer, check **Instagram Direct Chat**.
- [ ] **Facebook comments.** Open **Facebook Comments** or the moderation tab in **Social Inbox**. Select a Page and post, then test a public reply, hide and unhide, and an eligible private reply.
- [ ] **Social Publishing.** Select connected profiles, enter a caption, and publish to test accounts. Include a public image URL for Instagram. Open the resulting posts on each platform.
- [ ] **Social Insights.** Select a connected account and date range. For Instagram, also enter a media ID to test post-level metrics.
- [ ] **Instagram product automation.** As an influencer, open **Instagram Automation → New automation**. Select a connected post and an assigned Shopify product, set a keyword, and preview the DM. Use `{productLink}` to place the tracked URL. Trigger it with a real eligible test comment, follow the link, and complete a test checkout. Verify the recorded send, click, attributed order, and commission.
- [ ] **Instagram Partner Studio.** Open Studio from the **Store Admin** sidebar. Update any bookmarks or links that used the removed influencer Studio route.
- [ ] **Meta data deletion.** Use a test account to verify that the callback accepts a valid signed request and returns a working deletion-status link.

See the [staging test cases](Docs/SOCIAL_CRM_UAT_TEST_CASES.md) for expected results and the [developer onboarding guide](DEVELOPER_ONBOARDING.md) for local setup.
