/**
 * Console access matrix — the single source of truth for which "consoles" a
 * signed-in account may reach, and therefore which switch tabs appear.
 *
 * One login, many consoles: a member who is also an admin sees a switch to the
 * admin console, an operator sees a switch to the NDC console, etc. The tab is
 * only shown when the account holds more than one console.
 */
import { canAccessAdminPortal, isNdcOperator as isNdcOperatorRole } from "./roles";

export type ConsoleKey = "member" | "admin" | "ndc";

export interface ConsoleOption {
  key: ConsoleKey;
  label: string;
}

export interface ConsoleAccessParams {
  role?: string | null;
  email?: string | null;
  /** True when the account is linked as the operator of an NDC centre. */
  isNdcOperator?: boolean;
}

/**
 * Returns every console the account can reach. Callers render a switch tab when
 * more than one console comes back.
 *
 * Every signed-in account always has the Member Dashboard (a staff account is
 * still a member), so a marketplace/NDC staff who also has member data can
 * always switch back to it.
 */
export function getAccessibleConsoles(params: ConsoleAccessParams): ConsoleOption[] {
  const { role, email, isNdcOperator = false } = params;
  const isStaff = canAccessAdminPortal(role, email);

  const consoles: ConsoleOption[] = [];

  if (isStaff) {
    consoles.push({ key: "admin", label: "Admin Console" });
  }

  // The NDC console is the operator portal (web /ndc). NDC Staff run the NDC
  // section inside the admin console, so they are covered by "admin" above.
  if (isNdcOperator || isNdcOperatorRole(role)) {
    consoles.push({ key: "ndc", label: "NDC Console" });
  }

  consoles.push({ key: "member", label: "Member Dashboard" });

  return consoles;
}

/** Convenience: does the account hold more than one console (show a switch)? */
export function hasMultipleConsoles(params: ConsoleAccessParams): boolean {
  return getAccessibleConsoles(params).length > 1;
}
