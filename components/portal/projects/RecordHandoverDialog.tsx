"use client";

import { useState } from "react";
import { AgentSelect } from "@/components/portal/AgentSelect";
import { Field, inputClass } from "@/components/portal/ui";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { NAME_MAX, NUMBER_RULES, indiaToday } from "@/lib/validation";
import { ApiError, recordHandover, type AgentOption } from "@/lib/api";

/** Record cash handed to a referral agent. The in-house agent never receives a handover. */
export function RecordHandoverDialog({ projectId, onDone, onClose }: { projectId: number; onDone: () => void; onClose: () => void }) {
  const { data } = useApi<AgentOption[]>("/agents/options");
  const agents = data ? data.filter((a) => !a.is_house) : data;
  const [agentId, setAgentId] = useState<number>();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(indiaToday());
  const [receivedBy, setReceivedBy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const ready = agentId !== undefined && Number(amount) > 0 && date !== "" && date <= indiaToday() && receivedBy.trim() !== "";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      await recordHandover(projectId, { agent_id: agentId, amount: Number(amount), handover_date: date, received_by: receivedBy.trim() });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not record the handover");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onOpenChange={(open) => !open && onClose()} title="Record handover" description="Cash handed to a referral agent: their taxable amount plus commission.">
      <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Agent">
          <AgentSelect options={agents} name="agent" value={agentId} onValueChange={setAgentId} />
        </Field>
        <Field label="Amount (₹)">
          <input {...NUMBER_RULES.positiveMoney} required value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Date">
          <input type="date" required max={indiaToday()} value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Received by">
          <input required maxLength={NAME_MAX} value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} className={inputClass} />
        </Field>
        {error && <p role="alert" className="text-sm text-danger sm:col-span-2">{"⚠"} {error}</p>}
        <ModalFooter>
          <Button type="button" variant="secondary" magnetic={false} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" magnetic={false} disabled={!ready || saving}>
            {saving ? "Saving..." : "Record handover"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
