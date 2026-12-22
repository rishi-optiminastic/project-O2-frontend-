/** A debt to share a payment over, under a caller's key. */
export type Due = { key: string; due: number };

const PAISE = 100;

/**
 * Divide ``amount`` equally over the dues, the way the server splits a vendor payment: in paise,
 * smallest debts settled first so no share passes what it owes, then any paise left over go one
 * by one to the dues not yet full. What cannot be placed stays unallocated.
 */
export function splitEqually(amount: number, dues: Due[]): Map<string, number> {
  let remaining = Math.round(amount * PAISE);
  const open = dues
    .map((d) => ({ key: d.key, owed: Math.round(d.due * PAISE) }))
    .filter((d) => d.owed > 0)
    .sort((a, b) => a.owed - b.owed);
  const given = new Map<string, number>();
  open.forEach((d, i) => {
    const take = Math.min(d.owed, Math.floor(remaining / (open.length - i)));
    given.set(d.key, take);
    remaining -= take;
  });
  for (const d of open) {
    if (remaining <= 0) break;
    if ((given.get(d.key) ?? 0) < d.owed) {
      given.set(d.key, (given.get(d.key) ?? 0) + 1);
      remaining -= 1;
    }
  }
  return new Map([...given].map(([k, p]) => [k, p / PAISE]));
}

/** Divide ``amount`` into equal shares, one per key, to the paisa; any paise left over go to the last keys. */
export function divideEqually(amount: number, keys: string[]): Map<string, number> {
  return splitEqually(amount, keys.map((key) => ({ key, due: amount })));
}
