"use client";

import { PortalShell } from "@/components/portal/PortalShell";
import { PayoutPanel } from "@/components/portal/PayoutPanel";

export default function ApprovalsPage() {
  return (
    <PortalShell>
      <PayoutPanel
        title="Payment Approvals"
        description="By amount: OM up to ₹1 lakh, then CM to ₹10 lakh, Head of Finance to ₹50 lakh, CFO to ₹1 crore and Admin above. Then the payment is marked paid."
      />
    </PortalShell>
  );
}
