import type { Role } from "@/lib/api";

/**
 * Per-module access control (Hierarchical model).
 *
 * Any portal path NOT listed here is open to every authenticated role.
 * Keep this in sync with the backend guards in `app/core/rbac.py`.
 *
 *   Module        CEO  CFO  Mgr  Exec  Coord  CM
 *   Agents         ✓    ✓    ✓    –     –    –
 *   Services       ✓    ✓    ✓    –     –    –   (everyone picks from the list on invoices)
 *   Projects       ✓    ✓    ✓    –     –    –   (edit and send work orders; every role views)
 *   Banks          ✓    ✓    ✓    –     ✓    ✓   (everyone picks from the list on receipts)
 *   Taxation       ✓    ✓    ✓    –     –    ✓
 *   Approvals      ✓    ✓    ✓    –     ✓    ✓   (OM and CM sign the first payout stages)
 *   Audit Trail    ✓    –    –    –     –
 *   Ask O2         ✓    ✓    –    –     –
 *   PI approval    ✓    ✓    –    –     ✓   (approve a proforma, which sends it to the client)
 *   (everything else: every role; the Coordinator only reads)
 */
const NON_EXEC: Role[] = ["ADMIN_CEO", "CFO", "FINANCE_MANAGER"];
/** Raise and submit payouts (the OM and CM only sign stages). */
export const PAYOUT_RAISE_ROLES: Role[] = NON_EXEC;
/** Open the Approvals page: NON_EXEC plus the OM (Coordinator) and CM, who sign the first stages. */
export const APPROVALS_VIEW_ROLES: Role[] = [...NON_EXEC, "COORDINATOR", "COMPLIANCE_MANAGER"];
const TAXATION_ROLES: Role[] = [...NON_EXEC, "COMPLIANCE_MANAGER"];
const BANK_ROLES: Role[] = [...NON_EXEC, "COORDINATOR", "COMPLIANCE_MANAGER"];

const RESTRICTED: { prefix: string; roles: Role[] }[] = [
  { prefix: "/portal/agents", roles: NON_EXEC },
  { prefix: "/portal/services", roles: NON_EXEC },
  { prefix: "/portal/banks", roles: BANK_ROLES },
  { prefix: "/portal/taxation", roles: TAXATION_ROLES },
  { prefix: "/portal/approvals", roles: APPROVALS_VIEW_ROLES },
  { prefix: "/portal/audit", roles: ["ADMIN_CEO"] },
  { prefix: "/portal/team", roles: ["ADMIN_CEO"] },
  { prefix: "/portal/assistant", roles: ["ADMIN_CEO", "CFO"] },
];

/** True if the given role may see/open the given portal path. */
export function canAccessPath(role: Role, pathname: string): boolean {
  const rule = RESTRICTED.find(
    (r) => pathname === r.prefix || pathname.startsWith(r.prefix + "/"),
  );
  return rule ? rule.roles.includes(role) : true;
}

/**
 * Cash settlement roles. Keep in sync with `app/core/rbac.py`.
 * Finance Executive may record cash and handovers, never void or correct them.
 */
export const CASH_RECORD_ROLES: Role[] = ["ADMIN_CEO", "CFO", "FINANCE_MANAGER", "FINANCE_EXECUTIVE"];
/** Correct, confirm a historical agent rate, verify a handover slip. */
export const HISTORY_ROLES: Role[] = ["ADMIN_CEO", "CFO", "FINANCE_MANAGER"];
/** Void a cash entry or an agent cash handover: Admin only. */
export const VOID_ROLES: Role[] = ["ADMIN_CEO"];
export const RECONCILE_ROLES: Role[] = ["CFO", "FINANCE_MANAGER"];
export const FINALIZE_ROLES: Role[] = ["ADMIN_CEO", "CFO"];
export const REOPEN_ROLES: Role[] = ["ADMIN_CEO"];
/** Change the agent on an issued invoice. */
export const AGENT_CHANGE_ROLES: Role[] = ["ADMIN_CEO"];
