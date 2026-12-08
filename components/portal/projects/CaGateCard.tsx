"use client";

import { useState } from "react";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { ReasonDialog } from "@/components/portal/ReasonDialog";
import { Badge, Cell, DataField, Field, Panel, Row, Table, inputClass } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/utils";
import {
  ApiError,
  disableCaGate,
  downloadCaLetter,
  enableCaGate,
  type CaGateEvent,
  type CaGateStatus,
} from "@/lib/api";

const LETTER_MAX_BYTES = 10 * 1024 * 1024;
const SHA_PREFIX_LENGTH = 12;

/** The CA clearance gate: status for everyone; the CEO switches it; the CEO and CFO see the letters. */
export function CaGateCard({ onChanged }: { onChanged: () => void }) {
  const { hasRole } = useAuth();
  const isCeo = hasRole("ADMIN_CEO");
  const canSeeHistory = hasRole("ADMIN_CEO", "CFO");
  const { data: gate, refetch } = useApi<CaGateStatus>("/compliance/cash-settlement");
  const { data: history, refetch: refetchHistory } = useApi<CaGateEvent[]>(canSeeHistory ? "/compliance/cash-settlement/history" : null);
  const [dialog, setDialog] = useState<"enable" | "disable" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function changed() {
    setDialog(null);
    refetch();
    refetchHistory();
    onChanged();
  }

  async function download(event: CaGateEvent) {
    setError(null);
    try {
      await downloadCaLetter(event);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not download the letter");
    }
  }

  return (
    <Panel>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium tracking-eyebrow text-secondary">CA clearance</h2>
        {isCeo && gate && (
          <Button size="sm" variant="secondary" magnetic={false} onClick={() => setDialog(gate.enabled ? "disable" : "enable")}>
            {gate.enabled ? "Turn off" : "Turn on"}
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-3">
        <DataField label="Status" value={gate ? <Badge tone={gate.enabled ? "success" : "warning"}>{gate.enabled ? "On" : "Off"}</Badge> : null} />
        <DataField label="Since" value={gate?.since ? formatDate(gate.since) : null} />
        <DataField label="By" value={gate?.by_name} />
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-danger">{"⚠"} {error}</p>}

      {canSeeHistory && history && history.length > 0 && (
        <div className="mt-6 flex flex-col gap-3">
          <h3 className="text-xs tracking-eyebrow text-secondary">History</h3>
          <Table head={["When", "Action", "Letter", "SHA-256", "Note or reason", "By"]}>
            {history.map((e) => (
              <Row key={e.id}>
                <Cell className="text-ink-40">{formatDate(e.created_at)}</Cell>
                <Cell>{e.action === "enabled" ? "Turned on" : "Turned off"}</Cell>
                <Cell>
                  {e.document_name ? (
                    <button type="button" onClick={() => download(e)} className="text-xs underline hover:text-foreground">
                      {e.document_name}
                    </button>
                  ) : (
                    "-"
                  )}
                </Cell>
                <Cell className="font-mono text-xs">{e.document_sha256 ? e.document_sha256.slice(0, SHA_PREFIX_LENGTH) : "-"}</Cell>
                <Cell className="max-w-[240px] whitespace-normal text-secondary">{e.reason ?? e.note ?? "-"}</Cell>
                <Cell className="text-secondary">{e.user_name ?? "-"}</Cell>
              </Row>
            ))}
          </Table>
        </div>
      )}

      {dialog === "enable" && <EnableDialog onClose={() => setDialog(null)} onDone={changed} />}
      {dialog === "disable" && (
        <ReasonDialog
          title="Turn off CA clearance"
          description="Finalize is refused while it is off. Existing finalized versions stay readable."
          submitLabel="Turn off"
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await disableCaGate(reason);
            changed();
          }}
        />
      )}
    </Panel>
  );
}

/** Turning the gate on needs a new CA clearance letter (PDF) every time. */
function EnableDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [letter, setLetter] = useState<File>();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function choose(file: File | undefined) {
    setError(null);
    if (file && file.size > LETTER_MAX_BYTES) {
      setLetter(undefined);
      setError("The letter must be 10 MB or smaller.");
      return;
    }
    setLetter(file);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!letter) return;
    setSaving(true);
    setError(null);
    try {
      await enableCaGate(letter, note);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not turn on CA clearance");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onOpenChange={(open) => !open && onClose()} title="Turn on CA clearance" description="Upload the CA's written clearance letter. A new letter is needed every time.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="CA clearance letter (PDF, up to 10 MB)">
          <input type="file" accept="application/pdf" required onChange={(e) => choose(e.target.files?.[0])} className={inputClass + " py-2.5"} />
        </Field>
        <Field label="Note (optional)">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} className={inputClass} />
        </Field>
        {error && <p role="alert" className="text-sm text-danger">{"⚠"} {error}</p>}
        <ModalFooter>
          <Button type="button" variant="secondary" magnetic={false} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" magnetic={false} disabled={!letter || saving}>
            {saving ? "Uploading..." : "Turn on"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
