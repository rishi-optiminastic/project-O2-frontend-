"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { Sparkles, X } from "lucide-react";
import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { askAgentHref, stuckQuestion } from "@/components/portal/assistant/askAgent";
import { useAuth } from "@/lib/auth";

/**
 * A dialog. A single click outside does nothing, so a stray click never throws away
 * a half-filled form; double-click outside, press Esc or use the close button to close it.
 * The CEO and CFO also see "Stuck? Ask the agent", which opens Ask O2 with a question about this dialog.
 */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  size = "md",
  stacked = false,
  askAgent = true,
  children,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description?: string;
  /** "wide" fits forms laid out four fields across. */
  size?: "md" | "wide";
  /** Opened on top of another dialog: a heavier overlay hides the one beneath. */
  stacked?: boolean;
  /** False hides the "Ask the agent" link, for dialogs inside Ask O2 itself. */
  askAgent?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          onDoubleClick={() => onOpenChange(false)}
          className={
            "fixed inset-0 " + (stacked ? "z-[130] bg-foreground/40 backdrop-blur-xl" : "z-[120] bg-foreground/25 backdrop-blur-sm")
          }
        />
        <Dialog.Content
          className={
            "fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 focus:outline-none " +
            (stacked ? "z-[131] " : "z-[121] ") +
            (size === "wide" ? "w-[min(94vw,1080px)]" : "w-[min(92vw,640px)]")
          }
          onInteractOutside={(e) => e.preventDefault()}
          asChild
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="glass-strong flex max-h-[88vh] flex-col overflow-hidden rounded-3xl"
          >
            {/* Pinned header — stays visible while the body scrolls */}
            <div className="flex items-start justify-between gap-6 border-b border-line/50 px-7 py-5">
              <div>
                <Dialog.Title className="text-xl font-light tracking-tight">{title}</Dialog.Title>
                {description && (
                  <Dialog.Description className="mt-1 text-sm font-light text-secondary">
                    {description}
                  </Dialog.Description>
                )}
                {askAgent && <AskAgentLink title={title} />}
              </div>
              <Dialog.Close className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line text-ink-40 transition-colors hover:bg-foreground/[0.05] hover:text-foreground">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>
            {/* Scrollable body. A footer pins to its bottom edge, so it drops the bottom padding. */}
            {/* data-lenis-prevent: let the wheel scroll this body instead of the root Lenis scroller. */}
            <div
              data-lenis-prevent
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-7 py-6 has-[[data-modal-footer]]:pb-0"
            >
              {children}
            </div>
          </motion.div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** "Stuck? Ask the agent": opens Ask O2 in a new chat with a question about this dialog. */
function AskAgentLink({ title }: { title: string }) {
  const { hasRole } = useAuth();
  if (!hasRole("ADMIN_CEO", "CFO")) return null;
  return (
    <p className="mt-2 text-xs text-ink-40">
      Stuck?{" "}
      <Link
        href={askAgentHref(stuckQuestion(title))}
        className="inline-flex items-center gap-1 font-medium text-[#2f5bc0] underline-offset-4 hover:underline"
      >
        <Sparkles className="h-3 w-3" aria-hidden />
        Try asking the agent
      </Link>
    </p>
  );
}

/**
 * Sticky action bar for modal forms — pins the Cancel / Save buttons to the
 * bottom of the dialog so they're always reachable, even on long forms.
 * Place it as the last child of a form; it spans the full width of grid forms.
 */
export function ModalFooter({ children }: { children: ReactNode }) {
  return (
    <div data-modal-footer className="sticky bottom-0 -mx-7 mt-6 flex justify-end gap-3 border-t border-line/50 bg-white/80 px-7 py-4 backdrop-blur-md col-span-full">
      {children}
    </div>
  );
}
