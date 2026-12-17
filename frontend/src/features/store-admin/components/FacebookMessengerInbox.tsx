import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useInstagramInboxSocket } from "@/features/instagram-direct-inbox/api/useInstagramInboxSocket";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";
import { SocialSavedReplies, SocialThreadTools } from "@/features/social-inbox/SocialInboxTools";

type Thread = {
  id: string;
  participantId: string;
  unreadCount: number;
  replyUntil: string | null;
  account: { pageName: string; status: string };
  messages: { text: string }[];
};
type Message = {
  id: string;
  text: string;
  direction: "INBOUND" | "OUTBOUND";
  attachments: { type: string; url: string }[];
  sentAt: string;
};

export function FacebookMessengerInbox({ focusId }: { focusId?: string }) {
  const userId = useAuthStore((state) => state.user?.id);
  const live = useInstagramInboxSocket("store-admin", "facebook");
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [clock, setClock] = useState(Date.now);
  const listKey = ["facebook-inbox", "store-admin", userId];
  const historyKey = ["facebook-messages", "store-admin", userId];
  const query = useQuery({
    queryKey: [...listKey, page, focusId],
    enabled: Boolean(userId),
    queryFn: async () =>
      (
        await apiClient.get<{ items: Thread[]; hasMore: boolean }>("/facebook/inbox", {
          params: { page, threadId: focusId },
        })
      ).data,
  });
  const selected =
    query.data?.items.find((thread) => thread.id === selectedId) ?? query.data?.items[0];
  const threadId = selected?.id ?? "";
  const history = useInfiniteQuery({
    queryKey: [...historyKey, threadId],
    enabled: Boolean(threadId),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    queryFn: async ({ pageParam }) =>
      (
        await apiClient.get<{ items: Message[]; nextCursor?: string }>(
          `/facebook/inbox/${threadId}/messages`,
          { params: { before: pageParam } },
        )
      ).data,
  });
  const messages = useMemo(
    () => history.data?.pages.flatMap((batch) => batch.items).reverse() ?? [],
    [history.data],
  );
  const send = useMutation({
    mutationFn: async ({ id, draft }: { id: string; draft: string }) =>
      apiClient.post(`/facebook/inbox/${id}/messages`, { text: draft.trim() }),
    onSuccess: (_, { id, draft }) => {
      setDrafts((current) => (current[id] === draft ? { ...current, [id]: "" } : current));
      void client.invalidateQueries({ queryKey: listKey });
      void client.invalidateQueries({ queryKey: [...historyKey, id] });
    },
  });
  const markRead = useMutation({
    mutationFn: async (id: string) => apiClient.post(`/facebook/inbox/${id}/read`),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: listKey });
    },
  });
  useEffect(() => {
    const timeout = selected?.replyUntil ? Date.parse(selected.replyUntil) - Date.now() : 0;
    if (timeout <= 0) return;
    const timer = window.setTimeout(() => setClock(Date.now()), timeout);
    return () => window.clearTimeout(timer);
  }, [selected?.replyUntil]);
  const open =
    selected?.account.status === "ACTIVE" &&
    Boolean(selected.replyUntil) &&
    Date.parse(selected.replyUntil!) > Math.max(clock, Date.now());
  const draft = drafts[threadId] ?? "";

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Facebook Messenger</h2>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            void query.refetch();
            if (threadId) void history.refetch();
          }}
        >
          Refresh
        </Button>
      </div>
      {!live && (
        <p className="text-sm text-muted-foreground" role="status">
          Live updates are disconnected. You can still refresh.
        </p>
      )}
      <Card className="grid overflow-hidden lg:grid-cols-[300px_1fr]">
        <aside className="border-b p-3 lg:border-b-0 lg:border-r">
          {query.isPending && <p className="text-sm">Loading conversations…</p>}
          {query.isError && (
            <p role="alert" className="text-sm text-destructive">
              {query.error.message}
            </p>
          )}
          {query.isSuccess && !query.data.items.length && (
            <p className="text-sm">No Messenger conversations yet.</p>
          )}
          {query.data?.items.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-pressed={item.id === threadId}
              onClick={() => setSelectedId(item.id)}
              className={cn(
                "block w-full rounded p-3 text-left hover:bg-muted",
                item.id === threadId && "bg-muted",
              )}
            >
              <span className="block font-medium">
                Messenger user {item.participantId.slice(-6)}
                {item.unreadCount ? ` · ${item.unreadCount} unread` : ""}
              </span>
              <span className="block truncate text-sm text-muted-foreground">
                {item.account.pageName} · {item.messages[0]?.text || "Attachment"}
              </span>
            </button>
          ))}
          {(page > 1 || query.data?.hasMore) && (
            <div className="mt-3 flex justify-between gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!query.data?.hasMore}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </aside>
        <section className="min-w-0">
          {selected && (
            <>
              <header className="flex items-center justify-between border-b p-4">
                <span className="font-medium">{selected.account.pageName}</span>
              </header>
              <SocialThreadTools key={threadId} channel="facebook" threadId={threadId} onMarkRead={() => markRead.mutate(threadId)} />
              {markRead.error && markRead.variables === threadId && (
                <p role="alert" className="p-4 text-sm text-destructive">
                  {markRead.error.message}
                </p>
              )}
              <div className="min-h-48 max-h-[480px] space-y-3 overflow-y-auto p-4">
                {history.isPending && <p className="text-sm">Loading messages…</p>}
                {history.isError && (
                  <p role="alert" className="text-sm text-destructive">
                    {history.error.message}
                  </p>
                )}
                {history.hasNextPage && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={history.isFetching}
                    onClick={() => void history.fetchNextPage()}
                  >
                    Load older messages
                  </Button>
                )}
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={cn(
                      "max-w-lg rounded-xl bg-muted p-3 text-sm",
                      message.direction === "OUTBOUND" &&
                        "ml-auto bg-primary text-primary-foreground",
                    )}
                  >
                    <p className="whitespace-pre-wrap break-words">{message.text}</p>
                    {message.attachments
                      .filter(({ url }) => url.startsWith("https://"))
                      .map(({ url, type }, index) => (
                        <a
                          key={index}
                          className="block underline"
                          href={url}
                          rel="noreferrer"
                          target="_blank"
                        >
                          Open {type || "attachment"}
                        </a>
                      ))}
                    <time dateTime={message.sentAt} className="block text-xs opacity-75">
                      {new Date(message.sentAt).toLocaleString()}
                    </time>
                  </div>
                ))}
              </div>
              <form
                className="space-y-2 border-t p-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (open && draft.trim() && !send.isPending) send.mutate({ id: threadId, draft });
                }}
              >
                {!open && (
                  <p className="text-sm text-muted-foreground">
                    {selected.account.status !== "ACTIVE"
                      ? "Reconnect the Facebook Page before replying."
                      : "The participant needs to message again to reopen the reply window."}
                  </p>
                )}
                {open && <SocialSavedReplies onInsert={(text) => setDrafts((current) => ({ ...current, [threadId]: text }))} />}
                <Textarea
                  aria-label="Messenger reply"
                  value={draft}
                  disabled={!open}
                  maxLength={2000}
                  onChange={(event) => setDrafts({ ...drafts, [threadId]: event.target.value })}
                />
                {send.error && send.variables?.id === threadId && (
                  <p role="alert" className="text-sm text-destructive">
                    {send.error.message}
                  </p>
                )}
                <Button type="submit" disabled={!open || !draft.trim() || send.isPending}>
                  Send reply
                </Button>
              </form>
            </>
          )}
        </section>
      </Card>
    </div>
  );
}
