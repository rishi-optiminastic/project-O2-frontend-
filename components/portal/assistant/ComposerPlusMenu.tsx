"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, FileSpreadsheet, FolderOpen, Loader2, Mail, Paperclip, Plug, Plus, type LucideIcon } from "lucide-react";
import { GOOGLE_STATUS_PATH, GoogleMark, PLUGINS_PAGE, startGoogleSignIn } from "@/components/portal/assistant/google";
import { useApi } from "@/lib/useApi";
import { cn } from "@/lib/utils";
import { ApiError, type AssistantGoogleStatus } from "@/lib/api";

const ASSISTANT_PAGE = "/portal/assistant";
/** One Google sign-in covers all three. */
const GOOGLE_APPS: { icon: LucideIcon; name: string; detail: string }[] = [
  { icon: Mail, name: "Gmail", detail: "Read, send and reply" },
  { icon: FileSpreadsheet, name: "Google Sheets", detail: "Read, add and change rows" },
  { icon: FolderOpen, name: "Google Drive", detail: "Find, upload and tidy files" },
];

const itemClass =
  "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors hover:bg-mist focus-visible:bg-mist focus-visible:outline-none disabled:opacity-60";

/** The "+" in the composer: attach a file, or connect Gmail, Sheets and Drive for the Finance Agent. */
export function ComposerPlusMenu({ onAttach }: { onAttach: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const { data: google } = useApi<AssistantGoogleStatus>(GOOGLE_STATUS_PATH);

  useEffect(() => {
    if (!open) return;
    function onPointer(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function connectGoogle() {
    setBusy(true);
    setError(null);
    try {
      await startGoogleSignIn(ASSISTANT_PAGE);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Google sign-in could not start.");
      setBusy(false);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label="Attach or connect apps"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-mist hover:text-foreground",
          open && "bg-mist text-foreground",
        )}
      >
        <Plus className={cn("h-4 w-4 transition-transform", open && "rotate-45")} />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Attach or connect apps"
          className="absolute bottom-full left-0 z-30 mb-2 w-80 rounded-2xl border border-line bg-background p-1.5 shadow-[0_18px_40px_-20px_rgba(15,23,42,0.35)]"
        >
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              setOpen(false);
              onAttach();
            }}
          >
            <Paperclip className="h-4 w-4 text-secondary" aria-hidden />
            <span>Attach a file</span>
          </button>

          <div className="my-1.5 border-t border-line/70" />
          <p className="flex items-center gap-1.5 px-3 pb-1 pt-0.5 text-xs text-ink-40">
            <GoogleMark className="h-3 w-3" />
            {google?.connected ? `Connected as ${google.email}` : "Connect apps"}
          </p>
          {GOOGLE_APPS.map(({ icon: Icon, name, detail }) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              disabled={busy || !google?.configured || google.connected}
              onClick={() => void connectGoogle()}
              className={cn(itemClass, "disabled:hover:bg-transparent")}
            >
              <Icon className="h-4 w-4 text-secondary" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block">{name}</span>
                <span className="block truncate text-xs text-ink-40">{detail}</span>
              </span>
              <GoogleState status={google} busy={busy} />
            </button>
          ))}
          {google && !google.configured && (
            <p className="px-3 pb-1 pt-1 text-xs text-ink-40">Google is not set up on the server yet.</p>
          )}
          {error && (
            <p role="alert" className="px-3 pb-1 pt-1 text-xs text-danger">
              ⚠ {error}
            </p>
          )}

          <div className="my-1.5 border-t border-line/70" />
          <Link href={PLUGINS_PAGE} role="menuitem" className={itemClass} onClick={() => setOpen(false)}>
            <Plug className="h-4 w-4 text-secondary" aria-hidden />
            <span>Manage plugins</span>
          </Link>
        </div>
      )}
    </div>
  );
}

function GoogleState({ status, busy }: { status: AssistantGoogleStatus | null | undefined; busy: boolean }) {
  if (!status) return null;
  if (status.connected) return <Check className="h-4 w-4 text-success" aria-label="Connected" />;
  if (!status.configured) return <span className="text-xs text-ink-40">Not set up</span>;
  if (busy) return <Loader2 className="h-4 w-4 animate-spin text-secondary" aria-label="Opening Google" />;
  return <span className="text-xs font-medium text-[#2f5bc0]">Connect</span>;
}
