import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Eye,
  Heart,
  Users,
  Activity,
  Bookmark,
  Share2,
  RefreshCw,
  Facebook,
  Instagram,
  AlertCircle,
  HelpCircle,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth-store";

interface InsightAccount {
  id: string;
  platform: "FACEBOOK" | "INSTAGRAM";
  name: string;
  identifier: string;
}

interface MetricItem {
  name: string;
  title?: string;
  description?: string;
  value: number | null;
  period: string;
  isAvailable: boolean;
  unavailableReason?: string;
}

interface InsightsResponse {
  platform: "FACEBOOK" | "INSTAGRAM";
  targetId: string;
  metrics: MetricItem[];
}

export function SocialInsightsDashboard() {
  const userId = useAuthStore((state) => state.user?.id);
  const [selectedAccountId, setSelectedAccountId] = useState<string>("");
  const [selectedPlatform, setSelectedPlatform] = useState<"FACEBOOK" | "INSTAGRAM">("FACEBOOK");
  const [period, setPeriod] = useState<"day" | "week" | "days_28">("day");
  const [mediaIdInput, setMediaIdInput] = useState<string>("");
  const [activeMediaId, setActiveMediaId] = useState<string>("");

  // 1. Fetch available accounts
  const accountsQuery = useQuery({
    queryKey: ["insight-accounts", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const res = await apiClient.get<{ items: InsightAccount[] }>("/social/insights/accounts");
      if (res.data.items.length > 0 && !selectedAccountId) {
        setSelectedAccountId(res.data.items[0].id);
        setSelectedPlatform(res.data.items[0].platform);
      }
      return res.data.items;
    },
  });

  // 2. Fetch Account-level insights
  const insightsQuery = useQuery({
    queryKey: ["social-insights", selectedPlatform, selectedAccountId, period],
    enabled: Boolean(selectedAccountId),
    queryFn: async () => {
      const endpoint =
        selectedPlatform === "FACEBOOK"
          ? `/social/insights/facebook/${selectedAccountId}?period=${period}`
          : `/social/insights/instagram/${selectedAccountId}?period=${period}`;
      const res = await apiClient.get<InsightsResponse>(endpoint);
      return res.data;
    },
  });

  // 3. Fetch specific Media-level insights
  const mediaInsightsQuery = useQuery({
    queryKey: ["instagram-media-insights", selectedAccountId, activeMediaId],
    enabled: Boolean(selectedPlatform === "INSTAGRAM" && selectedAccountId && activeMediaId),
    queryFn: async () => {
      const res = await apiClient.get<InsightsResponse>(
        `/social/insights/instagram/${selectedAccountId}/media/${activeMediaId}`
      );
      return res.data;
    },
  });

  const accounts = accountsQuery.data || [];
  const metrics = insightsQuery.data?.metrics || [];

  const handleAccountChange = (accId: string) => {
    setSelectedAccountId(accId);
    const acc = accounts.find((a) => a.id === accId);
    if (acc) setSelectedPlatform(acc.platform);
    setActiveMediaId("");
  };

  const getMetricIcon = (name: string) => {
    if (name.includes("impressions") || name.includes("reach")) return <Eye className="h-5 w-5 text-blue-500" />;
    if (name.includes("engagement") || name.includes("likes")) return <Heart className="h-5 w-5 text-rose-500" />;
    if (name.includes("follow") || name.includes("users")) return <Users className="h-5 w-5 text-emerald-500" />;
    if (name.includes("saved")) return <Bookmark className="h-5 w-5 text-amber-500" />;
    if (name.includes("share")) return <Share2 className="h-5 w-5 text-purple-500" />;
    return <Activity className="h-5 w-5 text-primary" />;
  };

  const formatMetricTitle = (metric: MetricItem) => {
    if (metric.title && metric.title !== metric.name) return metric.title;
    return metric.name
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  };

  return (
    <div className="space-y-6">
      {/* Top Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between bg-card p-4 rounded-xl border border-border shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-semibold text-foreground">Select Channel:</label>
          <select
            value={selectedAccountId}
            onChange={(e) => handleAccountChange(e.target.value)}
            className="rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-medium focus:ring-2 focus:ring-primary/20"
          >
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
              </option>
            ))}
          </select>

          {/* Period Selector */}
          <div className="flex items-center gap-1 bg-muted p-1 rounded-lg border border-border ml-2">
            <button
              type="button"
              onClick={() => setPeriod("day")}
              className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                period === "day"
                  ? "bg-background text-foreground font-semibold shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Daily
            </button>
            <button
              type="button"
              onClick={() => setPeriod("week")}
              className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                period === "week"
                  ? "bg-background text-foreground font-semibold shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              7 Days
            </button>
            <button
              type="button"
              onClick={() => setPeriod("days_28")}
              className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                period === "days_28"
                  ? "bg-background text-foreground font-semibold shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              28 Days
            </button>
          </div>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={() => void insightsQuery.refetch()}
          disabled={insightsQuery.isFetching}
          className="gap-2"
        >
          <RefreshCw className={`h-4 w-4 ${insightsQuery.isFetching ? "animate-spin" : ""}`} />
          Refresh Metrics
        </Button>
      </div>

      {/* Meta Analytics Status Banner */}
      <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 flex items-start gap-3">
        <TrendingUp className="h-5 w-5 text-primary mt-0.5" />
        <div className="text-xs space-y-1">
          <p className="font-semibold text-foreground">
            Official Meta Graph API v21.0 Analytics ({selectedPlatform === "FACEBOOK" ? "read_insights" : "instagram_business_manage_insights"})
          </p>
          <p className="text-muted-foreground leading-relaxed">
            All analytics below are pulled live from Meta Graph endpoints. Per Meta Platform privacy rules, account-level reach metrics require a minimum follower count on Instagram, and metrics with insufficient activity are flagged as unavailable rather than displaying fabricated numbers.
          </p>
        </div>
      </div>

      {/* Account Insights KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {insightsQuery.isLoading && (
          <div className="col-span-full p-8 text-center text-sm text-muted-foreground">
            Loading Meta Graph insights...
          </div>
        )}

        {metrics.map((metric) => (
          <Card key={metric.name} className="shadow-xs border-border">
            <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between space-y-0">
              <span className="text-xs font-semibold text-muted-foreground truncate" title={metric.name}>
                {formatMetricTitle(metric)}
              </span>
              <div className="p-1.5 rounded-lg bg-muted">{getMetricIcon(metric.name)}</div>
            </CardHeader>
            <CardContent className="p-4 pt-1 space-y-2">
              {metric.isAvailable ? (
                <div>
                  <div className="text-2xl font-bold font-display text-foreground">
                    {metric.value?.toLocaleString() ?? "—"}
                  </div>
                  <p className="text-[10px] text-muted-foreground capitalize">
                    Period: {metric.period.replace(/_/g, " ")}
                  </p>
                </div>
              ) : (
                <div className="space-y-1 pt-1">
                  <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-300 gap-1">
                    <AlertCircle className="h-3 w-3" />
                    Unavailable
                  </Badge>
                  <p className="text-[10px] text-muted-foreground leading-tight">
                    {metric.unavailableReason || "Metric data not yet compiled by Meta for this period."}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Media Post Insights Lookup (Instagram Specific) */}
      {selectedPlatform === "INSTAGRAM" && (
        <Card className="shadow-sm border-border">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Instagram className="h-4 w-4 text-pink-600" />
              Instagram Post-Level Media Insights
            </CardTitle>
            <CardDescription className="text-xs">
              Demonstrate `instagram_business_manage_insights` on specific feed posts, carousels, or Reels (reach, impressions, saved, shares).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (mediaIdInput.trim()) setActiveMediaId(mediaIdInput.trim());
              }}
              className="flex gap-2 max-w-md"
            >
              <Input
                placeholder="Enter Instagram Media ID (e.g. 1789456...)"
                value={mediaIdInput}
                onChange={(e) => setMediaIdInput(e.target.value)}
                className="text-xs h-9"
              />
              <Button type="submit" size="sm" className="h-9 text-xs">
                Fetch Post Insights
              </Button>
            </form>

            {mediaInsightsQuery.isLoading && (
              <div className="p-4 text-xs text-muted-foreground">Loading media insights...</div>
            )}

            {mediaInsightsQuery.data && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                {mediaInsightsQuery.data.metrics.map((m) => (
                  <div key={m.name} className="p-3 bg-muted/40 rounded-lg border border-border space-y-1">
                    <span className="text-[10px] uppercase font-semibold text-muted-foreground">
                      {m.name}
                    </span>
                    <div className="text-lg font-bold text-foreground">
                      {m.isAvailable ? m.value?.toLocaleString() : "Unavailable"}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
