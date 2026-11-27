"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { PortalShell } from "@/components/portal/PortalShell";
import { Empty, Panel } from "@/components/portal/ui";
import { useAuth } from "@/lib/auth";
import { api, ApiError } from "@/lib/api";
import { PLUGINS_PAGE, takeGoogleReturnPath } from "@/components/portal/assistant/google";

/** Google sends the user back here after sign-in. The code is passed to the API, then back where they started. */
export default function GoogleReturnPage() {
  const { hasRole } = useAuth();
  return (
    <PortalShell>
      {hasRole("ADMIN_CEO", "CFO") ? <GoogleReturn /> : <Empty message="Ask O2 is for the CEO and CFO." />}
    </PortalShell>
  );
}

function GoogleReturn() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  // A Google code works once; React can run this effect twice in development.
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    // Drop the one-time code from the address bar and history.
    window.history.replaceState(null, "", window.location.pathname);
    if (params.get("error") || !code || !state) {
      queueMicrotask(() => setError(params.get("error") === "access_denied" ? "Google sign-in was cancelled." : "Google did not send a sign-in code."));
      return;
    }
    api
      .post("/assistant/google/connect", { code, state })
      .then(() => router.replace(takeGoogleReturnPath()))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Google could not be connected. Try again."));
  }, [router]);

  return (
    <div className="mx-auto max-w-md pt-[12vh]">
      <Panel className="flex flex-col items-center gap-3 p-8 text-center">
        {error ? (
          <>
            <p role="alert" className="text-sm text-danger">⚠ {error}</p>
            <Link href={PLUGINS_PAGE} className="text-sm font-medium underline-offset-4 hover:underline">
              Back to Plugins
            </Link>
          </>
        ) : (
          <p className="flex items-center gap-2 text-sm text-secondary">
            <Loader2 className="h-4 w-4 animate-spin" /> Connecting your Google account…
          </p>
        )}
      </Panel>
    </div>
  );
}
