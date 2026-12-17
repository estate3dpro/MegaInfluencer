import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiClient } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth-store";

type Page = { id: string; name: string };
type Account = {
  id: string;
  pageName: string;
  pageId: string;
  organizationId: string;
  status: string;
};

export function FacebookPagesCard() {
  const userId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();
  const [organizationId, setOrganizationId] = useState("");
  const [selection, setSelection] = useState("");
  const [callbackError, setCallbackError] = useState("");
  const [pageId, setPageId] = useState("");
  const accountKey = ["facebook-accounts", userId];

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (!fragment.has("facebookSelection") && !fragment.has("facebookError")) return;
    setSelection(fragment.get("facebookSelection") ?? "");
    setCallbackError(fragment.get("facebookError") ?? "");
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + window.location.search,
    );
  }, []);

  const accounts = useQuery({
    queryKey: accountKey,
    enabled: Boolean(userId),
    queryFn: async () =>
      (await apiClient.get<{ items: Account[]; organizations: Page[] }>("/facebook/accounts")).data,
  });
  const pages = useQuery({
    queryKey: ["facebook-managed-pages", userId, Boolean(selection)],
    enabled: Boolean(userId && selection),
    retry: false,
    gcTime: 0,
    queryFn: async () =>
      (
        await apiClient.get<{ items: Page[] }>("/facebook/pages", {
          headers: { "x-facebook-selection": selection },
        })
      ).data.items,
  });
  const start = useMutation({
    mutationFn: async (workspace: string) =>
      (
        await apiClient.get<{ url: string }>("/facebook/connect", {
          params: { organizationId: workspace },
        })
      ).data,
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const connect = useMutation({
    mutationFn: async (id: string) =>
      apiClient.post("/facebook/connect-page", { selection, pageId: id }),
    onSuccess: () => {
      setSelection("");
      setPageId("");
      void queryClient.invalidateQueries({ queryKey: accountKey });
    },
  });
  const disconnect = useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/facebook/accounts/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKey });
    },
  });
  const workspace = organizationId || accounts.data?.organizations[0]?.id || "";
  const selectedPage = pageId || pages.data?.[0]?.id || "";
  const error = start.error ?? connect.error ?? disconnect.error ?? pages.error ?? accounts.error;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Facebook Pages</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {accounts.isPending && <p className="text-sm">Loading Facebook Pages…</p>}
        {accounts.isSuccess && accounts.data.items.length === 0 && (
          <p className="text-sm text-muted-foreground">No Facebook Pages connected.</p>
        )}
        {callbackError && (
          <p role="alert" className="text-sm text-destructive">
            {callbackError === "FACEBOOK_CONSENT_DECLINED"
              ? "Facebook authorization was declined."
              : "Facebook authorization could not be completed. Try connecting again."}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error.message}
          </p>
        )}
        {accounts.data?.items.map((account) => (
          <div
            key={account.id}
            className="flex flex-wrap items-center justify-between gap-2 border-b pb-3"
          >
            <div>
              <p className="font-medium">{account.pageName}</p>
              <p className="text-sm text-muted-foreground">
                {account.status === "ACTIVE"
                  ? "Connected"
                  : account.status === "DISCONNECTED"
                    ? "Disconnected"
                    : "Connection incomplete"}
              </p>
            </div>
            {account.status !== "DISCONNECTED" && (
              <Button
                variant="outline"
                size="sm"
                disabled={disconnect.isPending}
                onClick={() => disconnect.mutate(account.id)}
              >
                Disconnect
              </Button>
            )}
          </div>
        ))}
        {selection && pages.isPending && <p className="text-sm">Loading managed Pages…</p>}
        {selection && pages.isSuccess && pages.data.length === 0 && (
          <p className="text-sm">Facebook returned no managed Pages.</p>
        )}
        {selection && Boolean(pages.data?.length) && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-sm">
              Managed Page
              <select
                className="rounded border bg-background p-2"
                value={selectedPage}
                onChange={(event) => setPageId(event.target.value)}
              >
                {pages.data?.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              disabled={!selectedPage || connect.isPending}
              onClick={() => connect.mutate(selectedPage)}
            >
              Connect selected Page
            </Button>
          </div>
        )}
        {Boolean(accounts.data?.organizations.length) && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-sm">
              Store workspace
              <select
                className="rounded border bg-background p-2"
                value={workspace}
                onChange={(event) => setOrganizationId(event.target.value)}
              >
                {accounts.data?.organizations.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              variant="outline"
              disabled={!workspace || start.isPending}
              onClick={() => start.mutate(workspace)}
            >
              Continue with Facebook
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
