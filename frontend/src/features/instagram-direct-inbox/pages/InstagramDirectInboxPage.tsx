import { useEffect, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/api-error";
import { RefreshCw, Send } from "lucide-react";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";
import { SocialSavedReplies, SocialThreadTools } from "@/features/social-inbox/SocialInboxTools";
import { useInstagramInboxSocket } from "../api/useInstagramInboxSocket";
import {
  getInstagramDirectInbox,
  getInstagramDirectMessages,
  sendInstagramDirectInboxMessage,
  type InstagramDirectConversation,
  type InstagramDirectMessage,
} from "../api/instagram-direct-inbox.api";

function participantName(thread: InstagramDirectConversation) {
  return thread.participantUsername
    ? `@${thread.participantUsername}`
    : `User #${thread.instagramParticipantId.slice(-4)}`;
}

function sendErrorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : "Could not send this message.";
}

function MessageBubble({ message }: { message: InstagramDirectMessage }) {
  const outbound = message.direction === "OUTBOUND";
  const attachment =
    message.mediaUrl && /^https?:\/\//i.test(message.mediaUrl) ? message.mediaUrl : null;
  return (
    <div
      className={cn(
        "max-w-xl rounded-2xl px-4 py-3 text-sm",
        outbound ? "ml-auto bg-primary text-primary-foreground" : "border bg-card",
      )}
    >
      {message.messageText && (
        <p className="whitespace-pre-wrap break-words">{message.messageText}</p>
      )}
      {attachment && (
        <a className="underline" href={attachment} target="_blank" rel="noreferrer">
          Open {message.mediaType || "attachment"}
        </a>
      )}
      {!attachment && !message.messageText && <p>Attachment unavailable</p>}
      <time className="mt-1 block text-xs opacity-75" dateTime={message.sentAt}>
        {new Date(message.sentAt).toLocaleString()}
      </time>
    </div>
  );
}

export function InstagramDirectInboxPage({ role, focusId }: { role: "influencer" | "store-admin"; focusId?: string }) {
  const client = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);
  const live = useInstagramInboxSocket(role);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const listKey = ["instagram-direct-inbox", role, userId];
  const list = useQuery({
    queryKey: [...listKey, page, search, focusId],
    queryFn: () => getInstagramDirectInbox(page, search, focusId),
    enabled: Boolean(userId),
  });
  const selected = list.data?.items.find((item) => item.id === selectedId) ?? list.data?.items[0];
  const id = selected?.id ?? "";
  const historyKey = ["instagram-direct-messages", role, userId, id];
  const history = useInfiniteQuery({
    queryKey: historyKey,
    queryFn: ({ pageParam }) => getInstagramDirectMessages(id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: Boolean(id),
  });
  const messages = history.data?.pages.flatMap((item) => item.items).reverse() ?? [];
  const send = useMutation({
    mutationFn: ({ threadId, text }: { threadId: string; text: string; draft: string }) =>
      sendInstagramDirectInboxMessage(threadId, text),
    onSuccess: (_, { threadId, draft }) => {
      setDrafts((current) =>
        current[threadId] === draft ? { ...current, [threadId]: "" } : current,
      );
      void client.invalidateQueries({ queryKey: listKey });
      void client.invalidateQueries({
        queryKey: ["instagram-direct-messages", role, userId, threadId],
      });
    },
  });
  const draft = drafts[id] ?? "";
  const windowOpen = Boolean(
    selected?.windowExpiresAt && Date.parse(selected.windowExpiresAt) > now,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Instagram Chat Inbox"
        description={
          role === "store-admin"
            ? "Reply to messages received by creators assigned to your store."
            : "Reply to messages sent to your Instagram account."
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void list.refetch();
              if (id) void history.refetch();
            }}
          >
            <RefreshCw
              className={cn("h-4 w-4", (list.isFetching || history.isFetching) && "animate-spin")}
            />{" "}
            Refresh
          </Button>
        }
      />
      {!live && (
        <p className="text-sm text-muted-foreground" role="status">
          Live updates are disconnected. You can still refresh the inbox.
        </p>
      )}
      <Card className="grid overflow-hidden lg:grid-cols-[320px_1fr]">
        <aside className="border-b bg-muted/20 lg:border-b-0 lg:border-r">
          <div className="border-b p-4">
            <Input
              aria-label="Search conversations"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search chats and messages"
              maxLength={100}
            />
          </div>
          <div className="max-h-[520px] overflow-y-auto p-2">
            {list.isPending && <p className="p-3 text-sm">Loading conversations…</p>}
            {list.isError && (
              <p role="alert" className="p-3 text-sm text-destructive">
                Could not load conversations. Try Refresh.
              </p>
            )}
            {list.isSuccess && !list.data.items.length && (
              <p className="p-3 text-sm text-muted-foreground">
                {search ? "No matching conversations." : "No Instagram direct messages yet."}
              </p>
            )}
            {list.data?.items.map((thread) => (
              <button
                key={thread.id}
                type="button"
                aria-pressed={thread.id === id}
                onClick={() => setSelectedId(thread.id)}
                className={cn(
                  "block w-full rounded-lg p-3 text-left hover:bg-muted",
                  thread.id === id && "bg-primary/10",
                )}
              >
                <span className="block truncate text-sm font-semibold">
                  {participantName(thread)}
                </span>
                <span className="block truncate text-sm text-muted-foreground">
                  {thread.messages[0]?.messageText ||
                    (thread.messages[0]?.mediaUrl ? "Attachment" : "")}
                </span>
              </button>
            ))}
          </div>
          {(page > 1 || list.data?.hasMore) && (
            <div className="flex items-center justify-between border-t p-3">
              <Button
                size="sm"
                variant="outline"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <span className="text-sm">Page {page}</span>
              <Button
                size="sm"
                variant="outline"
                disabled={!list.data?.hasMore}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </aside>
        <section className="flex min-h-[620px] min-w-0 flex-col">
          {selected ? (
            <>
              <header className="border-b p-4">
                <p className="font-semibold">{participantName(selected)}</p>
                {role === "store-admin" && selected.influencer && (
                  <p className="text-sm text-muted-foreground">
                    Replying as{" "}
                    {selected.influencer.instagramConnection?.username ??
                      selected.influencer.displayName}
                  </p>
                )}
              </header>
              <SocialThreadTools key={id} channel="instagram" threadId={id} />
              <div className="max-h-[520px] flex-1 space-y-3 overflow-y-auto bg-muted/10 p-4">
                {history.isPending && <p className="text-sm">Loading messages…</p>}
                {history.isError && (
                  <p role="alert" className="text-sm text-destructive">
                    Could not load messages. Try Refresh.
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
                  <MessageBubble key={message.id} message={message} />
                ))}
              </div>
              <form
                className="border-t p-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (windowOpen && draft.trim() && !send.isPending)
                    send.mutate({ threadId: id, text: draft.trim(), draft });
                }}
              >
                {!windowOpen && (
                  <p className="mb-2 text-sm text-muted-foreground">
                    Reply window closed. The participant needs to message again to reopen it.
                  </p>
                )}
                {windowOpen && <SocialSavedReplies onInsert={(text) => setDrafts((current) => ({ ...current, [id]: text }))} />}
                <Textarea
                  aria-label="Direct message"
                  value={draft}
                  onChange={(event) =>
                    setDrafts((current) => ({ ...current, [id]: event.target.value }))
                  }
                  placeholder="Write a direct message…"
                  maxLength={1000}
                  disabled={!windowOpen}
                />
                {send.error && send.variables?.threadId === id && (
                  <p role="alert" className="mt-2 text-sm text-destructive">
                    {sendErrorMessage(send.error)}
                  </p>
                )}
                <div className="mt-3 flex justify-end">
                  <Button type="submit" disabled={!windowOpen || !draft.trim() || send.isPending}>
                    {send.isPending && send.variables?.threadId === id
                      ? "Sending…"
                      : "Send message"}{" "}
                    <Send className="h-4 w-4" />
                  </Button>
                </div>
              </form>
            </>
          ) : (
            <p className="m-auto p-4 text-sm text-muted-foreground">
              Select a direct-message conversation.
            </p>
          )}
        </section>
      </Card>
    </div>
  );
}
