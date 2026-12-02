import { ESTIMATE_FEE_BPS, RULES } from "./constants";
import type { Action, PnlInfo, Security, Status, TokenAccountInfo } from "./types";

const usd = (n: number) =>
  n >= 1000 ? `$${Math.round(n).toLocaleString("en-US")}` : `$${n.toFixed(n < 1 ? 2 : 0)}`;

/**
 * Estimates what selling a whole position would return, using the token's total pool
 * liquidity from CoinGecko as a constant-product depth. One side of a pool holds roughly
 * half its reserve, so a sale of value V into depth D returns V * D / (D + V), minus fees.
 * It is an estimate: concentrated-liquidity pools and multi-pool routing can do better.
 */
export function estimateExit(valueUsd: number | null, liquidityUsd: number | null, feeBps = ESTIMATE_FEE_BPS) {
  if (valueUsd == null || valueUsd <= 0) return { exitValueUsd: valueUsd == null ? null : 0, exitImpactPct: null };
  if (liquidityUsd == null || liquidityUsd <= 0) return { exitValueUsd: 0, exitImpactPct: 100 };
  const depth = liquidityUsd / 2;
  const out = ((valueUsd * depth) / (depth + valueUsd)) * (1 - feeBps / 10_000);
  return { exitValueUsd: out, exitImpactPct: (1 - out / valueUsd) * 100 };
}

export interface ClassifyInput {
  isProtected: boolean;
  balanceRaw: string;
  decimals: number;
  accounts: TokenAccountInfo[];
  priceUsd: number | null;
  liquidityUsd: number | null;
  exitValueUsd: number | null;
  exitImpactPct: number | null;
  security: Security | null;
}

export interface Classification {
  status: Status;
  action: Action;
  reasons: string[];
}

export function classify(i: ClassifyInput): Classification {
  if (i.isProtected) {
    return { status: "protected", action: "keep", reasons: ["SOL, a major stablecoin or liquid-staked SOL. Never touched."] };
  }

  const isEmpty = BigInt(i.balanceRaw || "0") === BigInt(0);
  const frozen = i.accounts.some((a) => a.frozen);

  if (frozen) {
    return {
      status: "skipped",
      action: "none",
      reasons: ["Frozen by the token issuer. It cannot be sold, burned or closed."],
    };
  }

  if (isEmpty) {
    const blocked = i.accounts.find((a) => a.closeBlocked);
    if (blocked && i.accounts.every((a) => a.closeBlocked)) {
      return { status: "skipped", action: "none", reasons: [blocked.closeBlocked!] };
    }
    return { status: "empty", action: "close", reasons: ["Empty token account still holding rent."] };
  }

  if (i.decimals === 0 && i.balanceRaw === "1") {
    return { status: "skipped", action: "none", reasons: ["Looks like an NFT. Graveyard leaves NFTs alone."] };
  }

  if (i.priceUsd == null && (i.liquidityUsd == null || i.liquidityUsd === 0)) {
    return { status: "dead", action: "burn", reasons: ["No market price or liquidity on CoinGecko."] };
  }

  if (i.liquidityUsd != null && i.liquidityUsd < RULES.deadLiquidityUsd) {
    return {
      status: "dead",
      action: "burn",
      reasons: [`Only ${usd(i.liquidityUsd)} of liquidity left across all pools.`],
    };
  }

  if (i.exitValueUsd != null && i.exitValueUsd < RULES.dustUsd) {
    return {
      status: "dead",
      action: "burn",
      reasons: [`Worth about ${usd(i.exitValueUsd)} to sell, less than closing the account returns in rent.`],
    };
  }

  const reasons: string[] = [];
  if (i.exitImpactPct != null && i.exitImpactPct > RULES.highImpactPct) {
    reasons.push(`Selling everything would lose about ${i.exitImpactPct.toFixed(1)}% to price impact.`);
  }
  if (i.liquidityUsd != null && i.liquidityUsd < RULES.thinLiquidityUsd) {
    reasons.push(`Thin liquidity: ${usd(i.liquidityUsd)} across all pools.`);
  }
  const s = i.security;
  if (s) {
    if (s.honeypot === "yes") reasons.push("Flagged as a possible honeypot.");
    if (s.mintAuthority) reasons.push("Mint authority is still active, so supply can be inflated.");
    if (s.freezeAuthority) reasons.push("Freeze authority is active, so the issuer can freeze holdings.");
    if (s.top10Pct != null && s.top10Pct > RULES.top10ConcentrationPct) {
      reasons.push(`Top 10 holders own ${s.top10Pct.toFixed(1)}% of supply.`);
    }
    if (s.devHoldingPct != null && s.devHoldingPct > RULES.devHoldingPct) {
      reasons.push(`Developer wallet holds ${s.devHoldingPct.toFixed(1)}% of supply.`);
    }
    if (s.gtScore != null && s.gtScore < RULES.minGtScore) {
      reasons.push(`Low GeckoTerminal trust score (${Math.round(s.gtScore)}/100).`);
    }
  }

  if (reasons.length) return { status: "dying", action: "sell", reasons };
  return { status: "alive", action: "keep", reasons: ["Liquid, with no risk flags."] };
}

export interface PnlStatInput {
  average_buy_price_usd: string | null;
  total_buy_usd: string | null;
  total_sell_usd: string | null;
  realized_pnl_usd: string | null;
  unrealized_pnl_usd: string | null;
  total_buy_token_amount: string | null;
  total_sell_token_amount: string | null;
}

export const num = (v: string | number | null | undefined): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Cost basis of what is still held. Only tokens the wallet actually bought carry a cost:
 * airdropped or transferred-in tokens are capped out, so the loss is never overstated.
 */
export function buildPnl(stat: PnlStatInput | undefined, balance: number): PnlInfo | null {
  if (!stat) return null;
  const avgBuy = num(stat.average_buy_price_usd);
  const bought = num(stat.total_buy_token_amount) ?? 0;
  const sold = num(stat.total_sell_token_amount) ?? 0;
  const stillHeldFromBuys = Math.max(0, Math.min(balance, bought - sold));
  const remainingCostUsd = avgBuy && avgBuy > 0 ? avgBuy * stillHeldFromBuys : null;
  return {
    avgBuyUsd: avgBuy && avgBuy > 0 ? avgBuy : null,
    totalBuyUsd: num(stat.total_buy_usd),
    totalSellUsd: num(stat.total_sell_usd),
    realizedUsd: num(stat.realized_pnl_usd),
    unrealizedUsd: num(stat.unrealized_pnl_usd),
    remainingCostUsd,
  };
}

/** Loss locked in by exiting now: sold at the exit estimate (dying) or burned for nothing (dead). */
export function harvestableLoss(status: Status, pnl: PnlInfo | null, exitValueUsd: number | null) {
  if (!pnl?.remainingCostUsd) return 0;
  if (status === "dead") return pnl.remainingCostUsd;
  if (status === "dying") return Math.max(0, pnl.remainingCostUsd - (exitValueUsd ?? 0));
  return 0;
}

export const STATUS_ORDER: Status[] = ["dead", "dying", "empty", "alive", "protected", "skipped"];
