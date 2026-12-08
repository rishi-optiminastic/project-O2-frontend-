"use client";

import { useCallback, useEffect, useState } from "react";
import { AgentSelect } from "@/components/portal/AgentSelect";
import { ReasonDialog } from "@/components/portal/ReasonDialog";
import { Badge, DataField, Empty, Field, Panel, Table, Row, Cell, inputClass } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { formatDate, formatINR } from "@/lib/utils";
import {
  changeInvoiceAgent,
  confirmAgentRate,
  getAgentEvents,
  type AgentEvent,
  type AgentOption,
} from "@/lib/api";

const KIND_LABEL: Record<AgentEvent["kind"], string> = {
  captured_at_issue: "Captured at issue",
  historical_rate_confirmed: "Historical rate confirmed",
  ceo_agent_change: "Agent changed by CEO",
  house_agent_zero: "House agent, 0% (backfill)",
};

const percent = (rate: number | null) => (rate === null ? "-" : `${rate}%`);
const amount = (value: number | null) => (value === null ? "-" : formatINR(value));

/** "Old -> new" when there is an old value, otherwise just the new one. */
const change = (oldValue: string, newValue: string, hasOld: boolean) => (hasOld ? `${oldValue} -> ${newValue}` : newValue);

interface Props {
  invoiceId: number;
  agentId: number;
  agentName: string;
  rate: number | null;
  commission: number | null;
  canConfirm: boolean;
  canChange: boolean;
  onChanged: () => void;
}

/** An issued invoice's agent commission: what was captured, confirm a historical rate, CEO agent change, history. */
export function AgentCommissionPanel({ invoiceId, agentId, agentName, rate, commission, canConfirm, canChange, onChanged }: Props) {
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [dialog, setDialog] = useState<"confirm" | "change" | null>(null);
  const [newRate, setNewRate] = useState("");
  const [newAgentId, setNewAgentId] = useState<number>(agentId);
  const { data: agents } = useApi<AgentOption[]>(canChange ? "/agents/options" : null);

  const load = useCallback(() => {
    getAgentEvents(invoiceId).then(setEvents).catch(() => setEvents([]));
  }, [invoiceId]);
  useEffect(load, [load]);

  async function done() {
    setDialog(null);
    load();
    onChanged();
  }

  const rateValid = newRate !== "" && Number(newRate) >= 0 && Number(newRate) <= 100;

  return (
    <Panel>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium tracking-eyebrow text-secondary">Agent commission</h2>
        <div className="flex gap-2">
          {rate === null && canConfirm && (
            <Button size="sm" variant="secondary" magnetic={false} onClick={() => setDialog("confirm")}>
              Confirm rate
            </Button>
          )}
          {canChange && (
            <Button size="sm" variant="secondary" magnetic={false} onClick={() => setDialog("change")}>
              Change agent
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-3">
        <DataField label="Agent" value={agentName} />
        {rate === null ? (
          <DataField label="Captured rate" value={<Badge tone="warning">Rate not captured</Badge>} />
        ) : (
          <>
            <DataField label="Captured rate" value={`${rate}%`} />
            <DataField label="Commission" value={formatINR(commission ?? 0)} mono />
          </>
        )}
      </div>

      <div className="mt-6">
        {events.length === 0 ? (
          <Empty message="No agent history yet." />
        ) : (
          <Table head={["When", "Change", "Rate", "Commission", "Reason", "By"]}>
            {events.map((e) => (
              <Row key={e.id}>
                <Cell className="text-ink-40">{formatDate(e.created_at)}</Cell>
                <Cell>
                  {KIND_LABEL[e.kind] ?? e.kind}
                  <span className="block text-xs text-secondary">
                    {e.old_agent_name ? `${e.old_agent_name} -> ${e.new_agent_name ?? "-"}` : (e.new_agent_name ?? "-")}
                  </span>
                </Cell>
                <Cell className="tabular-nums">{change(percent(e.old_rate), percent(e.new_rate), e.old_rate !== null)}</Cell>
                <Cell className="tabular-nums">{change(amount(e.old_amount), amount(e.new_amount), e.old_amount !== null)}</Cell>
                <Cell className="max-w-[240px] whitespace-normal text-secondary">{e.reason ?? "-"}</Cell>
                <Cell className="text-secondary">{e.user_name ?? "-"}</Cell>
              </Row>
            ))}
          </Table>
        )}
      </div>

      {dialog === "confirm" && (
        <ReasonDialog
          title="Confirm historical rate"
          description="This invoice was issued before the agent rate was captured. The rate and commission are recorded with your reason."
          submitLabel="Confirm rate"
          canSubmit={rateValid}
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await confirmAgentRate(invoiceId, Number(newRate), reason);
            await done();
          }}
        >
          <Field label="Rate (%)">
            <input type="number" min={0} max={100} step="0.0001" required value={newRate} onChange={(e) => setNewRate(e.target.value)} className={inputClass} />
          </Field>
        </ReasonDialog>
      )}
      {dialog === "change" && (
        <ReasonDialog
          title="Change agent"
          description="Changes the agent on this issued invoice. The change is recorded with your reason."
          submitLabel="Change agent"
          canSubmit={newAgentId !== agentId}
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await changeInvoiceAgent(invoiceId, newAgentId, reason);
            await done();
          }}
        >
          <Field label="New agent">
            <AgentSelect options={agents} value={newAgentId} onValueChange={setNewAgentId} />
          </Field>
        </ReasonDialog>
      )}
    </Panel>
  );
}
