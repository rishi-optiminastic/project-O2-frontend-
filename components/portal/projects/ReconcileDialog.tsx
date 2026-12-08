"use client";

import { useState } from "react";
import { Field, inputClass } from "@/components/portal/ui";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { ApiError, formatDecimal, noteKey, reconcileSettlement, type SettlementStep } from "@/lib/api";

const stepId = (s: SettlementStep) => noteKey(s);

/** Short, over, and not-yet steps that have an expected value all need an explanation. */
const needsNote = (s: SettlementStep) =>
  s.status === "short" || s.status === "over" || (s.status === "not_yet" && s.expected !== null);

const stepSummary = (s: SettlementStep) =>
  s.status === "not_yet" ? `not yet, expected ${formatDecimal(s.expected)}` : `${s.status}, difference ${formatDecimal(s.difference)}`;

/** Reconcile: every short, over, or not-yet step needs a written note explaining the difference. */
export function ReconcileDialog({
  projectId,
  steps,
  onDone,
  onClose,
}: {
  projectId: number;
  steps: SettlementStep[];
  onDone: () => void;
  onClose: () => void;
}) {
  const off = steps.filter(needsNote);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ready = off.every((s) => (notes[stepId(s)] ?? "").trim() !== "");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, string> = {};
      for (const s of off) body[stepId(s)] = notes[stepId(s)].trim();
      await reconcileSettlement(projectId, body);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reconcile");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title="Reconcile settlement"
      description={off.length ? "Explain every step that does not match." : "Every step matches. Mark the settlement reconciled."}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        {off.map((s) => (
          <Field key={stepId(s)} label={`${s.label}${s.party ? ` - ${s.party}` : ""}: ${stepSummary(s)}`}>
            <textarea
              required
              rows={2}
              value={notes[stepId(s)] ?? ""}
              onChange={(e) => setNotes((cur) => ({ ...cur, [stepId(s)]: e.target.value }))}
              className={cn(inputClass, "h-auto py-2.5")}
            />
          </Field>
        ))}
        {error && <p role="alert" className="text-sm text-danger">{"⚠"} {error}</p>}
        <ModalFooter>
          <Button type="button" variant="secondary" magnetic={false} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" magnetic={false} disabled={!ready || saving}>
            {saving ? "Saving..." : "Reconcile"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
