import { createFileRoute } from "@tanstack/react-router";
import { SocialInboxPage } from "@/features/social-inbox/SocialInboxPage";

export const Route = createFileRoute("/influencer/instagram-chat")({
  component: () => <SocialInboxPage role="influencer" />,
});
