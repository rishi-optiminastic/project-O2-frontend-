"use client";

import { useState } from "react";
import { FileText, Loader2, Sparkles, X } from "lucide-react";
import { api, ApiError, type BillReading } from "@/lib/api";
import { cn } from "@/lib/utils";

export const BILL_ACCEPT = "application/pdf,image/png,image/jpeg,image/webp";

/**
 * The vendor's bill file, picked first. Picking it reads the bill with the AI model and hands the
 * result to the form to fill in. The file itself is attached to the bill when it is saved.
 */
export function BillFilePicker({
  vendorId,
  file,
  onFile,
  onRead,
  onReadFailed,
}: {
  vendorId: number;
  file: File | null;
  onFile: (file: File | null) => void;
  onRead: (reading: BillReading) => void;
  /** The file is kept but could not be read: the form asks for the details itself. */
  onReadFailed?: () => void;
}) {
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "warn"; lines: string[] } | null>(null);

  async function pick(picked: File | null) {
    onFile(picked);
    setMessage(null);
    if (!picked) return;
    setReading(true);
    try {
      const result = await api.upload<BillReading>(`/vendors/${vendorId}/invoices/read`, picked);
      onRead(result);
      setMessage({ tone: result.notes.length ? "warn" : "info", lines: ["Read from the invoice.", ...result.notes] });
    } catch (err) {
      setMessage({ tone: "warn", lines: [err instanceof ApiError ? err.message : "The invoice could not be read. Enter the details asked for below."] });
      onReadFailed?.();
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <label
        className={cn(
          "flex cursor-pointer items-center gap-3 rounded-2xl border border-dashed border-line bg-mist/40 px-4 py-3 transition-colors hover:border-foreground/30",
          reading && "pointer-events-none opacity-70",
        )}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-background" aria-hidden>
          {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : file ? <FileText className="h-4 w-4" /> : <Sparkles className="h-4 w-4 text-[#3f6fd6]" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {reading ? "Reading the invoice…" : file ? file.name : "Upload the vendor's invoice (required)"}
          </span>
          <span className="block text-xs text-ink-40">
            {file ? "Pick another file to read it again." : "PDF or image. The invoice number, date, supplier and UPS code amounts are filled in for you."}
          </span>
        </span>
        <input
          type="file"
          accept={BILL_ACCEPT}
          className="sr-only"
          onChange={(e) => {
            void pick(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        {file && !reading && (
          <button
            type="button"
            aria-label="Remove the invoice file"
            onClick={(e) => {
              e.preventDefault();
              onFile(null);
              setMessage(null);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full text-ink-40 hover:bg-background hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </label>
      {message && (
        <ul role="status" className={cn("flex flex-col gap-0.5 text-xs", message.tone === "warn" ? "text-warning" : "text-secondary")}>
          {message.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
