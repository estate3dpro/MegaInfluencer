import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/PageHeader";
import { SocialInsightsDashboard } from "@/features/social-insights/components/SocialInsightsDashboard";

export const Route = createFileRoute("/store-admin/social-insights")({
  component: SocialInsightsRoute,
});

function SocialInsightsRoute() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Social & Meta Insights"
        description="Official Meta Graph API analytics tracking Page impressions, post engagement, Instagram reach, and content performance."
      />
      <SocialInsightsDashboard />
    </div>
  );
}
