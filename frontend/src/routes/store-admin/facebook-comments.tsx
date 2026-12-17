import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/PageHeader";
import { FacebookCommentsManager } from "@/features/facebook-comments/components/FacebookCommentsManager";

export const Route = createFileRoute("/store-admin/facebook-comments")({
  component: FacebookCommentsRoute,
});

function FacebookCommentsRoute() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Facebook Comments & Moderation"
        description="Monitor, reply publicly, hide, or send private direct messages (Comment-to-DM) to customers on your Facebook Page posts."
      />
      <FacebookCommentsManager />
    </div>
  );
}
