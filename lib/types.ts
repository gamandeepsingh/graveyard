export type Provider = "coingecko" | "jupiter" | "solana-rpc";

/** Where a number came from, so every figure in the UI can be traced back to its API call. */
export interface Source {
  provider: Provider;
  endpoint: string;
  fetchedAt: string;
}

export type Status = "alive" | "dying" | "dead" | "empty" | "protected" | "skipped";
export type Action = "keep" | "sell" | "burn" | "close" | "none";

export interface TokenAccountInfo {
  address: string;
  mint: string;
  program: "spl-token" | "token-2022";
  amountRaw: string;
  decimals: number;
  frozen: boolean;
  lamports: number;
  /** Token-2022 accounts with withheld transfer fees or confidential balances cannot be closed directly. */
  closeBlocked: string | null;
}

export interface Security {
  mintAuthority: boolean | null;
  freezeAuthority: boolean | null;
  honeypot: "yes" | "no" | "unknown";
  top10Pct: number | null;
  gtScore: number | null;
  devHoldingPct: number | null;
  holderCount: number | null;
}

export interface PnlInfo {
  avgBuyUsd: number | null;
  totalBuyUsd: number | null;
  totalSellUsd: number | null;
  realizedUsd: number | null;
  unrealizedUsd: number | null;
  /** Cost of the tokens still held: average buy price x current balance. */
  remainingCostUsd: number | null;
}

export interface Holding {
  mint: string;
  symbol: string;
  name: string;
  image: string | null;
  decimals: number;
  balance: number;
  balanceRaw: string;
  accounts: TokenAccountInfo[];

  priceUsd: number | null;
  paperValueUsd: number | null;
  liquidityUsd: number | null;
  change24hPct: number | null;

  /** What you could actually get by selling everything now (CoinGecko liquidity estimate). */
  exitValueUsd: number | null;
  exitImpactPct: number | null;

  security: Security | null;
  pnl: PnlInfo | null;
  /** Loss you would lock in by exiting now (sell at exit value, or burn for 0). Always >= 0. */
  harvestableLossUsd: number;

  /** SOL rent that comes back when this token's accounts are closed. */
  rentLamports: number;

  status: Status;
  action: Action;
  reasons: string[];
  sources: Partial<Record<"balance" | "price" | "liquidity" | "security" | "pnl" | "accounts", Source>>;
}

export interface ScanTotals {
  paperValueUsd: number;
  exitValueUsd: number;
  gapUsd: number;
  harvestableLossUsd: number;
  reclaimableLamports: number;
  reclaimableSol: number;
  counts: Record<Status, number>;
}

export interface ScanResult {
  wallet: string;
  scannedAt: string;
  solPriceUsd: number | null;
  totals: ScanTotals;
  holdings: Holding[];
  warnings: string[];
  apiCalls: { coingecko: number; rpc: number };
}
