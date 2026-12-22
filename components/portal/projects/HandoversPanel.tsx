"use client";

import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { ReasonDialog } from "@/components/portal/ReasonDialog";
import { RecordHandoverDialog } from "@/components/portal/projects/RecordHandoverDialog";
import { Badge, Cell, Empty, Row, Table, type Tone } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/lib/auth";
import { CASH_RECORD_ROLES, HISTORY_ROLES, VOID_ROLES } from "@/lib/rbac";
import { formatDate, formatINR } from "@/lib/utils";
import {
  ApiError,
  downloadHandoverSlip,
  uploadHandoverSlip,
  verifyHandoverSlip,
  voidHandover,
  type Handover,
  type HandoverState,
} from "@/lib/api";

const STATE: Record<HandoverState, { label: string; tone: Tone }> = {
  handed_over: { label: "Handed over", tone: "neutral" },
  slip_uploaded: { label: "Slip uploaded", tone: "info" },
  slip_verified: { label: "Slip verified", tone: "success" },
  voided: { label: "Voided", tone: "danger" },
};

const SLIP_ACCEPT = "application/pdf,image/*";

/** Cash handed to referral agents, with the signed slip's upload, verification and voiding. */
export function HandoversPanel({
  projectId,
  handovers,
  finalized,
  onChanged,
}: {
  projectId: number;
  handovers: Handover[];
  finalized: boolean;
  onChanged: () => void;
}) {
  const { user, hasRole } = useAuth();
  const canRecord = hasRole(...CASH_RECORD_ROLES) && !finalized;
  const canReview = hasRole(...HISTORY_ROLES) && !finalized;
  const canVoid = hasRole(...VOID_ROLES) && !finalized;
  const [recording, setRecording] = useState(false);
  const [voiding, setVoiding] = useState<Handover>();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number>();
  const uploadFor = useRef<Handover | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function run(handover: Handover, action: () => Promise<unknown>) {
    setBusyId(handover.id);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not complete the action");
    } finally {
      setBusyId(undefined);
    }
  }

  function chooseSlip(handover: Handover) {
    uploadFor.current = handover;
    fileInput.current?.click();
  }

  function slipChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const handover = uploadFor.current;
    e.target.value = "";
    if (file && handover) run(handover, () => uploadHandoverSlip(projectId, handover.id, file));
  }

  // The person who uploaded a slip cannot also verify it.
  const uploadedByMe = (h: Handover) => user !== null && (h.slip_uploaded_by_id === user.id || h.slip_uploaded_by_name === user.name);

  return (
    <section className="flex flex-col gap-4" aria-label="Handovers to agents">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium tracking-eyebrow text-secondary">Handovers to agents</h2>
        {canRecord && (
          <Button size="sm" magnetic={false} onClick={() => setRecording(true)}>
            <Plus className="h-4 w-4" /> Record handover
          </Button>
        )}
      </div>
      <input ref={fileInput} type="file" accept={SLIP_ACCEPT} hidden onChange={slipChosen} />
      {error && <p role="alert" className="text-sm text-danger">{"⚠"} {error}</p>}

      {handovers.length === 0 ? (
        <Empty message="No handovers recorded for this project." />
      ) : (
        <Table head={["Agent", "Amount", "Date", "Received by", "State", ""]}>
          {handovers.map((h) => {
            const voided = h.state === "voided";
            const state = STATE[h.state];
            const busy = busyId === h.id;
            return (
              <Row key={h.id}>
                <Cell className={voided ? "line-through text-ink-40" : "font-medium"}>{h.agent_name}</Cell>
                <Cell className={`tabular-nums ${voided ? "line-through text-ink-40" : ""}`}>{formatINR(h.amount)}</Cell>
                <Cell className="text-ink-40">{formatDate(h.handover_date)}</Cell>
                <Cell className="text-secondary">{h.received_by}</Cell>
                <Cell>
                  <Badge tone={state.tone}>{state.label}</Badge>
                  {voided && h.void_reason && <span className="block max-w-[220px] whitespace-normal text-xs text-secondary">{h.void_reason}</span>}
                </Cell>
                <Cell>
                  {!voided && (
                    <div className="flex flex-wrap gap-2">
                      {h.slip_name && (
                        <Button size="sm" variant="secondary" magnetic={false} disabled={busy} onClick={() => run(h, () => downloadHandoverSlip(projectId, h))}>
                          View slip
                        </Button>
                      )}
                      {canRecord && h.state !== "slip_verified" && (
                        <Button size="sm" variant="secondary" magnetic={false} disabled={busy} onClick={() => chooseSlip(h)}>
                          {h.slip_name ? "Replace slip" : "Upload slip"}
                        </Button>
                      )}
                      {canReview && h.state === "slip_uploaded" && !uploadedByMe(h) && (
                        <Button size="sm" magnetic={false} disabled={busy} onClick={() => run(h, () => verifyHandoverSlip(projectId, h.id))}>
                          Verify slip
                        </Button>
                      )}
                      {canVoid && (
                        <Button size="sm" variant="secondary" magnetic={false} disabled={busy} onClick={() => setVoiding(h)}>
                          Void
                        </Button>
                      )}
                    </div>
                  )}
                </Cell>
              </Row>
            );
          })}
        </Table>
      )}

      {recording && (
        <RecordHandoverDialog
          projectId={projectId}
          onClose={() => setRecording(false)}
          onDone={() => {
            setRecording(false);
            onChanged();
          }}
        />
      )}
      {voiding && (
        <ReasonDialog
          title="Void handover"
          description={`${formatINR(voiding.amount)} to ${voiding.agent_name}. It stays on record, marked void.`}
          submitLabel="Void handover"
          onClose={() => setVoiding(undefined)}
          onSubmit={async (reason) => {
            await voidHandover(projectId, voiding.id, reason);
            setVoiding(undefined);
            onChanged();
          }}
        />
      )}
    </section>
  );
}
