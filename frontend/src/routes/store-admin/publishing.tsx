import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/PageHeader";
import { SocialPublisherCard } from "@/features/social-publishing/components/SocialPublisherCard";

export const Route = createFileRoute("/store-admin/publishing")({
  component: SocialPublishingRoute,
});

function SocialPublishingRoute() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Social Content Publishing"
        description="Create, schedule, and publish organic campaign posts and announcements directly to connected Facebook Pages and Instagram accounts."
      />
      <SocialPublisherCard />
    </div>
  );
}
