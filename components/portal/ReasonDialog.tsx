"use client";

import { useState, type ReactNode } from "react";
import { Field, inputClass } from "@/components/portal/ui";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { Button } from "@/components/ui/Button";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * A dialog that asks for a required reason, with optional extra fields above it.
 * `onSubmit` receives the trimmed reason; a thrown ApiError is shown inside the dialog.
 * `canSubmit` lets the extra fields hold the button back until they are valid.
 */
export function ReasonDialog({
  title,
  description,
  submitLabel,
  reasonLabel = "Reason (required)",
  canSubmit = true,
  children,
  onSubmit,
  onClose,
}: {
  title: string;
  description?: string;
  submitLabel: string;
  reasonLabel?: string;
  canSubmit?: boolean;
  children?: ReactNode;
  onSubmit: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSubmit(reason.trim());
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onOpenChange={(open) => !open && onClose()} title={title} description={description}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {children}
        <Field label={reasonLabel}>
          <textarea required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={cn(inputClass, "h-auto py-2.5")} />
        </Field>
        {error && <p role="alert" className="text-sm text-danger">{"⚠"} {error}</p>}
        <ModalFooter>
          <Button type="button" variant="secondary" magnetic={false} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" magnetic={false} disabled={saving || !reason.trim() || !canSubmit}>
            {saving ? "Saving..." : submitLabel}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
