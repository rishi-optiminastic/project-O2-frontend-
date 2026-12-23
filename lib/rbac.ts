import type { Role } from "@/lib/api";

/**
 * Per-module access control, from the "User Access" section of the requirements sheet.
 * Keep this in sync with the backend guards in `app/core/rbac.py`.
 * Every role sees the Dashboard. Any portal path NOT listed here is open to every role.
 *
 *   Module                   Admin CFO  HO   CM   OM   Ops  Exec
 *   Projects, Vendors,         ✓    ✓    -    -    -    -    ✓
 *     Invoices, Clients
 *   Cash                       ✓    ✓    -    -    ✓    ✓    -   (Ops: no Agents tab)
 *   Banks                      ✓    ✓    ✓    ✓    ✓    -    -
 *   Taxation                   ✓    ✓    -    ✓    -    -    -
 *   Verification               ✓    ✓    ✓    -    ✓    -    -
 *   Approvals                  ✓    ✓    ✓    ✓    ✓    -    -
 *   Agents, Services, Reports  ✓    ✓    -    -    -    -    -
 *   Ask O2                     ✓    ✓    -    -    -    -    -
 *   Admin (team), Audit Trail  ✓    -    -    -    -    -    -
 */
export const LEADERS: Role[] = ["ADMIN_CEO", "CFO"];
/** Projects, Vendors, Invoices and Clients: open, create and edit. */
export const WORK_ROLES: Role[] = [...LEADERS, "FINANCE_EXECUTIVE"];
/** Raise and submit vendor payouts. */
export const PAYOUT_RAISE_ROLES: Role[] = WORK_ROLES;
/** Open the Approvals page: leaders plus the OM, CM and Head of Finance, who sign stages. */
export const APPROVALS_VIEW_ROLES: Role[] = [...LEADERS, "COORDINATOR", "COMPLIANCE_MANAGER", "FINANCE_MANAGER"];
/** Mark an approved payout paid. */
export const RELEASE_ROLES: Role[] = [...LEADERS, "FINANCE_MANAGER", "COORDINATOR"];
const TAXATION_ROLES: Role[] = [...LEADERS, "COMPLIANCE_MANAGER"];
const BANK_ROLES: Role[] = [...LEADERS, "COORDINATOR", "COMPLIANCE_MANAGER", "FINANCE_MANAGER"];
const VERIFICATION_ROLES: Role[] = [...LEADERS, "COORDINATOR", "FINANCE_MANAGER"];
/** Approve a proforma (sends it to the client) and issue a tax invoice. */
export const INVOICE_SIGN_ROLES: Role[] = LEADERS;

const RESTRICTED: { prefix: string; roles: Role[] }[] = [
  { prefix: "/portal/invoices", roles: WORK_ROLES },
  { prefix: "/portal/clients", roles: WORK_ROLES },
  { prefix: "/portal/vendors", roles: WORK_ROLES },
  { prefix: "/portal/projects", roles: WORK_ROLES },
  { prefix: "/portal/cash", roles: [...LEADERS, "COORDINATOR", "OPERATIONS"] },
  { prefix: "/portal/agents", roles: LEADERS },
  { prefix: "/portal/services", roles: LEADERS },
  { prefix: "/portal/reports", roles: LEADERS },
  { prefix: "/portal/banks", roles: BANK_ROLES },
  { prefix: "/portal/taxation", roles: TAXATION_ROLES },
  { prefix: "/portal/verification", roles: VERIFICATION_ROLES },
  { prefix: "/portal/approvals", roles: APPROVALS_VIEW_ROLES },
  { prefix: "/portal/audit", roles: ["ADMIN_CEO"] },
  { prefix: "/portal/team", roles: ["ADMIN_CEO"] },
  { prefix: "/portal/assistant", roles: LEADERS },
];

/** True if the given role may see/open the given portal path. */
export function canAccessPath(role: Role, pathname: string): boolean {
  const rule = RESTRICTED.find(
    (r) => pathname === r.prefix || pathname.startsWith(r.prefix + "/"),
  );
  return rule ? rule.roles.includes(role) : true;
}

/** Cash settlement roles. Keep in sync with `app/core/rbac.py`. Ops and the OM record cash. */
export const CASH_RECORD_ROLES: Role[] = [...LEADERS, "COORDINATOR", "OPERATIONS"];
/** The Agents tab on Cash: add and edit cash agents. */
export const CASH_AGENT_ROLES: Role[] = [...LEADERS, "COORDINATOR"];
/** Correct older receipts, verify a handover slip. */
export const HISTORY_ROLES: Role[] = [...LEADERS, "COORDINATOR"];
/** Void a cash entry or an agent cash handover: Admin only. */
export const VOID_ROLES: Role[] = ["ADMIN_CEO"];
export const RECONCILE_ROLES: Role[] = LEADERS;
export const FINALIZE_ROLES: Role[] = ["ADMIN_CEO", "CFO"];
export const REOPEN_ROLES: Role[] = ["ADMIN_CEO"];
/** Change the agent on an issued invoice. */
export const AGENT_CHANGE_ROLES: Role[] = ["ADMIN_CEO"];
