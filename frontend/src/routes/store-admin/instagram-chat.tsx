import { createFileRoute } from "@tanstack/react-router";
import { SocialInboxPage } from "@/features/social-inbox/SocialInboxPage";

export const Route = createFileRoute("/store-admin/instagram-chat")({
  component: () => <SocialInboxPage role="store-admin" />,
});
