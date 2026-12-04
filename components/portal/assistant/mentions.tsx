"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, FileText, FolderKanban, ReceiptText, ShieldCheck, Truck, Users, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A record picked from the "/" menu. In the message it is written as a short token,
 * `@[Reliance](client:1)`, which the agent is told how to read; on screen it is a chip.
 */
export type MentionKind = "client" | "vendor" | "invoice" | "vendor_invoice" | "project" | "approval";

export interface Mention {
  kind: MentionKind;
  id: number;
  label: string;
}

const KINDS: Record<MentionKind, { icon: LucideIcon; href: (id: number) => string | null; noun: string }> = {
  client: { icon: Users, href: (id) => `/portal/clients/${id}`, noun: "Client" },
  vendor: { icon: Truck, href: (id) => `/portal/vendors/${id}`, noun: "Vendor" },
  invoice: { icon: FileText, href: (id) => `/portal/invoices/${id}`, noun: "Client invoice" },
  vendor_invoice: { icon: ReceiptText, href: () => null, noun: "Vendor invoice" },
  project: { icon: FolderKanban, href: (id) => `/portal/projects/${id}`, noun: "Project" },
  approval: { icon: ShieldCheck, href: () => "/portal/approvals", noun: "Payment request" },
};

const MAX_LABEL = 120;
const COPIED_MS = 1500;
const MENTION_RE = /@\[([^\]\n]{1,120})\]\((client|vendor|invoice|vendor_invoice|project|approval):(\d+)\)/g;

export function mentionKey(m: Mention): string {
  return `${m.kind}:${m.id}`;
}

/** The token written into the message. Brackets are dropped from the label so it cannot break the token. */
export function mentionToken(m: Mention): string {
  const label = m.label.replace(/[[\]()\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_LABEL) || m.kind;
  return `@[${label}](${m.kind}:${m.id})`;
}

/** The message split into plain text and mentions, in order. */
export function splitMentions(text: string): (string | Mention)[] {
  const parts: (string | Mention)[] = [];
  let last = 0;
  for (const match of text.matchAll(MENTION_RE)) {
    const at = match.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    parts.push({ label: match[1], kind: match[2] as MentionKind, id: Number(match[3]) });
    last = at + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** The message as a person would write it: each mention becomes its name. Used for copying. */
export function plainText(text: string): string {
  return text.replace(MENTION_RE, (_, label: string) => label);
}

/** A highlighted record chip. Links to the record when it has a page; removable in the composer. */
export function MentionChip({ mention, inverted = false, onRemove }: { mention: Mention; inverted?: boolean; onRemove?: () => void }) {
  const { icon: Icon, href, noun } = KINDS[mention.kind];
  const link = onRemove ? null : href(mention.id);
  const tone = inverted
    ? "border-background/25 bg-background/15 text-background"
    : "border-[#3f6fd6]/30 bg-[#3f6fd6]/10 text-[#2f5bc0]";
  const body = (
    <>
      <Icon className="h-3 w-3 shrink-0" aria-hidden />
      <span className="truncate">{mention.label}</span>
    </>
  );
  const chip = cn(
    "inline-flex max-w-[16rem] items-center gap-1 rounded-md border px-1.5 py-0.5 align-middle text-xs font-medium leading-tight",
    tone,
  );

  if (onRemove) {
    return (
      <span className={chip} title={`${noun}: ${mention.label}`}>
        {body}
        <button type="button" onClick={onRemove} aria-label={`Remove ${mention.label}`} className="ml-0.5 rounded opacity-70 hover:opacity-100">
          <X className="h-3 w-3" />
        </button>
      </span>
    );
  }
  if (link) {
    return (
      <Link href={link} title={`Open ${noun.toLowerCase()} ${mention.label}`} className={cn(chip, "hover:underline")}>
        {body}
      </Link>
    );
  }
  return (
    <span className={chip} title={`${noun}: ${mention.label}`}>
      {body}
    </span>
  );
}

/** Message text with every mention shown as a chip. */
export function MessageText({ text, inverted = false }: { text: string; inverted?: boolean }) {
  return (
    <>
      {splitMentions(text).map((part, i) =>
        typeof part === "string" ? part : <MentionChip key={`${mentionKey(part)}-${i}`} mention={part} inverted={inverted} />,
      )}
    </>
  );
}

/** Copies the message (mentions as their names), like ChatGPT's copy button. */
export function CopyButton({ text, className }: { text: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(plainText(text));
      setState("copied");
    } catch {
      setState("failed");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), COPIED_MS);
  }

  const label = state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy";
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-lg px-1.5 text-xs text-ink-40 transition-colors hover:bg-mist hover:text-foreground",
        className,
      )}
    >
      {state === "copied" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {state !== "idle" && <span>{label}</span>}
    </button>
  );
}
