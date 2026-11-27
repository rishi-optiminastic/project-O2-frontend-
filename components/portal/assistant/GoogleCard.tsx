"use client";

import { useState } from "react";
import { FileSpreadsheet, FolderOpen, Mail } from "lucide-react";
import { Badge, Panel } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { api, ApiError, type AssistantGoogleStatus } from "@/lib/api";
import { GOOGLE_STATUS_PATH, GoogleMark, PLUGINS_PAGE, startGoogleSignIn } from "@/components/portal/assistant/google";

const ABILITIES = [
  { icon: Mail, title: "Gmail", detail: "Search and read mail, send and reply, move to trash" },
  { icon: FileSpreadsheet, title: "Google Sheets", detail: "Read, add rows, change or clear cells, delete rows, create sheets" },
  { icon: FolderOpen, title: "Google Drive", detail: "Find files, upload text or a chat attachment, make folders, move to trash" },
];

/**
 * Connect Google: each CEO or CFO links their own account, so mail goes from their own address.
 * Reading runs at once; sending, changing a sheet and anything in Drive asks first.
 */
export function GoogleCard({ canSetUp }: { canSetUp: boolean }) {
  const { data: status, refetch } = useApi<AssistantGoogleStatus>(GOOGLE_STATUS_PATH);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      await startGoogleSignIn(PLUGINS_PAGE);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Google sign-in could not start.");
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!confirm("Disconnect Google? The Finance Agent loses access to your Gmail, Sheets and Drive.")) return;
    setBusy(true);
    setError(null);
    try {
      await api.del(GOOGLE_STATUS_PATH);
      await refetch();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Google could not be disconnected.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel className="p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-mist" aria-hidden>
          <GoogleMark />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Google: Gmail, Sheets and Drive</p>
          <p className="text-xs text-secondary">
            {status?.connected ? (
              <>
                Connected as <span className="font-medium text-foreground">{status.email}</span>. Only you use this account.
              </>
            ) : (
              "Each person connects their own Google account. Mail is sent from your own address."
            )}
          </p>
        </div>
        {status?.connected && <Badge tone="success">Connected</Badge>}
        {status?.configured && !status.connected && (
          <Button size="sm" magnetic={false} disabled={busy} onClick={() => void connect()} className="h-9">
            {busy ? "Opening Google…" : "Connect Google"}
          </Button>
        )}
        {status?.connected && (
          <Button size="sm" variant="ghost" magnetic={false} disabled={busy} onClick={() => void disconnect()} className="h-9 px-3">
            Disconnect
          </Button>
        )}
      </div>

      <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {ABILITIES.map(({ icon: Icon, title, detail }) => (
          <li key={title} className="rounded-xl border border-line/70 px-3 py-2">
            <p className="flex items-center gap-1.5 text-xs font-medium">
              <Icon className="h-3.5 w-3.5" aria-hidden /> {title}
            </p>
            <p className="mt-0.5 text-xs text-secondary">{detail}</p>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-ink-40">Reading runs at once. Sending mail, changing a sheet and anything in Drive asks you first. Deleting moves to the trash.</p>

      {status && !status.configured && (
        <p className="mt-3 rounded-xl bg-mist/60 px-3 py-2 text-xs text-secondary">
          Google is not set up on the server yet.
          {canSetUp && (
            <>
              {" "}Add <span className="font-mono">GOOGLE_CLIENT_ID</span> and <span className="font-mono">GOOGLE_CLIENT_SECRET</span>
              {" "}to the API&apos;s environment. In the Google Cloud OAuth client, add this authorised redirect URI:{" "}
              <span className="break-all font-mono text-foreground">{status.redirect_uri}</span>
            </>
          )}
        </p>
      )}
      {error && <p role="alert" className="mt-3 text-xs text-danger">⚠ {error}</p>}
    </Panel>
  );
}
