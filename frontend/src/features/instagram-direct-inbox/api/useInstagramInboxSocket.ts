import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth-store";

export function useInstagramInboxSocket(
  role: "influencer" | "store-admin",
  channel: "instagram" | "facebook" | "all" = "instagram",
) {
  const client = useQueryClient();
  const token = useAuthStore((state) => state.accessToken);
  const userId = useAuthStore((state) => state.user?.id);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!token || !userId) return;
    const listKey = [
      channel === "instagram" ? "instagram-direct-inbox" : "facebook-inbox",
      role,
      userId,
    ];
    const messagesKey = [
      channel === "instagram" ? "instagram-direct-messages" : "facebook-messages",
      role,
      userId,
    ];
    const base = new URL(apiClient.defaults.baseURL ?? "/api/v1", window.location.origin);
    base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
    base.pathname = `${base.pathname.replace(/\/$/, "")}/instagram-direct-inbox/socket`;
    base.search = "";
    base.hash = "";
    let socket: WebSocket | undefined;
    let retry: number | undefined;
    let stopped = false;
    let delay = 1000;

    function connect() {
      const connection = new WebSocket(base);
      socket = connection;
      connection.onopen = () => {
        connection.send(JSON.stringify({ type: "authenticate", token }));
      };
      connection.onmessage = ({ data }) => {
        if (stopped || typeof data !== "string") return;
        let event: { type?: string; conversationId?: string };
        try {
          event = JSON.parse(data);
        } catch {
          return;
        }
        if (event?.type === "ready") {
          delay = 1000;
          setConnected(true);
          void client.invalidateQueries({ queryKey: ["social-inbox", userId] });
          if (channel !== "all") {
            void client.invalidateQueries({ queryKey: listKey });
            void client.invalidateQueries({ queryKey: messagesKey });
          }
        } else if (
          (event?.type === `${channel}:conversation-updated` ||
            (channel === "all" && (event?.type === "facebook:conversation-updated" || event?.type === "instagram:conversation-updated"))) &&
          typeof event.conversationId === "string"
        ) {
          void client.invalidateQueries({ queryKey: ["social-inbox", userId] });
          if (channel !== "all") {
            void client.invalidateQueries({ queryKey: listKey });
            void client.invalidateQueries({ queryKey: [...messagesKey, event.conversationId] });
          }
        }
      };
      connection.onclose = ({ code }) => {
        if (stopped) return;
        setConnected(false);
        if (code === 4401 || code === 4403) return;
        retry = window.setTimeout(connect, delay + Math.random() * 500);
        delay = Math.min(delay * 2, 30_000);
      };
    }

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      socket?.close();
    };
  }, [channel, client, role, token, userId]);

  return Boolean(token && userId && connected);
}
