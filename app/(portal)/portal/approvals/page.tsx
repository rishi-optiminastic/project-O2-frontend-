"use client";

import { PortalShell } from "@/components/portal/PortalShell";
import { PayoutPanel } from "@/components/portal/PayoutPanel";

export default function ApprovalsPage() {
  return (
    <PortalShell>
      <PayoutPanel
        title="Payment Approvals"
        description="Head of Finance, then CFO, then CEO from Rs 10 lakh. Then the payment is marked paid."
      />
    </PortalShell>
  );
}
