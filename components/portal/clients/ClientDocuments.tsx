"use client";

import { useRef, useState } from "react";
import { FileDown, FileText, Trash2, Upload } from "lucide-react";
import { Panel } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { api, ApiError, type Client } from "@/lib/api";

/** The files a client can carry, one of each. Must match the API's document kinds. */
export type ClientDocumentKind = "mou" | "proposal";

export const CLIENT_DOCUMENTS: { kind: ClientDocumentKind; label: string }[] = [
  { kind: "mou", label: "MOU" },
  { kind: "proposal", label: "Proposal" },
];

/** PDF or an image, as the API accepts. */
export const CLIENT_DOCUMENT_ACCEPT = "application/pdf,image/png,image/jpeg,image/webp";

export function clientDocumentPath(clientId: number, kind: ClientDocumentKind): string {
  return `/clients/${clientId}/documents/${kind}`;
}

function documentName(client: Client, kind: ClientDocumentKind): string | null | undefined {
  return kind === "mou" ? client.mou_name : client.proposal_name;
}

/** The client's MOU and proposal: download, replace or remove each, or upload when missing. */
export function ClientDocumentsPanel({
  client,
  canManage,
  onChanged,
}: {
  client: Client;
  canManage: boolean;
  onChanged: () => void;
}) {
  return (
    <Panel>
      <h2 className="mb-5 text-sm font-medium tracking-eyebrow text-secondary">Documents</h2>
      <ul className="flex flex-col divide-y divide-line">
        {CLIENT_DOCUMENTS.map(({ kind, label }) => (
          <DocumentRow
            key={kind}
            client={client}
            kind={kind}
            label={label}
            canManage={canManage}
            onChanged={onChanged}
          />
        ))}
      </ul>
    </Panel>
  );
}

function DocumentRow({
  client,
  kind,
  label,
  canManage,
  onChanged,
}: {
  client: Client;
  kind: ClientDocumentKind;
  label: string;
  canManage: boolean;
  onChanged: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = documentName(client, kind);
  const path = clientDocumentPath(client.id, kind);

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
    if (file) run(() => api.upload<Client>(path, file), `Could not upload the ${label}`);
  }

  function remove() {
    if (!confirm(`Remove the ${label} "${name}"?`)) return;
    run(() => api.del(path), `Could not remove the ${label}`);
  }

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <FileText className="h-4 w-4 shrink-0 text-secondary" />
        <div className="min-w-0">
          <p className="text-sm font-medium">{label}</p>
          <p className="truncate text-xs font-light text-ink-40">{name ?? "Not uploaded"}</p>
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
              onClick={() => run(() => api.download(path, name), `Could not download the ${label}`, false)}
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
                accept={CLIENT_DOCUMENT_ACCEPT}
                onChange={onFile}
                className="hidden"
                aria-label={`${name ? "Replace" : "Upload"} the ${label}`}
              />
            </>
          )}
        </div>
        {error && <p role="alert" className="max-w-xs text-xs text-danger sm:text-right">⚠ {error}</p>}
      </div>
    </li>
  );
}
