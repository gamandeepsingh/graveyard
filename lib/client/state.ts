import type { Holding, Source } from "@/lib/types";

export interface LiveQuote {
  loading: boolean;
  tradable?: boolean;
  outUsd?: number;
  impactPct?: number | null;
  reason?: string;
  error?: string;
  source?: Source;
}

export interface ActionRecord {
  mint: string;
  symbol: string;
  action: "burn" | "close" | "sell";
  ok: boolean;
  signature: string | null;
  proceedsUsd: number | null;
  rentLamports: number;
  error: string | null;
  at: string;
}

/** Statuses the user can act on, and which action each one gets. */
export const ACTIONABLE = { dead: "burn", empty: "close", dying: "sell" } as const;

export const closableAccounts = (h: Holding) => h.accounts.filter((a) => !a.frozen && !a.closeBlocked);

export function isSelectable(h: Holding, done: Map<string, ActionRecord>) {
  if (done.get(h.mint)?.ok) return false;
  if (h.status === "dead" || h.status === "empty") return closableAccounts(h).length > 0;
  if (h.status === "dying") return BigInt(h.balanceRaw) > BigInt(0);
  return false;
}
