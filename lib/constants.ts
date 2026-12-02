export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** Mints Graveyard never offers to sell or burn: SOL, major stablecoins, liquid-staked SOL. */
export const PROTECTED_MINTS: Record<string, string> = {
  [WSOL_MINT]: "Wrapped SOL",
  [USDC_MINT]: "USDC",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": "PYUSD",
  USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA: "USDS",
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: "mSOL",
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: "JitoSOL",
  bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1: "bSOL",
  jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v: "JupSOL",
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm": "INF",
};

/** Classification thresholds. Kept in one place so the README and UI can quote them. */
export const RULES = {
  /** Total pool liquidity below this (USD) means the token is effectively dead. */
  deadLiquidityUsd: 1_000,
  /** A position worth less than this to sell is dust: burning it is the better move. */
  dustUsd: 1,
  /** Liquidity below this (USD) is a "dying" signal. */
  thinLiquidityUsd: 25_000,
  /** Estimated price impact above this (%) is a "dying" signal. */
  highImpactPct: 10,
  /** Top-10 holders owning more than this (%) is a "dying" signal. */
  top10ConcentrationPct: 60,
  /** CoinGecko/GeckoTerminal score below this is a "dying" signal. */
  minGtScore: 30,
  /** Developer wallet holding more than this (%) is a "dying" signal. */
  devHoldingPct: 20,
} as const;

/** Assumed swap fee (bps) for the CoinGecko-based exit estimate. */
export const ESTIMATE_FEE_BPS = 30;
