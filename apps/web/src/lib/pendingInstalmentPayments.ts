import { apiClient, ApiError } from "@/lib/apiClient";

/**
 * Weekly Green Card instalment repayments are recorded by the server only when
 * the browser calls `instalments/record-gateway-payment` after the gateway
 * reports success. With a bank transfer the member often closes the popup
 * before Flutterwave confirms, so that call never happened and the payment
 * was lost (Dec 2026: member paid 3 times, plan stayed OVERDUE).
 *
 * Fix: remember every repayment BEFORE opening the gateway, and keep retrying
 * the record call (on close, a few minutes later, and on every dashboard load)
 * until the server accepts it or says it is already recorded.
 *
 * The database also has a unique index on greencard_instalment_payments.reference
 * (supabase/sql/security_loopholes_2026_12_17.sql), so a retry can never
 * record the same payment twice.
 */

const STORAGE_KEY = "agroheal_pending_instalment_payments";
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export interface PendingInstalmentPayment {
  reference: string;
  amount: number;
  gateway: "flutterwave" | "nomba";
  userId: string;
  createdAt: number;
  gatewayRef?: string;
}

const inFlight = new Set<string>();

function readAll(): PendingInstalmentPayment[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(items: PendingInstalmentPayment[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Storage unavailable (private mode) — the success callback still records.
  }
}

export function savePendingInstalmentPayment(item: Omit<PendingInstalmentPayment, "createdAt">) {
  const items = readAll().filter((p) => p.reference !== item.reference);
  items.push({ ...item, createdAt: Date.now() });
  writeAll(items);
}

function updatePending(reference: string, patch: Partial<PendingInstalmentPayment>) {
  writeAll(readAll().map((p) => (p.reference === reference ? { ...p, ...patch } : p)));
}

export function removePendingInstalmentPayment(reference: string) {
  writeAll(readAll().filter((p) => p.reference !== reference));
}

function isAlreadyRecordedError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : "").toLowerCase();
  const status = err instanceof ApiError ? err.statusCode : 0;
  return (
    status === 409 ||
    msg.includes("already") ||
    msg.includes("duplicate") ||
    msg.includes("unique")
  );
}

export type RecordResult = "recorded" | "already_recorded" | "not_yet";

/**
 * Ask the server to record one repayment. Safe to call repeatedly.
 */
export async function recordInstalmentPayment(item: {
  reference: string;
  amount: number;
  gateway: "flutterwave" | "nomba";
  gatewayRef?: string;
}): Promise<RecordResult> {
  if (inFlight.has(item.reference)) return "not_yet";
  inFlight.add(item.reference);
  try {
    const numericId = item.gatewayRef && /^\d+$/.test(item.gatewayRef) ? Number(item.gatewayRef) : undefined;
    await apiClient.instalments.recordGatewayPayment({
      amount: item.amount,
      paymentMethod: item.gateway,
      reference: item.reference,
      ...(numericId ? { transactionId: numericId } : {}),
    });
    removePendingInstalmentPayment(item.reference);
    return "recorded";
  } catch (err) {
    if (isAlreadyRecordedError(err)) {
      removePendingInstalmentPayment(item.reference);
      return "already_recorded";
    }
    if (item.gatewayRef) updatePending(item.reference, { gatewayRef: item.gatewayRef });
    return "not_yet";
  } finally {
    inFlight.delete(item.reference);
  }
}

/**
 * Retry every stored repayment for this member. Returns how many were newly
 * recorded so the caller can refresh the plan.
 */
export async function retryPendingInstalmentPayments(userId: string): Promise<number> {
  const now = Date.now();
  const all = readAll();
  const fresh = all.filter((p) => now - p.createdAt < MAX_AGE_MS);
  if (fresh.length !== all.length) writeAll(fresh);

  let recorded = 0;
  for (const p of fresh.filter((x) => x.userId === userId)) {
    const res = await recordInstalmentPayment(p);
    if (res === "recorded") recorded += 1;
  }
  return recorded;
}

export function getPendingInstalmentPayments(userId: string): PendingInstalmentPayment[] {
  return readAll().filter((p) => p.userId === userId);
}

/**
 * After the gateway popup closes without a success callback (typical for bank
 * transfer), retry a few times while the page is open.
 */
export function scheduleInstalmentRetries(userId: string, onRecorded: () => void) {
  const delays = [5_000, 60_000, 3 * 60_000, 10 * 60_000];
  const timers = delays.map((ms) =>
    window.setTimeout(async () => {
      const n = await retryPendingInstalmentPayments(userId);
      if (n > 0) onRecorded();
    }, ms)
  );
  return () => timers.forEach((t) => window.clearTimeout(t));
}
