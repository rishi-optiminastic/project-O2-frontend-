/** Typed client for the Project O2 FastAPI backend. */

import { describeValidationErrors } from "@/lib/validation";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8009/api";

/** Only emails on this domain may sign up or be invited (mirrors backend WORKSPACE_EMAIL_DOMAIN). */
export const WORKSPACE_EMAIL_DOMAIN =
  process.env.NEXT_PUBLIC_WORKSPACE_EMAIL_DOMAIN ?? "optiminastic.com";

/** True if the email belongs to the workspace domain. */
export function isWorkspaceEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith("@" + WORKSPACE_EMAIL_DOMAIN.toLowerCase());
}

const TOKEN_KEY = "o2_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  // Skip ngrok's browser-warning interstitial when the app is served through a tunnel.
  headers.set("ngrok-skip-browser-warning", "true");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const res = await fetch(`${API_URL}${path}`, { ...init, headers });

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  if (!res.ok) {
    // A proxy or crash page is not JSON; fall back to the status line.
    const detail = (() => {
      try {
        return errorMessage(JSON.parse(text).detail);
      } catch {
        return "";
      }
    })();
    throw new ApiError(res.status, detail || res.statusText || "Request failed");
  }
  return (text ? JSON.parse(text) : null) as T;
}

function errorMessage(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return describeValidationErrors(detail);
  return detail ? JSON.stringify(detail) : "";
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined }),
  del: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  /** POST multipart form data (files and fields under names of the caller's choosing). */
  postForm: <T>(path: string, form: FormData) => request<T>(path, { method: "POST", body: form }),

  /** Download a file the API generates (e.g. a PDF) and save it under `filename`. */
  async download(path: string, filename: string) {
    const token = getToken();
    const res = await fetch(`${API_URL}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw new ApiError(res.status, errorMessage(d.detail) || "Download failed");
    }
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  },

  async login(email: string, password: string) {
    const form = new URLSearchParams({ username: email, password });
    const res = await fetch(`${API_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      const fallback = res.status >= 500 ? "The server is not responding. Try again in a minute." : "Login failed";
      throw new ApiError(res.status, errorMessage(d.detail) || fallback);
    }
    return (await res.json()) as { access_token: string; token_type: string };
  },

  /** Verify a GSTIN and (when a provider key is configured) fetch its details. */
  lookupGst(gstin: string) {
    return request<GstLookupResult>(`/gst/${encodeURIComponent(gstin.trim().toUpperCase())}`);
  },

  /** Send a single file as multipart form data under the field name "file", with any other form fields. */
  upload<T>(path: string, file: File, fields: Record<string, string> = {}) {
    const fd = new FormData();
    fd.append("file", file);
    for (const [name, value] of Object.entries(fields)) fd.append(name, value);
    return request<T>(path, { method: "POST", body: fd });
  },

  uploadStatement(file: File, bankName: string, accountNumber: string) {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("bank_name", bankName);
    fd.append("account_number", accountNumber);
    return request<BankStatementDetail>("/verification/statements", { method: "POST", body: fd });
  },
};

/* ----------------------------- Types ----------------------------- */

export type Role = "ADMIN_CEO" | "CFO" | "FINANCE_MANAGER" | "FINANCE_EXECUTIVE" | "COORDINATOR" | "COMPLIANCE_MANAGER" | "OPERATIONS";

export interface CurrentUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  is_active: boolean;
}

export interface SignupAvailability {
  available: boolean;
}

export interface TeamMember {
  id: number;
  name: string;
  email: string;
  role: Role;
  is_active: boolean;
  created_at: string;
  last_login_at?: string | null;
}

export type InvitationStatus = "Pending" | "Accepted" | "Revoked";

export interface Invitation {
  id: number;
  name: string;
  email: string;
  role: Role;
  status: InvitationStatus;
  expires_at: string;
  accepted_at?: string | null;
  created_at: string;
  accept_url?: string | null;
  email_sent?: boolean | null;
}

export interface InvitePreview {
  name: string;
  email: string;
  role: Role;
  valid: boolean;
}

export interface DashboardSummary {
  total_clients: number;
  total_vendors: number;
  total_invoices: number;
  net_receivable: number;
  net_payable: number;
  pending_approvals: number;
  /** Output GST less input credit for the period, never negative. */
  gst_payable: number;
  reconciliation_rate: number;
  recent_invoices: RecentInvoice[];
  approvals_queue: ApprovalQueueItem[];
  cashflow: { label: string; value: number }[];
}

/** A project whose profit is under the CEO alert rate. */
export interface ProjectProfit {
  project_id: number;
  code: string;
  title: string;
  client_name: string | null;
  billed: number;
  vendor_cost: number;
  profit: number;
  /** % of billed; null when nothing is billed yet. */
  profit_rate: number | null;
  /** Under the 1% minimum, or under the 9.4% alert rate. */
  level: "below_minimum" | "below_alert" | null;
}

/** Client invoices less vendor invoices (before GST) for the period, and the low-profit projects. */
export interface ProfitOverview {
  alert_rate: number;
  minimum_rate: number;
  invoice_taxable: number;
  invoice_gst: number;
  invoice_total: number;
  vendor_cost: number;
  profit: number;
  profit_rate: number | null;
  low_profit_projects: ProjectProfit[];
}

export interface CashflowPoint {
  label: string;
  value: number;
}

export interface GstLookupResult {
  gstin: string;
  valid: boolean;
  pan?: string | null;
  state?: string | null;
  state_code?: string | null;
  legal_name?: string | null;
  trade_name?: string | null;
  address?: string | null;
  status?: string | null;
  taxpayer_type?: string | null;
  constitution?: string | null;
  registration_date?: string | null;
  cancellation_date?: string | null;
  nature_of_business?: string[] | null;
  einvoice_enabled?: boolean | null;
  source: "offline" | "gstverify";
  message?: string | null;
  /** GSTVerify credits left after this lookup. */
  credits_remaining?: number | null;
}

export interface RecentInvoice {
  id: number;
  invoice_number: string;
  client_id: number;
  total_amount: number;
  amount_pending: number;
  status: string;
  is_locked: boolean;
}

export interface ApprovalQueueItem {
  id: number;
  payee_name: string;
  amount: number;
  net_payable: number;
  status: string;
}

export interface Agent {
  id: number;
  business_name: string;
  legal_name?: string | null;
  contact_person?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  gst_number?: string | null;
  pan?: string | null;
  bank_account_holder?: string | null;
  bank_name?: string | null;
  account_number?: string | null;
  ifsc_code?: string | null;
  commission_rate: number;
  is_active: boolean;
  /** The in-house agent "Opti": default for direct clients, never earns commission. */
  is_house: boolean;
  notes?: string | null;
  created_at: string;
}

/** One of our bank accounts that clients pay into, kept by name and the last four digits only. */
export interface CompanyBank {
  id: number;
  name: string;
  account_last4: string;
  /** "IndusInd Bank ··2018", as receipts record it. */
  label: string;
  is_active: boolean;
  created_at: string;
}

/** A billable service. Each project bills one or more; each becomes an invoice line with its SAC code. */
export interface Service {
  id: number;
  title: string;
  description: string | null;
  sac_code: string | null;
  gst_rate: number;
  is_active: boolean;
  created_at: string;
}

/** Names-only agent entry for pickers; available to every finance role. */
export interface AgentOption {
  id: number;
  business_name: string;
  is_house: boolean;
}

export interface Client {
  id: number;
  business_name: string;
  legal_name?: string | null;
  email: string;
  /** More addresses that also receive the client's invoices. */
  /** Copied (CC) on the client's invoice emails. */
  cc_emails?: string[];
  phone?: string | null;
  billing_address?: string | null;
  gst_number?: string | null;
  /** The TAN the client deducts our TDS under; matches it to our Form 26AS. */
  tan?: string | null;
  coi?: string | null;
  /** Udyam (MSME) registered; the Udyam number is kept only when true. */
  msme: boolean;
  msme_number?: string | null;
  category?: string | null;
  notes?: string | null;
  agent_id: number;
  /** File name of the uploaded MOU, when present. */
  mou_name?: string | null;
  created_at: string;
}

export interface Payment {
  id: number;
  invoice_id: number;
  amount: number;
  payment_date: string;
  bank_reference?: string | null;
  /** Always "Bank" for new payments; older ones may show NEFT, UPI, etc. */
  payment_mode: string;
  /** Bank account the money was received into; null on older payments. */
  bank_name: string | null;
  /** One of our banks; null on payments recorded before banks were listed. */
  bank_account_id: number | null;
  tds_deducted: number;
  gst_component: number;
  remarks?: string | null;
  attachment?: string | null;
}

export interface PaymentReceipt {
  id: number;
  invoice_id: number;
  invoice_number: string;
  /** The proforma this tax invoice was issued from. */
  proforma_number?: string | null;
  client_id: number;
  amount: number;
  payment_date: string;
  payment_mode: string;
  bank_name: string | null;
  bank_reference?: string | null;
  tds_deducted: number;
  gst_component: number;
  remarks?: string | null;
}

/** One service billed on an invoice, with its own SAC code and tax. */
export interface InvoiceLine {
  service_id: number | null;
  service_title: string;
  description: string | null;
  sac_code: string | null;
  gst_rate: number;
  taxable_value: number;
  gst_amount: number;
  cgst: number;
  sgst: number;
  igst: number;
}

/** What the invoice form sends for each line. */
export interface InvoiceLineInput {
  service_id: number;
  taxable_value: number;
  description?: string | null;
}

/** Proforma stages come first; "Sent" onward is an issued GST tax invoice. */
export const PROFORMA_STAGES = ["Draft", "Awaiting Client", "Changes Requested", "Client Approved"] as const;

export interface Invoice {
  id: number;
  /** Tax invoice number; null until a manager issues the invoice. */
  invoice_number: string | null;
  proforma_number: string | null;
  /** Tax invoice number once issued, otherwise the proforma number. */
  display_number: string;
  is_issued: boolean;
  /** Null only on invoices raised before invoices belonged to projects. */
  project_id: number | null;
  client_id: number;
  agent_id: number;
  invoice_date: string | null;
  proforma_date: string | null;
  due_date?: string | null;
  /** Null only on invoices raised before the service catalogue existed. */
  service_id: number | null;
  service_title: string | null;
  service_description?: string | null;
  sac_code?: string | null;
  taxable_value: number;
  gst_rate: number;
  gst_amount: number;
  cgst: number;
  sgst: number;
  igst: number;
  is_interstate: boolean;
  tds_applicable: boolean;
  tds_rate: number;
  expected_tds: number;
  total_amount: number;
  amount_received: number;
  amount_pending: number;
  status: string;
  gst_status: string;
  /** "Not applicable" on a proforma; "Pending" on a tax invoice until its IRN is recorded; then "Generated". */
  e_invoice_status: "Not applicable" | "Pending" | "Generated";
  irn?: string | null;
  is_locked: boolean;
  locked_at?: string | null;
  supporting_document?: string | null;
  internal_remarks?: string | null;
  /** Captured when the tax invoice is issued; null on a proforma and on invoices issued before capture existed. */
  agent_commission_rate: number | null;
  agent_commission_amount: number | null;
  agent_rate_captured: boolean;
  created_by_id: number | null;
  client_approved_at: string | null;
  client_approval_method: "link" | "manual" | null;
  client_approver_name: string | null;
  client_approval_note: string | null;
  change_request_note: string | null;
  change_requested_by: string | null;
  issued_by_id: number | null;
  issued_at: string | null;
  created_at: string;
  /** One per service billed; an invoice from before lines existed reads as one line. */
  lines: InvoiceLine[];
  payments?: Payment[];
}

/** Result of a workflow step that may share a client link. */
export interface InvoiceWorkflowResult {
  invoice: Invoice;
  /** Shown so the team can share the link by hand when email is not configured. */
  link_url: string | null;
  emailed: boolean;
}

export interface InvoiceTimelineEntry {
  id: number;
  action: string;
  actor_name: string | null;
  actor_role: string | null;
  detail: string | null;
  created_at: string;
}

/** The printed proforma / tax invoice (portal download and client link alike). */
export interface InvoiceDocumentView {
  invoice: {
    display_number: string;
    is_issued: boolean;
    proforma_number: string | null;
    invoice_number: string | null;
    proforma_date: string | null;
    invoice_date: string | null;
    due_date: string | null;
    service_title: string | null;
    service_description: string | null;
    sac_code: string | null;
    taxable_value: number;
    gst_rate: number;
    gst_amount: number;
    cgst: number;
    sgst: number;
    igst: number;
    is_interstate: boolean;
    total_amount: number;
    status: string;
    client_approved_at: string | null;
    client_approver_name: string | null;
    lines: InvoiceLine[];
  };
  client: {
    business_name: string;
    legal_name: string | null;
    billing_address: string | null;
    gst_number: string | null;
  };
  company: {
    legal_name: string;
    address: string;
    gstin: string;
    state: string;
    pan: string;
    email: string;
    bank_name: string;
    bank_account: string;
    bank_ifsc: string;
    bank_branch: string;
  };
  place_of_supply: string | null;
  amount_in_words: string;
}

/** What a client sees at /i/<token>. */
export interface PublicInvoiceView extends InvoiceDocumentView {
  purpose: "approve" | "view";
  can_act: boolean;
}

/** A bank account a vendor can be paid into. A vendor may have several. */
export interface VendorBankAccount {
  id?: number;
  account_holder: string;
  bank_name: string;
  account_number: string;
  ifsc_code: string;
}

export interface Vendor {
  id: number;
  business_name: string;
  legal_name?: string | null;
  contact_person?: string | null;
  email: string;
  phone?: string | null;
  address?: string | null;
  gst_number?: string | null;
  /** MSME registered (Yes/No). */
  msme: boolean;
  /** Udyam registration number; optional, kept only for MSME-registered vendors. */
  msme_number?: string | null;
  /** Certificate of Incorporation. */
  coi?: string | null;
  /** Taken from the GSTIN. */
  pan?: string | null;
  /** The PAN check: operative, inoperative (not linked to Aadhaar) or invalid. Null: never checked. */
  pan_status?: PanStatus | null;
  pan_checked_at?: string | null;
  bank_accounts: VendorBankAccount[];
  tax_applicable?: boolean;
  compliance_documents?: string | null;
  annual_service_contract?: string | null;
  approval_status: string;
  is_verified: boolean;
  /** One of the firm's own sister companies; only the CFO and CEO ever receive these. */
  is_group_company: boolean;
  /** The TDS section prefilled on this vendor's invoices (a key of TDS_SECTIONS); null means the usual default. */
  default_tds_section: string | null;
  /** Optiminastic's commission (%), kept back from what the vendor is paid; prefilled on each bill. */
  commission_rate: number;
  /** Cash settlement flow: both rates are set together, or both are null (not in the flow). */
  bill_share_rate: number | null;
  cash_return_fee_rate: number | null;
  in_cash_settlement: boolean;
  /** Catalogue services the vendor provides; a vendor is assigned to projects only for these. */
  services: VendorService[];
  created_at: string;
}

export interface VendorService {
  id: number;
  title: string;
  sac_code: string | null;
  is_active: boolean;
}

/** A service a vendor is assigned on a project, under its permanent code: what a vendor bill charges. */
export interface VendorAssignment {
  id: number;
  /** e.g. PRJ-0042-V01-S02 */
  code: string;
  project_id: number;
  project_code: string;
  project_title: string;
  service_id: number;
  service_title: string;
  sac_code: string | null;
  agreed_cost: number;
  invoiced: number;
  /** agreed_cost - invoiced; negative when over-billed. */
  remaining: number;
  /** "Not invoiced", "Partly invoiced", "Fully invoiced" or "Over-invoiced". */
  invoice_status: string;
  /** Released to the vendor against this code (after commission). */
  paid: number;
  /** When the latest released or verified payout on this job was released; null if none. */
  last_paid_at?: string | null;
}

/** A vendor bill and what is still owed on it: what an outward payment can pay. */
export interface VendorPayable {
  invoice_id: number;
  invoice_number: string;
  invoice_date: string;
  project_id: number | null;
  status: string;
  /** Net payable less Optiminastic's commission. */
  amount_payable: number;
  /** On payouts raised and not rejected. */
  committed: number;
  /** On payouts released. */
  paid: number;
  /** amount_payable - committed */
  due: number;
  lines: { line_id: number | null; code: string | null; service_title: string | null; payable: number; committed: number; paid: number; due: number }[];
}

export const PROJECT_STATUSES = ["Not Started", "In Progress", "Report Due", "Completed", "On Hold"] as const;

/** One service a vendor delivers on a project, under its permanent code. */
export interface AssignedService {
  id: number;
  /** e.g. PRJ-0042-V01-S02; printed on the work order, quoted on the vendor's bills. */
  code: string;
  service_id: number;
  service_title: string;
  sac_code: string | null;
  /** Before GST. */
  agreed_cost: number;
  /** Charged against this code on vendor bills, before GST. */
  invoiced: number;
  over_invoiced: boolean;
}

/** A vendor on a project: the services they deliver, and the work order sent to them. */
export interface ProjectVendor {
  id: number;
  vendor_id: number;
  vendor_name: string;
  vendor_email: string;
  /** A group company: its name is withheld from everyone but the CFO and CEO. */
  is_group_company: boolean;
  services: AssignedService[];
  /** The services' agreed costs together, before GST. */
  agreed_cost: number;
  /** Vendor invoices recorded against this project, before GST. */
  invoiced: number;
  over_invoiced: boolean;
  work_order_number: string | null;
  work_order_date: string | null;
  work_order_sent_at: string | null;
  /** Services or costs changed after the work order was issued: send it again. */
  work_order_outdated: boolean;
}

/** A service a project bills. */
export interface ProjectService {
  id: number;
  title: string;
  sac_code: string | null;
  gst_rate: number;
  is_active: boolean;
}

export interface Project {
  id: number;
  /** Generated (PRJ-0001) for new projects; older ones keep the code typed for them. */
  code: string;
  title: string;
  brand: string | null;
  description: string | null;
  client_id: number | null;
  client_name: string | null;
  /** Every service the project bills; each becomes a line on its invoices. */
  services: ProjectService[];
  /** The first service; null only on projects made before a service was required. */
  service_id: number | null;
  service_title: string | null;
  sac_code: string | null;
  gst_rate: number | null;
  /** Vendor cost budget. */
  budget: number;
  start_date: string | null;
  end_date: string | null;
  expected_report_date: string | null;
  status: string;
  vendors: ProjectVendor[];
  committed_cost: number;
  invoiced_cost: number;
  remaining_budget: number;
  over_budget: boolean;
  /** Fee agreed with the client, before GST; 0 when not set. */
  contract_value: number;
  /** Taxable value of the project's invoices that are not cancelled. */
  billed: number;
  /** GST on those invoices: billed + billed_gst is the total invoice value. */
  billed_gst?: number;
  /** Null when no contract value is set. */
  left_to_bill: number | null;
  over_contract: boolean;
  /** Billed minus what vendors have invoiced. */
  margin: number;
  /** Per service the project bills: client billing against vendor cost. */
  service_margins: ServiceMargin[];
  created_at: string;
}

export interface ServiceMargin {
  service_id: number;
  service_title: string;
  /** Client invoice lines for this service, before GST. */
  billed: number;
  vendor_committed: number;
  vendor_invoiced: number;
  /** billed - vendor_invoiced */
  margin: number;
}

export interface ProjectDetail extends Project {
  /** When the client MOU was last emailed; null if it never was. */
  mou_sent_at: string | null;
  vendor_invoices: {
    id: number;
    vendor_id: number;
    vendor_name: string;
    invoice_number: string;
    invoice_date: string;
    invoice_amount: number;
    net_payable: number;
    status: string;
  }[];
  client_invoices: {
    id: number;
    display_number: string;
    proforma_date: string | null;
    invoice_date: string | null;
    taxable_value: number;
    total_amount: number;
    status: string;
  }[];
}

export interface MouSent {
  to_email: string;
  cc: string[];
  emailed: boolean;
  /** Not emailed because sending failed, though email is set up. */
  failed?: boolean;
}

/** One of a client's projects, with when its MOU was emailed (null if not yet). */
export interface ClientMouProject {
  id: number;
  code: string;
  title: string;
  start_date: string | null;
  mou_sent_at: string | null;
}

/** The signed-MOU reminder: who it went to and how many project MOUs it carried. */
export interface MouReminderSent extends MouSent {
  projects: number;
}

export interface WorkOrderSent {
  work_order_number: string;
  to_email: string;
  emailed: boolean;
}

/** The vendor GST check on a bill. A warning never stops the bill being saved. */
export type GstCheckStatus = "ok" | "warning" | "unavailable";

export interface VendorInvoice {
  id: number;
  vendor_id: number;
  project_id: number | null;
  invoice_number: string;
  invoice_date: string;
  invoice_amount: number;
  gst_amount: number;
  gst_rate: number | null;
  is_interstate: boolean;
  cgst: number | null;
  sgst: number | null;
  igst: number | null;
  vendor_gstin: string | null;
  /** The GST check on vendor_gstin: active on the invoice date and returns filed. Null when not checked. */
  gst_check_status?: GstCheckStatus | null;
  gst_check_message?: string | null;
  gst_checked_at?: string | null;
  tds_section: string | null;
  tds_rate: number;
  tds_amount: number;
  net_payable: number;
  /** Optiminastic's commission on this bill, a percentage of the amount before GST. */
  commission_rate: number;
  commission_amount: number;
  /** What the vendor is owed: the net payable (the commission is recorded, not kept back). */
  amount_payable: number;
  /** Paid so far by released outward payments; 0 until the first one goes out. */
  amount_paid: number;
  /** The vendor's own invoice file, when uploaded. */
  document_name: string | null;
  /** The supplier as printed on the bill (GSTIN is vendor_gstin). */
  supplier_name?: string | null;
  supplier_address?: string | null;
  supplier_coi?: string | null;
  status: string;
  /** When the latest released payout on this bill went out (UTC); null until the vendor is paid. */
  last_paid_at?: string | null;
  /** What the bill charges per project service code. Empty only on bills from before per-service assignment. */
  lines: { id: number; assignment_id: number; code: string; service_title: string; amount: number }[];
}

/** What the AI model read from a vendor's bill, to fill the bill form. Null fields could not be read. */
export interface BillReading {
  invoice_number: string | null;
  invoice_date: string | null;
  supplier_gstin: string | null;
  supplier_name: string | null;
  supplier_address: string | null;
  gst_rate: number | null;
  /** Set when every matched line is on one project. */
  project_id: number | null;
  /** assignment_id is null for a line that matched none of the vendor's UPS codes. */
  lines: { assignment_id: number | null; code: string | null; service_title: string | null; description: string; amount: number }[];
  /** What to check, in plain words. */
  notes: string[];
}

/** TDS we deduct from vendor bills, by section. Mirrors TDS_SECTIONS in the backend. */
export const TDS_SECTIONS = [
  { key: "194C_FIRM", label: "194C contractor (company / firm)", rate: 2 },
  { key: "194C_INDIVIDUAL", label: "194C contractor (individual / HUF)", rate: 1 },
  { key: "194J_PROFESSIONAL", label: "194J professional fees", rate: 10 },
  { key: "194J_TECHNICAL", label: "194J technical services", rate: 2 },
  { key: "194H", label: "194H commission", rate: 2 },
  { key: "NONE", label: "No TDS", rate: 0 },
] as const;

export interface ApprovalAction {
  id: number;
  approver_name: string;
  approver_role: string;
  decision: string;
  comments?: string | null;
  created_at: string;
}

/**
 * One sign-off stage of a payout, in order. By amount: OM (up to Rs 1 lakh), then CM (to 10 lakh),
 * Head of Finance (to 50 lakh), CFO (to 1 crore) and Admin (above). Older payouts: Head of Finance, CFO, CEO.
 */
export interface ApprovalStage {
  key: "om" | "cm" | "head_of_finance" | "cfo" | "ceo";
  label: string;
  role: Role;
  state: "done" | "waiting" | "rejected" | "pending";
  approver_id?: number | null;
  approver_name?: string | null;
  approved_at?: string | null;
}

export interface Approval {
  id: number;
  payee_name: string;
  amount: number;
  purpose?: string | null;
  /** The vendor bill this payout settles, when raised against one. */
  vendor_invoice_id?: number | null;
  /** The vendor paid, for payouts raised against vendor bills. */
  vendor_id?: number | null;
  /** How a vendor payout is split over its bills and their UPS codes. */
  allocations?: { vendor_invoice_id: number; invoice_number: string; line_id: number | null; code: string | null; amount: number }[];
  tax_deductions: number;
  net_payable: number;
  bank_details?: string | null;
  status: string;
  /** Who raised the payout (maker-checker). */
  requested_by_id?: number | null;
  /** The approval table its round follows: 1 the old chain (raiser barred from Head of Finance only), 2 current (barred from every stage). */
  approval_scheme?: number;
  cfo_comment?: string | null;
  ceo_comment?: string | null;
  payment_reference?: string | null;
  released_at?: string | null;
  created_at: string;
  /** The sign-off stages. Empty for payouts approved under the old single CEO sign-off. */
  stages?: ApprovalStage[];
  actions?: ApprovalAction[];
}

export interface BankTransaction {
  id: number;
  statement_id: number;
  txn_date?: string | null;
  amount: number;
  utr_reference?: string | null;
  narration?: string | null;
  counterparty?: string | null;
  verification_status: string;
  match_note?: string | null;
}

export interface BankStatement {
  id: number;
  file_name: string;
  bank_name?: string | null;
  account_number?: string | null;
  uploaded_by?: string | null;
  transaction_count: number;
  matched_count: number;
  created_at: string;
}

export interface BankStatementDetail extends BankStatement {
  transactions: BankTransaction[];
}

export interface GstTotals {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
}

/** The month's tax position: GST to pay after input credit, and TDS on both sides. */
export interface TaxationSummary {
  output_gst: GstTotals;
  input_gst: GstTotals;
  input_gst_ineligible: number;
  net_gst_payable: number;
  gst_credit_carried: number;
  sales_count: number;
  purchase_count: number;
  client_tds_deducted: number;
  client_tds_certificates_pending: number;
  vendor_tds_deducted: number;
  vendor_tds_deposited: number;
  vendor_tds_to_deposit: number;
  vendor_tds_overdue_count: number;
}

export interface SalesGstRow {
  invoice_id: number;
  invoice_number: string;
  invoice_date: string;
  client_name: string;
  client_gstin: string | null;
  taxable_value: number;
  gst_rate: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst_amount: number;
  total_amount: number;
  /** Settled (cash plus client TDS) and still due, split into principal and GST pro rata. */
  paid_principal: number;
  paid_gst: number;
  pending_principal: number;
  pending_gst: number;
}

export interface PurchaseGstRow {
  vendor_invoice_id: number;
  vendor_id: number;
  invoice_number: string;
  invoice_date: string;
  vendor_name: string;
  vendor_gstin: string | null;
  taxable_value: number;
  /** Null on bills recorded before GST was split per bill. */
  gst_rate: number | null;
  cgst: number | null;
  sgst: number | null;
  igst: number | null;
  gst_amount: number;
  itc_eligible: boolean;
}

export type PanStatus = "operative" | "inoperative" | "invalid";

/** TDS on a vendor whose PAN is inoperative or invalid. Mirrors NO_PAN_TDS_RATE in the backend. */
export const NO_PAN_TDS_RATE = 20;

/** The TDS rate on a vendor invoice: the section's, raised to 20% for an inoperative or invalid PAN. */
export function vendorTdsRate(sectionRate: number, panStatus: PanStatus | null | undefined): number {
  if (sectionRate <= 0 || (panStatus !== "inoperative" && panStatus !== "invalid")) return sectionRate;
  return Math.max(sectionRate, NO_PAN_TDS_RATE);
}

/** A client's Form 16A for a quarter, compared with the TDS on their receipts in it. */
export interface ClientTdsCertificate {
  id: number;
  client_id: number;
  client_name: string;
  /** "2026-27"; quarter 1 is April to June. */
  financial_year: string;
  quarter: number;
  certificate_number: string;
  certificate_date: string;
  tds_amount: number;
  file_name: string;
  recorded_tds: number;
  receipts: number;
  /** Certificate less receipts: below zero is TDS the client has not deposited. */
  difference: number;
  status: "matched" | "short" | "excess";
}

/** The Form 16A we issued a vendor for a quarter, checked against the TDS on their bills. */
export interface VendorTdsCertificate {
  id: number;
  vendor_id: number;
  vendor_name: string;
  vendor_email: string;
  /** "2026-27"; quarter 1 is April to June. */
  financial_year: string;
  quarter: number;
  certificate_number: string;
  certificate_date: string;
  tds_amount: number;
  file_name: string;
  /** When it was last emailed to the vendor; null until then. */
  emailed_at: string | null;
  recorded_tds: number;
  bills: number;
  /** Certificate less bills: below zero is TDS we deducted that the certificate does not show. */
  difference: number;
  status: "matched" | "short" | "excess";
}

export interface VendorForm16aSent {
  to_email: string;
  emailed: boolean;
  failed?: boolean;
}

/** Optiminastic's Form 26AS uploaded for a quarter (totals are year to date). */
export interface Form26asStatement {
  id: number;
  financial_year: string;
  quarter: number;
  pan: string | null;
  file_name: string;
  deductors: number;
  created_at: string;
}

export type Form26asStatus = "matched" | "short" | "excess" | "not_in_26as";

/** A client's TDS on our receipts vs deposited under its TAN, from 1 April to the quarter's end. */
export interface Form26asClientRow {
  client_id: number;
  client_name: string;
  tan: string;
  receipts_tds: number;
  /** Null when the TAN is not in the 26AS. */
  deposited_tds: number | null;
  /** Deposited less receipts: below zero is TDS kept back but not deposited. */
  difference: number;
  status: Form26asStatus;
  quarter_receipts_tds: number;
  /** Null when the previous quarter's 26AS is not uploaded. */
  quarter_deposited_tds: number | null;
}

export interface Form26asReconciliation {
  statement: Form26asStatement;
  clients: Form26asClientRow[];
  /** Deductors in the 26AS whose TAN is no client's. */
  unmatched: { tan: string; name: string; amount_paid: number; tds_deducted: number; tds_deposited: number }[];
  clients_without_tan: { client_id: number; client_name: string; receipts_tds: number }[];
}

export interface ClientTdsRow {
  payment_id: number;
  payment_date: string;
  invoice_id: number;
  invoice_number: string;
  client_name: string;
  tds_deducted: number;
  certificate_number: string | null;
  certificate_date: string | null;
}

export interface VendorTdsRow {
  vendor_invoice_id: number;
  vendor_id: number;
  invoice_number: string;
  invoice_date: string;
  vendor_name: string;
  vendor_pan: string | null;
  section_label: string;
  tds_rate: number;
  tds_amount: number;
  due_date: string;
  deposited_on: string | null;
  challan_number: string | null;
  overdue: boolean;
}

export interface AuditEntry {
  id: number;
  actor_name?: string | null;
  actor_role?: string | null;
  action: string;
  entity_type: string;
  entity_id?: number | null;
  detail?: string | null;
  created_at: string;
}

export interface VendorReport {
  id: number;
  project_name: string;
  reporting_period?: string | null;
  report_type?: string | null;
  review_status: string;
  client_id?: number | null;
  vendor_id?: number | null;
  created_at: string;
}

/** One spreadsheet row of a bulk invoice upload, checked but not yet created. */
export interface BulkRow {
  row: number;
  project_input: string;
  project_code: string | null;
  client_name: string | null;
  service_title: string | null;
  amount: number | null;
  gst_rate: number | null;
  gst_amount: number | null;
  total_amount: number | null;
  description: string | null;
  due_date: string | null;
  tds_rate: number;
  is_interstate: boolean;
  errors: string[];
  warnings: string[];
}

export interface BulkPreview {
  rows: BulkRow[];
  /** True only when no row has an error; the upload is all or nothing. */
  ready: boolean;
  invoice_count: number;
  error_count: number;
  client_count: number;
  taxable_total: number;
  gst_total: number;
  grand_total: number;
}

export interface BulkCreated {
  created: number;
  invoices: { id: number; proforma_number: string; client_id: number; total_amount: number }[];
}

/** One spreadsheet row of a bulk service upload, checked but not yet created. */
export interface ServiceBulkRow {
  row: number;
  title: string;
  sac_code: string | null;
  errors: string[];
  warnings: string[];
}

export interface ServiceBulkPreview {
  rows: ServiceBulkRow[];
  /** True only when no row has an error; the upload is all or nothing. */
  ready: boolean;
  service_count: number;
  error_count: number;
}

export interface ServiceBulkCreated {
  created: number;
  services: Service[];
}

/** Ask O2: whether the assistant has an AI key, and which model it uses. */
export interface AssistantStatus {
  configured: boolean;
  model: string;
}

export interface AssistantConversationSummary {
  id: number;
  title: string;
  updated_at: string;
}

/** A change the assistant proposed (runs only after "Yes, do it"), or a download it offers. */
export interface AssistantAction {
  id: number;
  tool: string;
  kind: "write" | "download";
  summary: string;
  fields: { label: string; value: string }[];
  status: "pending" | "running" | "done" | "failed" | "cancelled" | "expired";
  error: string | null;
  /** For downloads: the API path to fetch and the file name to save as. */
  download: { path: string; filename: string } | null;
  created_at: string;
}

export interface AssistantMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
  files: { id: number; name: string }[];
  actions: AssistantAction[];
}

export interface AssistantConversation extends AssistantConversationSummary {
  messages: AssistantMessage[];
}

/** How a plugin proves who we are. "url" means the key is part of the plugin's URL. */
export type AssistantPluginAuthType = "none" | "bearer" | "basic" | "header" | "url";

/** A ready-made plugin offered on the Plugins page. */
export interface AssistantPluginDirectoryEntry {
  key: string;
  name: string;
  description: string;
  url: string;
  auth: AssistantPluginAuthType;
  auth_help: string;
  docs: string;
}

/** A connected remote MCP server. Its URL and key are never sent back. */
export interface AssistantPlugin {
  id: number;
  name: string;
  host: string;
  directory_key: string | null;
  enabled: boolean;
  last_error: string | null;
  tools: { name: string; description: string; read_only: boolean }[];
  created_at: string;
}

export interface AssistantPluginList {
  directory: AssistantPluginDirectoryEntry[];
  plugins: AssistantPlugin[];
}

/** A saved "/" command: typing /name puts its prompt in the message box. */
export interface AssistantCommand {
  id: number;
  name: string;
  description: string;
  prompt: string;
}

/** A UPS code cash can be recorded against, with the cash it has carried each way. */
export interface UpsCode {
  id: number;
  code: string;
  project_id: number;
  project_code: string;
  project_title: string;
  service_title: string;
  vendor_id: number;
  vendor_name: string;
  /** The code's amount (agreed cost before GST): the most cash it can carry each way. */
  agreed_cost: number;
  cash_received: number;
  cash_paid: number;
  /** True while an older receipt from a vendor in the flow has no gross amount recorded. */
  needs_reconciliation: boolean;
  /** Released payouts to the vendor on this code; only for vendors in the cash settlement flow. */
  paid_to_vendor?: number | null;
  /** Flow vendors only: gross already handed back on this code; a receipt's gross may take it up to paid_to_vendor. */
  gross_received?: number | null;
  /** Flow vendors only: the percent of what it was paid that the vendor keeps. */
  cash_return_fee_rate?: number | null;
  /** The vendor's bills on this code with GST and after TDS, the vendor's commission, and the two subtracted. */
  vendor_payable: number;
  vendor_commission: number;
  payable_less_commission: number;
  /** Cash received so far plus the agents' commission on it: what counts against the receipt limit. */
  received_with_commission: number;
}

/** An agent from the Agents page that cash can be paid out to. */
export interface PayeeAgent {
  id: number;
  name: string;
  commission_rate: number;
}

/** Someone who carries cash. The built-in Group Co agent earns no commission. */
export interface CashAgent {
  id: number;
  name: string;
  phone: string | null;
  commission_rate: number;
  is_group_company: boolean;
  is_active: boolean;
}

/** Cash received from a vendor (IN) or paid out (OUT), through a cash agent, divided equally over UPS codes. */
export interface CashEntry {
  id: number;
  direction: "IN" | "OUT";
  entry_date: string;
  amount: number;
  cash_agent_id: number | null;
  /** Cash paid out: the agent (from the Agents page) it was paid to. */
  agent_id: number | null;
  /** The cash agent, or the agent from the Agents page the cash was paid out to. */
  agent_name: string | null;
  commission_rate: number;
  commission_amount: number;
  vendor_id: number | null;
  vendor_name: string | null;
  note: string | null;
  lines: { assignment_id: number; code: string; amount: number }[];
  created_at: string;
  /** Receipts from vendors in the flow: what the vendor handed over (received + fee). Null on older receipts. */
  gross_amount: number | null;
  voided_at: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
  /** Set on a replacement: the voided entry it replaces. */
  replaces_entry_id: number | null;
  /** Set on a voided entry that has been replaced. */
  replaced_by_entry_id: number | null;
}

/** One month of the Cash overview. */
export interface CashMonth {
  month: string;
  invoice_taxable: number;
  invoice_gst: number;
  invoice_total: number;
  invoice_count: number;
  cash_received: number;
  cash_paid: number;
  /** Cash handed to agents (non-voided handovers). */
  handed_to_agents: number;
}

/** Ask O2's Google connection for the signed-in user (Gmail, Sheets, Drive). Tokens never reach the page. */
export interface AssistantGoogleStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  /** Must be listed in the Google Cloud OAuth client; shown to the CEO while Google is not set up. */
  redirect_uri: string;
}

/* ----------------------- Cash settlement ----------------------- */

export type StepStatus = "matched" | "short" | "over" | "not_yet" | "needs_reconciliation";

export interface SettlementStep {
  key: string;
  label: string;
  party: string | null;
  /** Decimal strings, exact. Format with formatDecimal for display. */
  expected: string | null;
  actual: string | null;
  difference: string | null;
  status: StepStatus;
  detail: Record<string, string>;
}

export type BillAllocationSource = "bill_line_allocation" | "single_project_bill" | "needs_reconciliation";

export interface BillAllocation {
  bill_id: number;
  number: string | null;
  /** Null while the bill cannot be allocated (see problem). */
  source: BillAllocationSource | null;
  taxable: string | null;
  gst: string | null;
  tds: string | null;
  problem: string | null;
}

export interface SettlementBody {
  steps: SettlementStep[];
  reconciliation: Record<string, string>;
  blockers: string[];
  /** Never blocking: allocation problems on projects without a participating vendor. */
  information: string[];
  bill_allocations: BillAllocation[];
}

export interface SettlementView {
  project_id: number;
  status: "Draft" | "Reconciled" | "Finalized";
  cleared: boolean;
  current_version: number | null;
  settlement: SettlementBody;
  changed_since_finalized: string[];
}

export interface SnapshotSummary { version: number; finalized_by_name: string | null; finalized_at: string; content_hash: string }
export interface SettlementEventOut { from_status: string; to_status: string; reason: string | null; user_name: string | null; created_at: string; snapshot_version: number | null }
export interface SettlementVersions { snapshots: SnapshotSummary[]; events: SettlementEventOut[] }

/** One snapshot with the result of re-hashing its stored content. */
export interface SettlementVersionView extends SnapshotSummary {
  hash_valid: boolean;
  settlement: SettlementBody;
}

export type HandoverState = "handed_over" | "slip_uploaded" | "slip_verified" | "voided";
export interface Handover {
  id: number; agent_id: number; agent_name: string; amount: number; handover_date: string; received_by: string;
  created_by_id: number | null;
  created_by_name: string | null; slip_name: string | null; slip_uploaded_at: string | null;
  slip_uploaded_by_id: number | null; slip_uploaded_by_name: string | null;
  slip_verified_at: string | null; slip_verified_by_name: string | null; voided_at: string | null; voided_by_name: string | null;
  void_reason: string | null; state: HandoverState;
}

export interface HandoverCreate { agent_id: number; amount: number; handover_date: string; received_by: string }

export interface AgentEvent {
  id: number; kind: "captured_at_issue" | "historical_rate_confirmed" | "ceo_agent_change" | "house_agent_zero";
  old_agent_id: number | null; old_agent_name: string | null; new_agent_id: number | null; new_agent_name: string | null;
  old_rate: number | null; new_rate: number | null; old_amount: number | null; new_amount: number | null;
  reason: string | null; user_name: string | null; created_at: string;
}

export interface AgentRateBatchRow {
  invoice_id: number; number: string | null; agent_id: number | null; agent_name: string | null;
  taxable: number; commission: number; ok: boolean; problem: string | null;
}
export interface AgentRateBatchResult { batch_id: string; invoice_ids: number[] }

export interface CaGateStatus { enabled: boolean; since: string | null; by_name: string | null }
export interface CaGateEvent {
  id: number; action: "enabled" | "disabled"; document_name: string | null; document_sha256: string | null;
  note: string | null; reason: string | null; user_name: string | null; created_at: string;
}

/** Exact decimal string to Indian rupee display, 2 decimals, half up, without float maths. */
export function formatDecimal(value: string | null): string {
  if (value === null) return "-";
  const negative = value.startsWith("-");
  const [whole, frac = ""] = (negative ? value.slice(1) : value).split(".");
  const padded = (frac + "000").slice(0, 3);
  let paise = BigInt(whole + padded.slice(0, 2));
  if (Number(padded[2]) >= 5) paise += BigInt(1);
  const rupees = (paise / BigInt(100)).toString();
  const cents = (paise % BigInt(100)).toString().padStart(2, "0");
  const grouped = rupees.length > 3
    ? rupees.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + rupees.slice(-3)
    : rupees;
  return `${negative ? "-" : ""}\u20B9${grouped}.${cents}`;
}

const settlementPath = (projectId: number) => `/projects/${projectId}/settlement`;
const handoversPath = (projectId: number) => `/projects/${projectId}/handovers`;

export const getSettlement = (projectId: number) => api.get<SettlementView>(settlementPath(projectId));
export const getSettlementVersions = (projectId: number) => api.get<SettlementVersions>(`${settlementPath(projectId)}/versions`);
export const getSettlementVersion = (projectId: number, version: number) =>
  api.get<SettlementVersionView>(`${settlementPath(projectId)}/versions/${version}`);
/** The backend names a step's note "<key>:<party>", with an empty party for project-wide steps. */
export const noteKey = (step: { key: string; party: string | null }) => `${step.key}:${step.party ?? ""}`;
export type ReconcileNotes = Record<string, string>;
/** One note for every short or over step. */
export const reconcileSettlement = (projectId: number, notes: ReconcileNotes) =>
  api.post<SettlementView>(`${settlementPath(projectId)}/reconcile`, { notes });
export const unreconcileSettlement = (projectId: number, reason: string) =>
  api.post<SettlementView>(`${settlementPath(projectId)}/unreconcile`, { reason });
export const finalizeSettlement = (projectId: number) => api.post<SettlementView>(`${settlementPath(projectId)}/finalize`);
export const reopenSettlement = (projectId: number, reason: string) =>
  api.post<SettlementView>(`${settlementPath(projectId)}/reopen`, { reason });

export const listHandovers = (projectId: number) => api.get<Handover[]>(handoversPath(projectId));
export const recordHandover = (projectId: number, body: HandoverCreate) => api.post<Handover>(handoversPath(projectId), body);
export const uploadHandoverSlip = (projectId: number, handoverId: number, file: File) =>
  api.upload<Handover>(`${handoversPath(projectId)}/${handoverId}/slip`, file);
export const downloadHandoverSlip = (projectId: number, handover: Handover) =>
  api.download(`${handoversPath(projectId)}/${handover.id}/slip`, handover.slip_name ?? "handover-slip");
export const verifyHandoverSlip = (projectId: number, handoverId: number) =>
  api.post<Handover>(`${handoversPath(projectId)}/${handoverId}/verify`);
export const voidHandover = (projectId: number, handoverId: number, reason: string) =>
  api.post<Handover>(`${handoversPath(projectId)}/${handoverId}/void`, { reason });

export const voidCashEntry = (entryId: number, reason: string) => api.post<CashEntry>(`/cash/${entryId}/void`, { reason });
/** Gross and fee are sent as decimal strings so six-decimal values are never rounded by a float. */
export const correctCashReceipt = (entryId: number, gross: string, fee: string, reason: string) =>
  api.post<CashEntry>(`/cash/${entryId}/correct`, { gross_amount: gross, commission_amount: fee, reason });
export function cashEntriesPath(params: { direction?: "IN" | "OUT"; voided?: boolean; month?: string } = {}): string {
  const query = new URLSearchParams();
  if (params.direction) query.set("direction", params.direction);
  if (params.voided) query.set("voided", "true");
  if (params.month) query.set("month", params.month);
  const qs = query.toString();
  return `/cash${qs ? `?${qs}` : ""}`;
}
export const listCashEntries = (params: { direction?: "IN" | "OUT"; voided?: boolean; month?: string } = {}) =>
  api.get<CashEntry[]>(cashEntriesPath(params));

export const getAgentEvents = (invoiceId: number) => api.get<AgentEvent[]>(`/invoices/${invoiceId}/agent-events`);
export const confirmAgentRate = (invoiceId: number, rate: number, reason: string) =>
  api.post<AgentEvent[]>(`/invoices/${invoiceId}/agent-rate/confirm`, { rate, reason });
export const changeInvoiceAgent = (invoiceId: number, agentId: number, reason: string) =>
  api.post<AgentEvent[]>(`/invoices/${invoiceId}/agent/change`, { agent_id: agentId, reason });
export const previewAgentRateBatch = (invoiceIds: number[], rate: number) =>
  api.post<AgentRateBatchRow[]>("/invoices/agent-rate/batch/preview", { invoice_ids: invoiceIds, rate });
export const confirmAgentRateBatch = (invoiceIds: number[], rate: number, reason: string) =>
  api.post<AgentRateBatchResult>("/invoices/agent-rate/batch/confirm", { invoice_ids: invoiceIds, rate, reason });

export const getVendorCashImpact = (vendorId: number) =>
  api.get<{ older_receipts_to_correct: number }>(`/vendors/${vendorId}/cash-settlement-impact`);

const CA_GATE_PATH = "/compliance/cash-settlement";
export const getCaGate = () => api.get<CaGateStatus>(CA_GATE_PATH);
export const getCaGateHistory = () => api.get<CaGateEvent[]>(`${CA_GATE_PATH}/history`);
export const enableCaGate = (letter: File, note: string) => {
  const fd = new FormData();
  fd.append("letter", letter);
  if (note.trim()) fd.append("note", note.trim());
  return api.postForm<CaGateStatus>(`${CA_GATE_PATH}/enable`, fd);
};
export const disableCaGate = (reason: string) => api.post<CaGateStatus>(`${CA_GATE_PATH}/disable`, { reason });
export const downloadCaLetter = (event: CaGateEvent) =>
  api.download(`${CA_GATE_PATH}/letters/${event.id}`, event.document_name ?? "ca-clearance-letter.pdf");
