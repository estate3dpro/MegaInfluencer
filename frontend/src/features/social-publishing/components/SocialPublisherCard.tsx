import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Send,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Facebook,
  Instagram,
  Sparkles,
  RefreshCw,
  FileText,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { apiClient } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth-store";

interface PublishableAccount {
  id: string;
  platform: "FACEBOOK" | "INSTAGRAM";
  name: string;
  identifier: string;
}

interface SocialPostTarget {
  id: string;
  platform: string;
  targetAccountId: string;
  status: "PENDING" | "PUBLISHED" | "FAILED";
  providerPostId?: string;
  permalink?: string;
  error?: string;
}

interface SocialPost {
  id: string;
  caption: string;
  mediaUrls: string[];
  mediaType: string;
  status: "DRAFT" | "PUBLISHING" | "PUBLISHED" | "PARTIAL" | "FAILED";
  targets: SocialPostTarget[];
  publishedAt?: string;
  createdAt: string;
}

export function SocialPublisherCard() {
  const userId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();

  const [caption, setCaption] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [selectedTargets, setSelectedTargets] = useState<
    Array<{ platform: "FACEBOOK" | "INSTAGRAM"; targetAccountId: string }>
  >([]);

  // 1. Fetch available connected social accounts
  const accountsQuery = useQuery({
    queryKey: ["publishable-accounts", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const res = await apiClient.get<{ items: PublishableAccount[] }>(
        "/social/publishing/accounts"
      );
      // Auto-select first accounts by default if empty
      if (res.data.items.length > 0 && selectedTargets.length === 0) {
        setSelectedTargets([
          {
            platform: res.data.items[0].platform,
            targetAccountId: res.data.items[0].id,
          },
        ]);
      }
      return res.data.items;
    },
  });

  // 2. Fetch recent published posts
  const postsQuery = useQuery({
    queryKey: ["social-posts", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const res = await apiClient.get<{ items: SocialPost[] }>("/social/publishing/posts");
      return res.data.items;
    },
  });

  // 3. Publish mutation
  const publishMutation = useMutation({
    mutationFn: async ({ publishImmediately }: { publishImmediately: boolean }) => {
      return (
        await apiClient.post<SocialPost>("/social/publishing/posts", {
          caption: caption.trim(),
          mediaUrls: imageUrl.trim() ? [imageUrl.trim()] : [],
          mediaType: "IMAGE",
          targets: selectedTargets,
          publishImmediately,
        })
      ).data;
    },
    onSuccess: (post) => {
      setCaption("");
      setImageUrl("");
      void queryClient.invalidateQueries({ queryKey: ["social-posts", userId] });
      if (post.status === "PUBLISHED") {
        alert("Post published successfully to Meta platforms!");
      } else if (post.status === "PARTIAL") {
        alert("Post published with partial results. Check target status below.");
      } else if (post.status === "DRAFT") {
        alert("Post draft saved successfully.");
      }
    },
  });

  const accounts = accountsQuery.data || [];
  const posts = postsQuery.data || [];

  const toggleTarget = (account: PublishableAccount) => {
    setSelectedTargets((prev) => {
      const exists = prev.some((t) => t.targetAccountId === account.id);
      if (exists) {
        return prev.filter((t) => t.targetAccountId !== account.id);
      }
      return [...prev, { platform: account.platform, targetAccountId: account.id }];
    });
  };

  const isTargetSelected = (accountId: string) => {
    return selectedTargets.some((t) => t.targetAccountId === accountId);
  };

  return (
    <div className="space-y-8">
      {/* Post Composer Card */}
      <Card className="shadow-sm border-border">
        <CardHeader className="pb-4">
          <CardTitle className="text-lg font-bold flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            Social Content Publisher
          </CardTitle>
          <CardDescription>
            Publish organic promotional content and campaign creative directly to your connected Facebook Pages and Instagram accounts.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Channel / Account Selector */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-foreground uppercase tracking-wider">
              Publish Destinations:
            </label>
            {accountsQuery.isLoading && (
              <div className="text-xs text-muted-foreground">Loading connected accounts...</div>
            )}
            {accounts.length === 0 && !accountsQuery.isLoading && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-xs text-amber-700 dark:text-amber-400">
                No active Facebook Pages or Instagram accounts connected. Connect an account in Settings → Integrations first.
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {accounts.map((acc) => {
                const selected = isTargetSelected(acc.id);
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => toggleTarget(acc)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
                      selected
                        ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                        : "border-border bg-card text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {acc.platform === "FACEBOOK" ? (
                      <Facebook className="h-3.5 w-3.5 text-blue-600" />
                    ) : (
                      <Instagram className="h-3.5 w-3.5 text-pink-600" />
                    )}
                    <span>{acc.name}</span>
                    {selected && <CheckCircle2 className="h-3.5 w-3.5 text-primary ml-1" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Caption Input */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-foreground">Post Caption & Message</label>
              <span className="text-muted-foreground">{caption.length} / 2,200</span>
            </div>
            <textarea
              rows={4}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Write your campaign announcement, product reveal, or caption here..."
              className="w-full p-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-foreground"
            />
          </div>

          {/* Image / Media URL Input */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <ImageIcon className="h-3.5 w-3.5" />
              Public Image URL (Optional for Facebook, Required for Instagram)
            </label>
            <Input
              type="url"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://images.unsplash.com/... or hosted product image URL"
              className="text-xs"
            />
            {imageUrl.trim() && (
              <div className="mt-2 relative w-48 h-32 rounded-lg overflow-hidden border border-border bg-muted">
                <img
                  src={imageUrl.trim()}
                  alt="Post preview"
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = "none";
                  }}
                />
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-between pt-2 border-t flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!caption.trim() || publishMutation.isPending}
              onClick={() => publishMutation.mutate({ publishImmediately: false })}
              className="gap-1.5 text-xs"
            >
              <FileText className="h-3.5 w-3.5" />
              Save as Draft
            </Button>

            <Button
              type="button"
              size="sm"
              disabled={
                !caption.trim() ||
                selectedTargets.length === 0 ||
                publishMutation.isPending
              }
              onClick={() => publishMutation.mutate({ publishImmediately: true })}
              className="gap-2 text-xs font-semibold px-5"
            >
              <Send className="h-4 w-4" />
              {publishMutation.isPending ? "Publishing to Meta..." : "Publish to Social Profiles"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Publishing History & Audit Table */}
      <Card className="shadow-sm border-border">
        <CardHeader className="p-4 border-b flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Clock className="h-4 w-4 text-primary" />
              Publication History & Meta Audit Logs
            </CardTitle>
            <CardDescription className="text-xs">
              Live statuses, provider post IDs, and direct permalinks for review verification.
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void postsQuery.refetch()}
            disabled={postsQuery.isFetching}
            className="h-8 gap-1 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${postsQuery.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </CardHeader>

        <CardContent className="p-0">
          {postsQuery.isLoading && (
            <div className="p-8 text-center text-xs text-muted-foreground">Loading publication logs...</div>
          )}

          {posts.length === 0 && !postsQuery.isLoading && (
            <div className="p-8 text-center text-xs text-muted-foreground">
              No posts published yet. Create and publish your first post above to demonstrate `pages_manage_posts` and `instagram_business_content_publish`.
            </div>
          )}

          <div className="divide-y divide-border">
            {posts.map((post) => (
              <div key={post.id} className="p-4 space-y-2 hover:bg-muted/30 transition-colors">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="space-y-1 max-w-xl">
                    <p className="text-sm font-medium text-foreground line-clamp-2">{post.caption}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Created: {new Date(post.createdAt).toLocaleString()}
                      {post.publishedAt && ` · Published: ${new Date(post.publishedAt).toLocaleTimeString()}`}
                    </p>
                  </div>

                  <Badge
                    variant={
                      post.status === "PUBLISHED"
                        ? "default"
                        : post.status === "FAILED"
                        ? "destructive"
                        : "secondary"
                    }
                    className="text-xs uppercase"
                  >
                    {post.status}
                  </Badge>
                </div>

                {/* Target Platform Results */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {post.targets.map((tgt) => (
                    <div
                      key={tgt.id}
                      className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-muted text-xs border border-border"
                    >
                      {tgt.platform === "FACEBOOK" ? (
                        <Facebook className="h-3 w-3 text-blue-600" />
                      ) : (
                        <Instagram className="h-3 w-3 text-pink-600" />
                      )}
                      <span className="font-semibold text-foreground">{tgt.platform}</span>

                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          tgt.status === "PUBLISHED"
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : tgt.status === "FAILED"
                            ? "bg-red-500/10 text-red-600"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {tgt.status}
                      </span>

                      {tgt.permalink && (
                        <a
                          href={tgt.permalink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline text-[11px]"
                        >
                          View Live Post
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}

                      {tgt.error && (
                        <span className="text-[11px] text-destructive flex items-center gap-1" title={tgt.error}>
                          <AlertCircle className="h-3 w-3" />
                          Failed
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
