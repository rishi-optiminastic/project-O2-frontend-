"use client";

import { useRef, useState } from "react";
import { FileDown, FileText, Trash2, Upload } from "lucide-react";
import { Panel } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { api, ApiError, type Client } from "@/lib/api";

/** PDF or an image, as the API accepts. */
const MOU_ACCEPT = "application/pdf,image/png,image/jpeg,image/webp";

/** The client's signed MOU: download, replace or remove it, or upload it when missing. */
export function ClientMouPanel({
  client,
  canManage,
  onChanged,
}: {
  client: Client;
  canManage: boolean;
  onChanged: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = client.mou_name;
  const path = `/clients/${client.id}/mou`;

  async function run(action: () => Promise<unknown>, fallback: string, changes = true) {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (changes) onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // choosing the same file again still triggers a change
    if (file) run(() => api.upload<Client>(path, file), "Could not upload the MOU");
  }

  function remove() {
    if (!confirm(`Remove the MOU "${name}"?`)) return;
    run(() => api.del(path), "Could not remove the MOU");
  }

  return (
    <Panel>
      <h2 className="mb-5 text-sm font-medium tracking-eyebrow text-secondary">Signed MOU</h2>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <FileText className="h-4 w-4 shrink-0 text-secondary" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{name ?? "No MOU uploaded yet"}</p>
            <p className="text-xs font-light text-ink-40">PDF or image, up to 10 MB.</p>
          </div>
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <div className="flex flex-wrap items-center gap-2">
            {name && (
              <Button
                size="sm"
                variant="secondary"
                magnetic={false}
                disabled={busy}
                onClick={() => run(() => api.download(path, name), "Could not download the MOU", false)}
              >
                <FileDown className="h-4 w-4" /> Download
              </Button>
            )}
            {canManage && (
              <>
                <Button
                  size="sm"
                  variant={name ? "ghost" : "secondary"}
                  magnetic={false}
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  <Upload className="h-4 w-4" /> {busy ? "Working…" : name ? "Replace" : "Upload"}
                </Button>
                {name && (
                  <Button size="sm" variant="ghost" magnetic={false} disabled={busy} onClick={remove}>
                    <Trash2 className="h-4 w-4" /> Remove
                  </Button>
                )}
                <input
                  ref={fileInput}
                  type="file"
                  accept={MOU_ACCEPT}
                  onChange={onFile}
                  className="hidden"
                  aria-label={`${name ? "Replace" : "Upload"} the MOU`}
                />
              </>
            )}
          </div>
          {error && <p role="alert" className="max-w-xs text-xs text-danger sm:text-right">⚠ {error}</p>}
        </div>
      </div>
    </Panel>
  );
}
