import { apiClient } from "@/lib/api/client";

export type InstagramDirectMessage = {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  messageText: string;
  sentAt: string;
  mediaUrl: string | null;
  mediaType: string | null;
};

export type InstagramDirectConversation = {
  id: string;
  instagramParticipantId: string;
  participantUsername: string | null;
  lastMessageAt: string;
  windowExpiresAt: string | null;
  influencer: { displayName: string; instagramConnection: { username: string } | null } | null;
  messages: InstagramDirectMessage[];
};

export async function getInstagramDirectInbox(page: number, search: string, threadId?: string) {
  return (
    await apiClient.get<{ items: InstagramDirectConversation[]; hasMore: boolean }>(
      "/instagram-direct-inbox",
      { params: { page, search, threadId } },
    )
  ).data;
}

export async function getInstagramDirectMessages(id: string, before?: string) {
  return (
    await apiClient.get<{ items: InstagramDirectMessage[]; nextCursor?: string }>(
      `/instagram-direct-inbox/${id}/messages`,
      { params: { before } },
    )
  ).data;
}

export async function sendInstagramDirectInboxMessage(id: string, message: string) {
  return (await apiClient.post(`/instagram-direct-inbox/${id}/messages`, { message })).data;
}
