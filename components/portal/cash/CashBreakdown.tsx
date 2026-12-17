"use client";

import { formatINR, formatRupees } from "@/lib/utils";
import type { UpsCode } from "@/lib/api";

const PERCENT = 100;

/** True when the code's vendor is in the cash settlement flow (the API sends what it was paid). */
export function inFlow(code: UpsCode): boolean {
  return code.paid_to_vendor != null;
}

/**
 * What the vendor handed over for ``received`` cash, once the agent kept its rate of the gross:
 * received x 100 / (100 - rate), as the server works it out. Null when the rate leaves nothing.
 */
export function grossFor(received: number, agentRate: number): number | null {
  if (agentRate >= PERCENT) return null;
  return (received * PERCENT) / (PERCENT - agentRate);
}

/**
 * The gross for cash outside the settlement flow, which is recorded in whole rupees: the cash
 * received to the nearest rupee, plus the agent's commission on it to the nearest rupee.
 */
export function rupeeGross(received: number, agentRate: number): number | null {
  const cash = Math.round(received);
  const gross = grossFor(cash, agentRate);
  return gross === null ? null : cash + Math.round(gross - cash);
}

/**
 * What is left of a code for cash in a direction. For a flow vendor's receipt that is the gross
 * the vendor can still hand back (paid to the vendor minus the gross already received); otherwise
 * the code's amount minus the cash already carried that way.
 */
export function leftOn(code: UpsCode, direction: "IN" | "OUT"): number {
  if (direction === "IN" && inFlow(code)) return Math.max((code.paid_to_vendor ?? 0) - (code.gross_received ?? 0), 0);
  if (direction === "IN") return Math.max(receiptLimit(code) - code.received_with_commission, 0);
  return Math.max(code.agreed_cost - code.cash_paid, 0);
}

/**
 * The most cash a code can receive: its amount before GST, or what the vendor's bills charge on it
 * with GST and after TDS, less the vendor's commission, when that is higher. Matches the server.
 */
export function receiptLimit(code: UpsCode): number {
  return Math.max(code.agreed_cost, code.payable_less_commission);
}

type Line = { label: string; value: number | null; sign?: "+" | "-" | "="; strong?: boolean };

function Lines({ title, lines, format = formatINR }: { title: string; lines: Line[]; format?: (value: number) => string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs tracking-eyebrow text-secondary">{title}</p>
      <dl className="flex flex-col gap-0.5 text-sm">
        {lines.map((l) => (
          <div key={l.label} className={"flex items-baseline justify-between gap-4 " + (l.sign === "=" ? "border-t border-line pt-1" : "")}>
            <dt className={l.strong ? "font-medium" : "text-secondary"}>
              {l.sign && <span className="mr-1.5 inline-block w-3 text-ink-40">{l.sign === "-" ? "−" : l.sign}</span>}
              {l.label}
            </dt>
            <dd className={"tabular-nums " + (l.strong ? "font-medium" : "")}>{l.value === null ? "-" : format(l.value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * The cash receipt formula, live as the form changes.
 *
 * A vendor in the cash settlement flow: paid to vendor, less the vendor's fee, is the gross it hands
 * back; less the agent's commission on that gross is the net cash expected (the cash record). The
 * amount typed is the cash that arrived, from which the gross and the agent's commission follow.
 * Any other vendor: the vendor's payable on the codes (with GST, after TDS) less its commission is what
 * comes back; the cash received plus the agent's commission (received / (100 - rate) x 100) is the
 * amount paid to the vendor against the codes, each to the nearest rupee, as the server records it.
 */
export function CashBreakdown({ codes, received, agentRate }: { codes: UpsCode[]; received: number; agentRate: number }) {
  const flow = codes.length > 0 && codes.every(inFlow);
  const rateText = `${agentRate}%`;

  if (!flow) {
    const payable = codes.reduce((s, c) => s + c.vendor_payable, 0);
    const vendorCommission = codes.reduce((s, c) => s + c.vendor_commission, 0);
    // Recorded in whole rupees: the cash and the agent's commission each to the nearest rupee.
    const cash = Math.round(received);
    const gross = rupeeGross(received, agentRate);
    return (
      <div className="grid grid-cols-1 gap-4 rounded-lg border border-line bg-mist/40 p-3 sm:grid-cols-2">
        <Lines
          title="Expected on these UPS codes"
          format={formatRupees}
          lines={[
            { label: "Vendor payable (with GST, after TDS)", value: payable },
            { label: "Vendor commission", value: vendorCommission, sign: "-" },
            { label: "To come back", value: payable - vendorCommission, sign: "=", strong: true },
          ]}
        />
        <Lines
          title="This receipt"
          format={formatRupees}
          lines={[
            { label: "Cash received", value: cash },
            { label: `Agent commission (${rateText})`, value: gross === null ? null : gross - cash, sign: "+" },
            { label: "Amount paid to vendor (against UPS)", value: gross, sign: "=", strong: true },
          ]}
        />
      </div>
    );
  }

  const paid = codes.reduce((s, c) => s + (c.paid_to_vendor ?? 0), 0);
  const fee = codes.reduce((s, c) => s + ((c.paid_to_vendor ?? 0) * (c.cash_return_fee_rate ?? 0)) / PERCENT, 0);
  const feeRates = [...new Set(codes.map((c) => c.cash_return_fee_rate ?? 0))];
  const feeText = feeRates.length === 1 ? ` (${feeRates[0]}%)` : "";
  const expectedGross = paid - fee;
  const expectedCommission = (expectedGross * agentRate) / PERCENT;
  const gross = grossFor(received, agentRate);

  return (
    <div className="grid grid-cols-1 gap-4 rounded-lg border border-line bg-mist/40 p-3 sm:grid-cols-2">
      <Lines
        title="Expected on these UPS codes"
        lines={[
          { label: "Paid to vendor", value: paid },
          { label: `Vendor fee${feeText}`, value: fee, sign: "-" },
          { label: "Gross to hand back", value: expectedGross, sign: "=" },
          { label: `Agent commission (${rateText})`, value: expectedCommission, sign: "-" },
          { label: "Net cash (cash record)", value: expectedGross - expectedCommission, sign: "=", strong: true },
        ]}
      />
      <Lines
        title="This receipt"
        lines={[
          { label: "Gross from vendor", value: gross },
          { label: `Agent commission (${rateText})`, value: gross === null ? null : gross - received, sign: "-" },
          { label: "Cash received (net)", value: received, sign: "=", strong: true },
        ]}
      />
    </div>
  );
}
