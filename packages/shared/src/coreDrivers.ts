// Shared definitions for the Green Card Core Driver Growth Pool fees.
//
// This is the single source of truth for the per-activation fee each Core Driver
// earns. Both the admin display (CoreDriversPage) and the payout RPC
// (public.distribute_core_driver_bonuses) read the `core_driver_fees` config in
// `system_configs`, seeded from DEFAULT_CORE_DRIVER_FEES below.

export const CORE_DRIVER_FEES_CONFIG_KEY = "core_driver_fees";

export type CoreDriverType = "operational" | "finance_partner";

export interface CoreDriverFeeEntry {
  id: string;
  name: string;
  email: string;
  roleTitle?: string;
  driverType: CoreDriverType;
  /** Naira credited to this driver per Green Card activation. */
  amount: number;
  termNotice?: string;
  /** The super admin row is locked and cannot be edited (stays ₦100). */
  locked?: boolean;
}

export interface CoreDriverFeesConfig {
  participants: CoreDriverFeeEntry[];
}

/** Seed values — the 9 participants as shown. The super admin is locked at ₦100. */
export const DEFAULT_CORE_DRIVER_FEES: CoreDriverFeeEntry[] = [
  {
    id: "driver-1",
    name: "Elijah Ajibade",
    email: "developerelijah360@gmail.com",
    roleTitle: "Co-Founder & Lead Developer",
    driverType: "operational",
    amount: 100,
    locked: true,
  },
  {
    id: "driver-2",
    name: "Esther Adetayo",
    email: "estherbola888@gmail.com",
    roleTitle: "Core Operations Driver",
    driverType: "operational",
    amount: 100,
  },
  {
    id: "driver-3",
    name: "Taiwo Oluwadahunsola",
    email: "ifoodeconomy@gmail.com",
    roleTitle: "Core Operations Driver",
    driverType: "operational",
    amount: 50,
  },
  {
    id: "driver-4",
    name: "David Omokanye",
    email: "davidomokanye141@gmail.com",
    roleTitle: "Core Operations Driver",
    driverType: "operational",
    amount: 50,
  },
  {
    id: "driver-5",
    name: "Fortune Etuk",
    email: "efortunefb@gmail.com",
    roleTitle: "Core Operations Driver",
    driverType: "operational",
    amount: 50,
  },
  {
    id: "driver-6",
    name: "Tony Inyang",
    email: "tonyinyang118@gmail.com",
    roleTitle: "Core Operations Driver",
    driverType: "operational",
    amount: 50,
  },
  {
    id: "driver-8",
    name: "Juliana Chikaodi Obinwanne",
    email: "shekinahexcellency@gmail.com",
    roleTitle: "Core Operations Driver",
    driverType: "operational",
    amount: 25,
    termNotice: "Commenced from Oct 1, 2026 Launch",
  },
  {
    id: "driver-9",
    name: "Olubunmi Aluko",
    email: "bunmialuko2010@gmail.com",
    roleTitle: "Green Card Project Consultant & Core Driver",
    driverType: "operational",
    amount: 50,
    termNotice: "Commenced from Oct 1, 2026 Launch",
  },
  {
    id: "driver-10",
    name: "Oluwafemi Olaleye",
    email: "femmaleye@gmail.com",
    roleTitle: "Core Partner (Finance)",
    driverType: "finance_partner",
    amount: 100,
    termNotice: "3-Year Statutory Term (Sept 27, 2026 - Sept 27, 2029)",
  },
];

/**
 * Normalise whatever is stored in `system_configs.core_driver_fees` (a JSON
 * object `{ participants: [...] }` or a bare array) into a validated list.
 * Falls back to DEFAULT_CORE_DRIVER_FEES when the value is missing/invalid.
 */
export function parseCoreDriverFees(value: unknown): CoreDriverFeeEntry[] {
  const raw = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray((value as CoreDriverFeesConfig).participants)
      ? (value as CoreDriverFeesConfig).participants
      : null;

  if (!raw || raw.length === 0) return DEFAULT_CORE_DRIVER_FEES;

  const parsed = raw
    .map((entry, index): CoreDriverFeeEntry | null => {
      if (!entry || typeof entry !== "object") return null;
      const e = entry as Record<string, unknown>;
      const email = typeof e.email === "string" ? e.email.trim() : "";
      const name = typeof e.name === "string" ? e.name.trim() : "";
      const amount = Number(e.amount);
      if (!email || !name || !Number.isFinite(amount)) return null;
      return {
        id: typeof e.id === "string" && e.id ? e.id : `driver-${index + 1}`,
        name,
        email,
        roleTitle: typeof e.roleTitle === "string" ? e.roleTitle : undefined,
        driverType: e.driverType === "finance_partner" ? "finance_partner" : "operational",
        amount: Math.max(0, Math.round(amount * 100) / 100),
        termNotice: typeof e.termNotice === "string" ? e.termNotice : undefined,
        locked: e.locked === true,
      };
    })
    .filter((e): e is CoreDriverFeeEntry => e !== null);

  return parsed.length > 0 ? parsed : DEFAULT_CORE_DRIVER_FEES;
}
