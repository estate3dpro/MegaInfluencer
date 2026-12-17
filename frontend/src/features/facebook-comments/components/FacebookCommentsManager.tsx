import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  MessageCircle,
  CornerDownRight,
  Eye,
  EyeOff,
  Trash2,
  Send,
  RefreshCw,
  ExternalLink,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { apiClient } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth-store";

interface FacebookAccount {
  id: string;
  pageName: string;
  pageId: string;
  status: string;
}

interface FacebookPost {
  id: string;
  message?: string;
  created_time?: string;
  permalink_url?: string;
}

interface FacebookComment {
  id: string;
  message: string;
  created_time: string;
  from?: { id: string; name: string };
  like_count: number;
  comment_count: number;
  is_hidden: boolean;
  can_comment?: boolean;
  can_remove?: boolean;
  can_hide?: boolean;
}

export function FacebookCommentsManager() {
  const userId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();

  const [selectedAccountId, setSelectedAccountId] = useState<string>("");
  const [selectedPostId, setSelectedPostId] = useState<string>("");
  const [replyTextMap, setReplyTextMap] = useState<Record<string, string>>({});
  const [privateReplyTextMap, setPrivateReplyTextMap] = useState<Record<string, string>>({});
  const [activeReplyMode, setActiveReplyMode] = useState<Record<string, "public" | "private" | null>>({});

  // 1. Fetch connected Facebook Pages
  const accountsQuery = useQuery({
    queryKey: ["facebook-accounts", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const res = await apiClient.get<{ items: FacebookAccount[] }>("/facebook/accounts");
      const active = res.data.items.filter((acc) => acc.status === "ACTIVE");
      if (active.length > 0 && !selectedAccountId) {
        setSelectedAccountId(active[0].id);
      }
      return active;
    },
  });

  // 2. Fetch posts for selected Page
  const postsQuery = useQuery({
    queryKey: ["facebook-posts", selectedAccountId],
    enabled: Boolean(selectedAccountId),
    queryFn: async () => {
      const res = await apiClient.get<{ data: FacebookPost[] }>(
        `/facebook/accounts/${selectedAccountId}/posts?limit=15`
      );
      if (res.data.data.length > 0 && !selectedPostId) {
        setSelectedPostId(res.data.data[0].id);
      }
      return res.data.data;
    },
  });

  // 3. Fetch comments for selected Post
  const commentsQuery = useQuery({
    queryKey: ["facebook-comments", selectedAccountId, selectedPostId],
    enabled: Boolean(selectedAccountId && selectedPostId),
    queryFn: async () => {
      const res = await apiClient.get<{ data: FacebookComment[] }>(
        `/facebook/accounts/${selectedAccountId}/posts/${selectedPostId}/comments?limit=50`
      );
      return res.data.data;
    },
  });

  // 4. Mutations
  const replyMutation = useMutation({
    mutationFn: async ({ commentId, message }: { commentId: string; message: string }) => {
      return (
        await apiClient.post(
          `/facebook/accounts/${selectedAccountId}/comments/${commentId}/reply`,
          { message }
        )
      ).data;
    },
    onSuccess: (_, { commentId }) => {
      setReplyTextMap((prev) => ({ ...prev, [commentId]: "" }));
      setActiveReplyMode((prev) => ({ ...prev, [commentId]: null }));
      void queryClient.invalidateQueries({
        queryKey: ["facebook-comments", selectedAccountId, selectedPostId],
      });
    },
  });

  const privateReplyMutation = useMutation({
    mutationFn: async ({ commentId, message }: { commentId: string; message: string }) => {
      return (
        await apiClient.post(
          `/facebook/accounts/${selectedAccountId}/comments/${commentId}/private-reply`,
          { message }
        )
      ).data;
    },
    onSuccess: (_, { commentId }) => {
      setPrivateReplyTextMap((prev) => ({ ...prev, [commentId]: "" }));
      setActiveReplyMode((prev) => ({ ...prev, [commentId]: null }));
      alert("Private reply sent via Facebook Messenger!");
    },
  });

  const hideMutation = useMutation({
    mutationFn: async ({ commentId, isHidden }: { commentId: string; isHidden: boolean }) => {
      return (
        await apiClient.post(
          `/facebook/accounts/${selectedAccountId}/comments/${commentId}/hide`,
          { isHidden }
        )
      ).data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["facebook-comments", selectedAccountId, selectedPostId],
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (commentId: string) => {
      return (
        await apiClient.delete(
          `/facebook/accounts/${selectedAccountId}/comments/${commentId}`
        )
      ).data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["facebook-comments", selectedAccountId, selectedPostId],
      });
    },
  });

  const accounts = accountsQuery.data || [];
  const posts = postsQuery.data || [];
  const comments = commentsQuery.data || [];

  if (accountsQuery.isLoading) {
    return <div className="p-8 text-center text-sm text-muted-foreground">Loading connected Facebook Pages...</div>;
  }

  if (accounts.length === 0) {
    return (
      <Card className="p-8 text-center space-y-4">
        <MessageCircle className="h-12 w-12 mx-auto text-muted-foreground opacity-50" />
        <h3 className="text-base font-semibold">No Connected Facebook Page</h3>
        <p className="text-sm text-muted-foreground max-w-md mx-auto">
          Connect your Facebook Page in Settings → Integrations to manage Page posts, review customer comments, and trigger Comment-to-DM automation.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Controls: Page Selector & Post Selector */}
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between bg-card p-4 rounded-xl border border-border shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-semibold text-foreground">Select Page:</label>
          <select
            value={selectedAccountId}
            onChange={(e) => {
              setSelectedAccountId(e.target.value);
              setSelectedPostId("");
            }}
            className="rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-medium focus:ring-2 focus:ring-primary/20"
          >
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.pageName} (ID: {acc.pageId})
              </option>
            ))}
          </select>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            void postsQuery.refetch();
            void commentsQuery.refetch();
          }}
          disabled={postsQuery.isFetching || commentsQuery.isFetching}
          className="gap-2"
        >
          <RefreshCw className={`h-4 w-4 ${postsQuery.isFetching || commentsQuery.isFetching ? "animate-spin" : ""}`} />
          Refresh Comments
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Post Selection */}
        <Card className="lg:col-span-1 shadow-sm">
          <CardHeader className="p-4 border-b">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-primary" />
              Page Posts ({posts.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-2 space-y-1.5 max-h-[600px] overflow-y-auto">
            {postsQuery.isLoading && <div className="p-4 text-sm text-muted-foreground">Loading posts...</div>}
            {posts.length === 0 && !postsQuery.isLoading && (
              <div className="p-4 text-xs text-muted-foreground">No posts found on this Page.</div>
            )}
            {posts.map((post) => {
              const isSelected = post.id === selectedPostId;
              return (
                <button
                  key={post.id}
                  onClick={() => setSelectedPostId(post.id)}
                  className={`w-full text-left p-3 rounded-lg text-xs transition-colors flex flex-col gap-1 border ${
                    isSelected
                      ? "border-primary bg-primary/5 text-foreground font-medium shadow-xs"
                      : "border-transparent hover:bg-muted text-muted-foreground"
                  }`}
                >
                  <p className="line-clamp-2 text-foreground">
                    {post.message || <span className="italic text-muted-foreground">[Media / Post without caption]</span>}
                  </p>
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-1">
                    <span>{post.created_time ? new Date(post.created_time).toLocaleDateString() : ""}</span>
                    {post.permalink_url && (
                      <a
                        href={post.permalink_url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 hover:text-primary"
                      >
                        View Post
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    )}
                  </div>
                </button>
              );
            })}
          </CardContent>
        </Card>

        {/* Right Column: Comments & Actions */}
        <Card className="lg:col-span-2 shadow-sm">
          <CardHeader className="p-4 border-b flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-primary" />
              Comments on Selected Post
            </CardTitle>
            <Badge variant="secondary" className="text-xs">
              {comments.length} Comments
            </Badge>
          </CardHeader>

          <CardContent className="p-4 space-y-4 max-h-[600px] overflow-y-auto">
            {commentsQuery.isLoading && (
              <div className="p-8 text-center text-sm text-muted-foreground">Loading comments...</div>
            )}

            {comments.length === 0 && !commentsQuery.isLoading && (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm text-muted-foreground">No comments on this post yet.</p>
                <p className="text-xs text-muted-foreground">
                  Comments posted by customers on your Facebook Page will appear here for moderation, public reply, and Comment-to-DM triggers.
                </p>
              </div>
            )}

            {comments.map((comment) => {
              const mode = activeReplyMode[comment.id];
              const isReplyingPublic = mode === "public";
              const isReplyingPrivate = mode === "private";

              return (
                <div
                  key={comment.id}
                  className={`p-4 rounded-xl border text-sm space-y-3 transition-colors ${
                    comment.is_hidden
                      ? "border-amber-500/30 bg-amber-500/5 opacity-75"
                      : "border-border bg-card shadow-xs"
                  }`}
                >
                  {/* Comment Author & Metadata */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground text-xs">
                          {comment.from?.name || "Facebook Customer"}
                        </span>
                        {comment.is_hidden && (
                          <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-300">
                            Hidden
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(comment.created_time).toLocaleString()}
                      </p>
                    </div>

                    {/* Action Toolbar */}
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-xs gap-1"
                        onClick={() =>
                          setActiveReplyMode((prev) => ({
                            ...prev,
                            [comment.id]: prev[comment.id] === "public" ? null : "public",
                          }))
                        }
                      >
                        <CornerDownRight className="h-3.5 w-3.5" />
                        Reply
                      </Button>

                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-xs gap-1 text-primary hover:text-primary hover:bg-primary/10"
                        title="Send Private Reply (Comment-to-DM via Messenger)"
                        onClick={() =>
                          setActiveReplyMode((prev) => ({
                            ...prev,
                            [comment.id]: prev[comment.id] === "private" ? null : "private",
                          }))
                        }
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Send DM
                      </Button>

                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-xs"
                        title={comment.is_hidden ? "Unhide comment" : "Hide comment"}
                        onClick={() =>
                          hideMutation.mutate({
                            commentId: comment.id,
                            isHidden: !comment.is_hidden,
                          })
                        }
                      >
                        {comment.is_hidden ? (
                          <Eye className="h-3.5 w-3.5 text-amber-600" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />
                        )}
                      </Button>

                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-xs text-destructive hover:bg-destructive/10"
                        title="Delete comment"
                        onClick={() => {
                          if (confirm("Delete this comment permanently from Facebook?")) {
                            deleteMutation.mutate(comment.id);
                          }
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {/* Comment Text */}
                  <p className="text-xs text-foreground bg-muted/40 p-2.5 rounded-lg border border-muted">
                    {comment.message}
                  </p>

                  {/* Public Reply Composer */}
                  {isReplyingPublic && (
                    <div className="pt-2 pl-4 border-l-2 border-primary space-y-2">
                      <div className="flex gap-2">
                        <Input
                          placeholder="Write a public reply..."
                          value={replyTextMap[comment.id] || ""}
                          onChange={(e) =>
                            setReplyTextMap((prev) => ({ ...prev, [comment.id]: e.target.value }))
                          }
                          className="h-8 text-xs"
                        />
                        <Button
                          size="sm"
                          className="h-8 text-xs gap-1 px-3"
                          disabled={!replyTextMap[comment.id]?.trim() || replyMutation.isPending}
                          onClick={() =>
                            replyMutation.mutate({
                              commentId: comment.id,
                              message: replyTextMap[comment.id],
                            })
                          }
                        >
                          <Send className="h-3 w-3" />
                          Send
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Private Reply Composer (Comment-to-DM) */}
                  {isReplyingPrivate && (
                    <div className="pt-2 pl-4 border-l-2 border-violet-500 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] text-violet-600 dark:text-violet-400 font-medium">
                        <Sparkles className="h-3 w-3" />
                        <span>Private Reply via Facebook Messenger (Comment-to-DM)</span>
                      </div>
                      <div className="flex gap-2">
                        <Input
                          placeholder="Write a private Messenger reply to customer..."
                          value={privateReplyTextMap[comment.id] || ""}
                          onChange={(e) =>
                            setPrivateReplyTextMap((prev) => ({
                              ...prev,
                              [comment.id]: e.target.value,
                            }))
                          }
                          className="h-8 text-xs"
                        />
                        <Button
                          size="sm"
                          className="h-8 text-xs gap-1 px-3 bg-violet-600 hover:bg-violet-700 text-white"
                          disabled={
                            !privateReplyTextMap[comment.id]?.trim() ||
                            privateReplyMutation.isPending
                          }
                          onClick={() =>
                            privateReplyMutation.mutate({
                              commentId: comment.id,
                              message: privateReplyTextMap[comment.id],
                            })
                          }
                        >
                          <Send className="h-3 w-3" />
                          Send DM
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
