"use client";

import { useState } from "react";
import { Plus, Check, X } from "lucide-react";
import { PageHeading, Table, Row, Cell, Empty, inputClass, StatusPill, Panel } from "@/components/portal/ui";
import { Modal } from "@/components/portal/Modal";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { useAuth } from "@/lib/auth";
import { PAYOUT_RAISE_ROLES } from "@/lib/rbac";
import { api, ApiError, type Approval, type ApprovalStage } from "@/lib/api";
import { formatINR, formatDate } from "@/lib/utils";
import { TEXT_MAX } from "@/lib/validation";
import { MonthFilter } from "@/components/portal/MonthFilter";
import { useMonth, withMonth } from "@/lib/month";
import { PORTAL_EVENTS, usePortalEvent } from "@/lib/events";
import { OutwardPaymentForm } from "@/components/portal/OutwardPaymentForm";

/**
 * The full payout / payment-approval flow - list, create, staged sign-off
 * (Head of Finance, CFO, and the CEO from Rs 10 lakh), and the Manager's release. Self-contained so it can power both
 * the standalone /portal/approvals page and the Invoices "Payout" tab.
 *
 * Pass `title`/`description` to render a PageHeading (standalone page); omit
 * them for a compact toolbar (tab usage).
 */
export function PayoutPanel({ title, description }: { title?: string; description?: string }) {
  const [month] = useMonth();
  const { data, loading, refetch } = useApi<Approval[]>(withMonth("/approvals", month));
  const [createOpen, setCreateOpen] = useState(false);
  const [active, setActive] = useState<Approval | null>(null);
  // Requests raised from the floating button elsewhere in the portal.
  usePortalEvent(PORTAL_EVENTS.paymentRequested, refetch);

  async function openDetail(id: number) {
    setActive(await api.get<Approval>(`/approvals/${id}`));
  }

  const newButton = (
    <Button size="sm" magnetic={false} onClick={() => setCreateOpen(true)}>
      <Plus className="h-4 w-4" /> New request
    </Button>
  );

  return (
    <div className="flex flex-col gap-8">
      {title ? (
        <PageHeading
          title={title}
          description={description}
          action={
            <div className="flex flex-wrap items-center gap-3">
              <MonthFilter />
              {newButton}
            </div>
          }
        />
      ) : (
        <div className="flex items-center justify-end">{newButton}</div>
      )}

      {data && data.length > 0 ? (
        <Table head={["Payee", "Amount", "Net payable", "Status", "Raised"]}>
          {data.map((a) => (
            <Row key={a.id} onClick={() => openDetail(a.id)}>
              <Cell className="font-medium">{a.payee_name}</Cell>
              <Cell>{formatINR(a.amount)}</Cell>
              <Cell>{formatINR(a.net_payable)}</Cell>
              <Cell>
                <StatusPill status={a.status} />
              </Cell>
              <Cell className="text-ink-40">{formatDate(a.created_at)}</Cell>
            </Row>
          ))}
        </Table>
      ) : (
        <Empty message={loading ? "Loading approvals…" : "No approval requests yet."} />
      )}

      <CreateApproval open={createOpen} onOpenChange={setCreateOpen} />
      {active && (
        <ApprovalDetail
          approval={active}
          onClose={() => setActive(null)}
          onChanged={async () => {
            await openDetail(active.id);
            refetch();
          }}
        />
      )}
    </div>
  );
}

/** Raise an outgoing payment for sign-off: against vendor bills, or to another payee. */
export function CreateApproval({ open, onOpenChange, vendorId }: { open: boolean; onOpenChange: (v: boolean) => void; vendorId?: number }) {
  return <OutwardPaymentForm open={open} onOpenChange={onOpenChange} vendorId={vendorId} />;
}

function ApprovalDetail({ approval, onClose, onChanged }: { approval: Approval; onClose: () => void; onChanged: () => void }) {
  const { user, hasRole } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState("");

  async function act(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/approvals/${approval.id}/${path}`, body);
      setComment("");
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  const s = approval.status;
  const stages = approval.stages ?? [];
  const waiting = stages.find((stage) => stage.state === "waiting");
  // One person signs at most one stage of a payout.
  const signedEarlier = !!user && stages.some((stage) => stage.state === "done" && stage.approver_id === user.id);
  const isWaitingOnMyRole = !!waiting && user?.role === waiting.role;
  // Maker-checker: the raiser signs no stage; on the old chain only the Head of Finance stage was barred.
  const oldChain = approval.approval_scheme === OLD_CHAIN_SCHEME;
  const raisedIt =
    !!user && approval.requested_by_id === user.id && (!oldChain || waiting?.key === "head_of_finance");
  const showDecision = isWaitingOnMyRole && !signedEarlier && !raisedIt;
  const showSubmit = (s === "Draft" || REJECTED_STATUSES.includes(s)) && hasRole(...PAYOUT_RAISE_ROLES);
  // After the last stage the Manager (or CFO/CEO) marks the payout paid.
  const showRelease = s === "Payment Ready" && hasRole("ADMIN_CEO", "CFO", "FINANCE_MANAGER");

  return (
    <Modal open onOpenChange={(v) => !v && onClose()} title={approval.payee_name} description={approval.purpose ?? "Payment approval"}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <StatusPill status={approval.status} />
          <span className="text-2xl font-extralight tabular-nums">{formatINR(approval.net_payable)}</span>
        </div>

        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          {[
            ["Gross amount", formatINR(approval.amount)],
            ["Tax deducted", formatINR(approval.tax_deductions)],
            ["Net payable", formatINR(approval.net_payable)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-2xl border border-line bg-white/50 p-4">
              <p className="text-xs text-ink-40">{k}</p>
              <p className="mt-1 font-medium tabular-nums">{v}</p>
            </div>
          ))}
        </div>
        {approval.bank_details && <p className="text-sm text-secondary">Bank · {approval.bank_details}</p>}
        {approval.payment_reference && (
          <div className="flex items-center gap-2 rounded-2xl border border-line bg-mist/50 px-4 py-3 text-sm">
            <span className="text-xs tracking-eyebrow text-secondary">Payment reference</span>
            <span className="font-medium tabular-nums">{approval.payment_reference}</span>
          </div>
        )}

        {stages.length > 0 && <StageChain stages={stages} />}

        {/* Actions */}
        {showDecision && waiting && (
          <Panel className="!rounded-2xl">
            <p className="mb-3 text-sm font-medium">{waiting.label} decision</p>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Add a comment (needed to reject)"
              maxLength={TEXT_MAX}
              rows={2}
              className={inputClass + " h-auto py-2.5"}
            />
            <div className="mt-3 flex gap-3">
              <Button size="sm" magnetic={false} disabled={busy} onClick={() => act("decide", { approve: true, comment })}>
                <Check className="h-4 w-4" /> Approve
              </Button>
              <Button size="sm" variant="secondary" magnetic={false} disabled={busy || !comment.trim()} onClick={() => act("decide", { approve: false, comment })}>
                <X className="h-4 w-4" /> Reject
              </Button>
            </div>
          </Panel>
        )}
        {isWaitingOnMyRole && raisedIt && waiting && (
          <p className="text-sm text-secondary">You raised this payout, so another {waiting.label} must approve it.</p>
        )}
        {isWaitingOnMyRole && !raisedIt && signedEarlier && waiting && (
          <p className="text-sm text-secondary">
            You approved an earlier stage of this payout, so another {waiting.label} must approve this one.
          </p>
        )}

        {showSubmit && (
          <Button size="sm" magnetic={false} disabled={busy} onClick={() => act("submit")}>
            Submit for approval
          </Button>
        )}
        {showRelease && (
          <Panel className="!rounded-2xl">
            <p className="text-sm font-medium">Complete payment</p>
            <p className="mt-1 text-xs text-secondary">Every approval stage is done. Make the payout, then mark it paid.</p>
            <div className="mt-3 flex justify-end">
              <Button size="sm" magnetic={false} disabled={busy} onClick={() => act("release", {})}>
                <Check className="h-4 w-4" /> Mark paid &amp; complete
              </Button>
            </div>
          </Panel>
        )}
        {error && <p className="text-sm text-danger">⚠ {error}</p>}

        {/* Audit trail */}
        <div>
          <p className="mb-3 text-xs tracking-eyebrow text-secondary">Approval audit trail</p>
          <ol className="relative flex flex-col gap-4 border-l border-line pl-5">
            {approval.actions?.length ? (
              approval.actions.map((a) => (
                <li key={a.id} className="relative">
                  <span className="metallic absolute -left-[26px] top-1 h-3 w-3 rounded-full" />
                  <p className="text-sm font-medium">{a.decision}</p>
                  <p className="text-xs text-ink-40">
                    {a.approver_name} · {a.approver_role} · {formatDate(a.created_at)}
                  </p>
                  {a.comments && <p className="mt-1 text-xs text-secondary">“{a.comments}”</p>}
                </li>
              ))
            ) : (
              <li className="text-sm text-ink-40">No actions yet.</li>
            )}
          </ol>
        </div>
      </div>
    </Modal>
  );
}

/** approval_scheme of a payout still on the old Head of Finance > CFO (> CEO) chain. */
const OLD_CHAIN_SCHEME = 1;

/** Payout statuses (ApprovalStatus in the backend) from which a payout can be submitted again. */
const REJECTED_STATUSES = ["OM Rejected", "CM Rejected", "Head of Finance Rejected", "CFO Rejected", "CEO Rejected"];

const STAGE_STATE_TEXT: Record<ApprovalStage["state"], string> = {
  done: "done",
  waiting: "waiting",
  rejected: "rejected",
  pending: "to come",
};

const STAGE_STATE_TONE: Record<ApprovalStage["state"], string> = {
  done: "text-success",
  waiting: "text-warning",
  rejected: "text-danger",
  pending: "text-ink-40",
};

/** The sign-off stages in order, e.g. "Head of Finance - done by X; CFO - waiting". */
function StageChain({ stages }: { stages: ApprovalStage[] }) {
  return (
    <div>
      <p className="mb-3 text-xs tracking-eyebrow text-secondary">Approval stages</p>
      <ol className="flex flex-col gap-2">
        {stages.map((stage, i) => (
          <li key={stage.key} className="flex flex-wrap items-baseline gap-x-2 rounded-2xl border border-line bg-white/50 px-4 py-3 text-sm">
            <span className="text-xs tabular-nums text-ink-40">{i + 1}.</span>
            <span className="font-medium">{stage.label}</span>
            <span className={STAGE_STATE_TONE[stage.state]}>
              - {STAGE_STATE_TEXT[stage.state]}
              {stage.state === "done" && stage.approver_name ? ` by ${stage.approver_name}` : ""}
            </span>
            {stage.state === "done" && stage.approved_at && (
              <span className="text-xs text-ink-40">{formatDate(stage.approved_at)}</span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
