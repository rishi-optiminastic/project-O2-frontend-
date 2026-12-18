"use client";

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { FloatingOrb } from "@/components/orb/FloatingOrb";
import { Logo } from "@/components/ui/Logo";

/** The full-screen card the sign-in, invite and password pages sit in. */
export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <div className="grain relative flex min-h-screen items-center justify-center overflow-hidden px-6">
      <FloatingOrb size="min(60vw, 680px)" variant="hero" speed={18} interactive parallax={40} className="-right-32 top-1/4" opacity={0.8} />
      <motion.div
        initial={{ opacity: 0, y: 20, filter: "blur(12px)" }}
        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        className="glass-strong relative z-10 w-full max-w-md rounded-3xl p-9"
      >
        <div className="mb-8 flex items-center gap-3">
          <Logo size={32} />
          <div>
            <p className="text-sm font-medium tracking-tight">Project O2</p>
            <p className="text-[11px] tracking-eyebrow text-ink-40">Finance Platform</p>
          </div>
        </div>
        {children}
      </motion.div>
    </div>
  );
}
