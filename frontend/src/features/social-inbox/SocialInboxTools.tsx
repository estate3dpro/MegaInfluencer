import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth-store";

export type SocialChannel = "instagram" | "facebook";
type Workspace = {
  contactName: string | null;
  tags: string[];
  resolved: boolean;
  assignedToSelf: boolean;
  lastReadAt: string | null;
  notes: { id: string; text: string; createdAt: string }[];
};
type SavedReply = { id: string; title: string; text: string };

export function SocialThreadTools({ channel, threadId, onMarkRead }: {
  channel: SocialChannel; threadId: string; onMarkRead?: () => void;
}) {
  const client = useQueryClient();
  const ownerId = useAuthStore((state) => state.user?.id);
  const key = ["social-workspace", ownerId, channel, threadId];
  const path = `/social-inbox/threads/${channel}/${threadId}`;
  const [contact, setContact] = useState<string>();
  const [tags, setTags] = useState<string>();
  const [note, setNote] = useState("");
  const query = useQuery({
    queryKey: key, enabled: Boolean(ownerId),
    queryFn: async () => (await apiClient.get<{ workspace: Workspace }>(path)).data.workspace,
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: key });
    void client.invalidateQueries({ queryKey: ["social-inbox", ownerId] });
  };
  const edit = useMutation({
    mutationFn: (body: object) => apiClient.patch(path, body),
    onSuccess: (_, body) => {
      if ("read" in body) onMarkRead?.();
      refresh();
    },
  });
  const addNote = useMutation({
    mutationFn: (text: string) => apiClient.post(`${path}/notes`, { text }),
    onSuccess: () => { setNote(""); refresh(); },
  });
  const workspace = query.data;
  const error = query.error ?? edit.error ?? addNote.error;
  return <details className="border-b p-4">
    <summary className="cursor-pointer text-sm font-medium">
      Conversation tools {workspace?.resolved ? "· Resolved" : ""}{workspace?.assignedToSelf ? " · Assigned to me" : ""}
    </summary>
    <div className="mt-3 space-y-3">
      {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
      {query.isPending && <p className="text-sm">Loading conversation tools…</p>}
      {workspace && <>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={edit.isPending} onClick={() => edit.mutate({ resolved: !workspace.resolved })}>
            {workspace.resolved ? "Reopen" : "Resolve"}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={edit.isPending} onClick={() => edit.mutate({ assignedToSelf: !workspace.assignedToSelf })}>
            {workspace.assignedToSelf ? "Unassign me" : "Assign to me"}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={edit.isPending} onClick={() => edit.mutate({ read: true })}>Mark as read</Button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Input aria-label="Contact name" placeholder="Contact name" maxLength={120} value={contact ?? workspace.contactName ?? ""} onChange={(event) => setContact(event.target.value)} />
          <Input aria-label="Tags separated by commas" placeholder="Tags, separated by commas" maxLength={310} value={tags ?? workspace.tags.join(", ")} onChange={(event) => setTags(event.target.value)} />
        </div>
        <Button type="button" size="sm" disabled={edit.isPending || (contact === undefined && tags === undefined)} onClick={() => {
          edit.mutate({
            contactName: (contact ?? workspace.contactName ?? "").trim() || null,
            tags: (tags ?? workspace.tags.join(",")).split(",").map((tag) => tag.trim()).filter(Boolean),
          });
        }}>Save contact</Button>
        <div className="border-t pt-3">
          <p className="mb-2 text-sm font-medium">Private notes</p>
          <Textarea aria-label="Private note" maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} />
          <Button className="mt-2" type="button" size="sm" variant="outline" disabled={!note.trim() || addNote.isPending} onClick={() => addNote.mutate(note.trim())}>Add note</Button>
          <ul className="mt-3 max-h-48 space-y-2 overflow-y-auto text-sm">
            {workspace.notes.map((item) => <li key={item.id} className="rounded bg-muted p-2">
              <p className="whitespace-pre-wrap break-words">{item.text}</p>
              <time className="text-xs text-muted-foreground" dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
            </li>)}
          </ul>
        </div>
      </>}
    </div>
  </details>;
}

export function SocialSavedReplies({ onInsert }: { onInsert: (text: string) => void }) {
  const client = useQueryClient();
  const ownerId = useAuthStore((state) => state.user?.id);
  const key = ["social-saved-replies", ownerId];
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const query = useQuery({
    queryKey: key, enabled: Boolean(ownerId),
    queryFn: async () => (await apiClient.get<{ items: SavedReply[] }>("/social-inbox/saved-replies")).data.items,
  });
  const create = useMutation({
    mutationFn: () => apiClient.post("/social-inbox/saved-replies", { title, text }),
    onSuccess: () => { setTitle(""); setText(""); void client.invalidateQueries({ queryKey: key }); },
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/social-inbox/saved-replies/${id}`),
    onSuccess: () => { void client.invalidateQueries({ queryKey: key }); },
  });
  const error = query.error ?? create.error ?? remove.error;
  return <details className="mb-2 rounded border p-2 text-sm">
    <summary className="cursor-pointer font-medium">Saved replies</summary>
    <div className="mt-2 space-y-2">
      {error && <p role="alert" className="text-destructive">{error.message}</p>}
      {query.isPending && <p>Loading saved replies…</p>}
      <ul className="max-h-40 space-y-2 overflow-y-auto">
        {query.data?.map((item) => <li key={item.id} className="flex items-center justify-between gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onInsert(item.text)}>{item.title}</Button>
          <Button type="button" variant="ghost" size="sm" disabled={remove.isPending} onClick={() => remove.mutate(item.id)} aria-label={`Remove ${item.title}`}>Remove</Button>
        </li>)}
      </ul>
      <Input aria-label="Saved reply name" placeholder="Reply name" maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} />
      <Textarea aria-label="Saved reply text" placeholder="Reply text" maxLength={1000} value={text} onChange={(event) => setText(event.target.value)} />
      <Button type="button" size="sm" variant="outline" disabled={!title.trim() || !text.trim() || create.isPending} onClick={() => create.mutate()}>Save reply</Button>
    </div>
  </details>;
}
