import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/app/PageHeader";
import { useInstagramInboxSocket } from "@/features/instagram-direct-inbox/api/useInstagramInboxSocket";
import { InstagramDirectInboxPage } from "@/features/instagram-direct-inbox/pages/InstagramDirectInboxPage";
import { FacebookMessengerInbox } from "@/features/store-admin/components/FacebookMessengerInbox";
import { FacebookCommentsManager } from "@/features/facebook-comments/components/FacebookCommentsManager";
import { apiClient } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth-store";
import type { SocialChannel } from "./SocialInboxTools";

type Role = "influencer" | "store-admin";
type Thread = {
  id: string;
  name: string;
  channel: SocialChannel;
  lastMessageAt: string;
  resolved: boolean;
  assignedToSelf: boolean;
  unread: boolean;
};

function ThreadOverview({ role, onOpen }: { role: Role; onOpen: (thread: Thread) => void }) {
  const ownerId = useAuthStore((state) => state.user?.id);
  const live = useInstagramInboxSocket(role, "all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [channel, setChannel] = useState("all");
  const [status, setStatus] = useState("all");
  const [cursors, setCursors] = useState<Thread[]>([]);
  const cursor = cursors.at(-1);
  const query = useQuery({
    queryKey: ["social-inbox", ownerId, role, search, channel, status, cursor?.id, cursor?.lastMessageAt],
    enabled: Boolean(ownerId),
    queryFn: async () => (await apiClient.get<{ items: Thread[]; hasMore: boolean }>("/social-inbox/threads", {
      params: { search, filter: channel, status, before: cursor?.lastMessageAt, beforeId: cursor?.id },
    })).data,
  });
  return <div className="space-y-4">
    <PageHeader title="Social Inbox" description={role === "store-admin" ? "Manage Instagram and Messenger conversations." : "Manage your Instagram conversations."}
      actions={<Button size="sm" variant="outline" onClick={() => void query.refetch()}>Refresh</Button>} />
    <form className="flex flex-wrap gap-2" onSubmit={(event) => {
      event.preventDefault();
      setSearch(searchInput.trim());
      setCursors([]);
    }}>
      <div className="flex w-full gap-2 sm:w-auto">
        <Input aria-label="Search conversations" placeholder="Search contacts, tags, or messages" maxLength={100} value={searchInput} onChange={(event) => setSearchInput(event.target.value)} />
        <Button type="submit">Search</Button>
      </div>
      {role === "store-admin" && <select aria-label="Channel" className="rounded border bg-background px-2" value={channel} onChange={(event) => { setChannel(event.target.value); setCursors([]); }}>
        <option value="all">All channels</option><option value="instagram">Instagram</option><option value="facebook">Messenger</option>
      </select>}
      <select aria-label="Conversation status" className="rounded border bg-background px-2" value={status} onChange={(event) => { setStatus(event.target.value); setCursors([]); }}>
        <option value="all">All statuses</option><option value="open">Open</option><option value="resolved">Resolved</option><option value="mine">Assigned to me</option>
      </select>
    </form>
    {!live && <p role="status" className="text-sm text-muted-foreground">Live updates are disconnected. You can still refresh.</p>}
    <Card className="p-3">
      {query.isPending && <p className="p-3 text-sm">Loading conversations…</p>}
      {query.isError && <p role="alert" className="p-3 text-sm text-destructive">{query.error.message}</p>}
      {query.isSuccess && !query.data.items.length && <p className="p-3 text-sm">No matching conversations.</p>}
      {query.data?.items.map((thread) => <button key={`${thread.channel}:${thread.id}`} type="button"
        className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md p-3 text-left hover:bg-muted"
        onClick={() => onOpen(thread)}>
        <div className="min-w-0">
          <p className="truncate font-medium">{thread.name}{thread.unread ? " · Unread" : ""}</p>
          <p className="text-xs text-muted-foreground">{thread.channel === "instagram" ? "Instagram" : "Messenger"} · {thread.resolved ? "Resolved" : "Open"}{thread.assignedToSelf ? " · Assigned to me" : ""}</p>
        </div>
        <time className="text-xs text-muted-foreground" dateTime={thread.lastMessageAt}>{new Date(thread.lastMessageAt).toLocaleString()}</time>
      </button>)}
    </Card>
    {(cursors.length > 0 || query.data?.hasMore) && <div className="flex gap-2">
      <Button variant="outline" disabled={!cursors.length} onClick={() => setCursors((current) => current.slice(0, -1))}>Previous</Button>
      <Button variant="outline" disabled={!query.data?.hasMore} onClick={() => {
        const last = query.data?.items.at(-1);
        if (last) setCursors((current) => [...current, last]);
      }}>Next</Button>
    </div>}
  </div>;
}

export function SocialInboxPage({ role }: { role: Role }) {
  const [tab, setTab] = useState("all");
  const [focus, setFocus] = useState<Thread>();
  function changeTab(tab: string) {
    setTab(tab);
    setFocus(undefined);
  }
  return <Tabs value={tab} onValueChange={changeTab}>
    <TabsList aria-label="Inbox channel">
      <TabsTrigger value="all">Conversations</TabsTrigger>
      <TabsTrigger value="instagram">Instagram</TabsTrigger>
      {role === "store-admin" && <TabsTrigger value="facebook">Messenger</TabsTrigger>}
      {role === "store-admin" && <TabsTrigger value="comments">Facebook Comments & Moderation</TabsTrigger>}
    </TabsList>
    {focus && <Button className="ml-2" variant="outline" onClick={() => changeTab("all")}>Back to conversations</Button>}
    <TabsContent value="all">
      <ThreadOverview role={role} onOpen={(thread) => { setFocus(thread); setTab(thread.channel); }} />
    </TabsContent>
    <TabsContent value="instagram">
      <InstagramDirectInboxPage key={focus?.id ?? "instagram"} role={role} {...(focus ? { focusId: focus.id } : {})} />
    </TabsContent>
    {role === "store-admin" && <TabsContent value="facebook">
      <FacebookMessengerInbox key={focus?.id ?? "facebook"} {...(focus ? { focusId: focus.id } : {})} />
    </TabsContent>}
    {role === "store-admin" && <TabsContent value="comments" className="mt-4">
      <FacebookCommentsManager />
    </TabsContent>}
  </Tabs>;
}
