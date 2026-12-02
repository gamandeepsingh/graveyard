import "server-only";
import { PublicKey } from "@solana/web3.js";
import { buildPnl, classify, estimateExit, harvestableLoss, num, STATUS_ORDER } from "@/lib/analysis";
import { PROTECTED_MINTS, WSOL_MINT } from "@/lib/constants";
import type { Holding, ScanResult, Security, Source, Status, TokenAccountInfo } from "@/lib/types";
import {
  coingeckoCallCount,
  getSolPriceUsd,
  getTokenInfo,
  getTokensMulti,
  getWalletBalances,
  getWalletPnl,
  type CgTokenInfo,
  type CgWalletBalance,
} from "./coingecko";
import { getTokenAccounts, rpcCallCount } from "./rpc";

const NATIVE_KEY = "native:SOL";
/** Cap on per-token security lookups per scan, highest-value positions first. */
const MAX_SECURITY_LOOKUPS = 60;

/** Accepts any 32-byte base58 address, including off-curve (PDA) wallets such as Squads vaults. */
export function isValidWallet(address: string) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return false;
  try {
    return new PublicKey(address).toBytes().length === 32;
  } catch {
    return false;
  }
}

const src = (provider: Source["provider"], endpoint: string, fetchedAt: string): Source => ({
  provider,
  endpoint,
  fetchedAt,
});

function toSecurity(info: CgTokenInfo): Security {
  const yesNo = (v: string | null) => (v == null ? null : v.toLowerCase() === "yes");
  const hp = String(info.is_honeypot ?? "unknown").toLowerCase();
  return {
    mintAuthority: yesNo(info.mint_authority),
    freezeAuthority: yesNo(info.freeze_authority),
    honeypot: hp === "yes" || hp === "true" ? "yes" : hp === "no" || hp === "false" ? "no" : "unknown",
    top10Pct: num(info.holders?.distribution_percentage?.top_10),
    gtScore: info.gt_score ?? null,
    devHoldingPct: num(info.developer_holding_percentage),
    holderCount: info.holders?.count ?? null,
  };
}

interface Draft {
  mint: string;
  cg: CgWalletBalance | null;
  accounts: TokenAccountInfo[];
  name: string;
  symbol: string;
  image: string | null;
  decimals: number;
  balanceRaw: bigint;
  priceUsd: number | null;
  liquidityUsd: number | null;
  change24hPct: number | null;
  priceSource: Source | null;
}

export async function scanWallet(wallet: string): Promise<ScanResult> {
  const cgStart = coingeckoCallCount();
  const rpcStart = rpcCallCount();
  const now = () => new Date().toISOString();
  const warnings: string[] = [];

  const [balRes, pnlRes, accRes, solRes] = await Promise.allSettled([
    getWalletBalances(wallet),
    getWalletPnl(wallet),
    getTokenAccounts(wallet),
    getSolPriceUsd(),
  ]);
  const fetchedAt = now();

  if (balRes.status === "rejected") throw balRes.reason;
  const bal = balRes.value;
  if (bal.truncated) warnings.push(`This wallet has ${bal.totalHoldings} holdings. Only the first ${bal.balances.length} were analysed.`);

  const pnlStats = pnlRes.status === "fulfilled" ? pnlRes.value.stats : [];
  if (pnlRes.status === "rejected") warnings.push("PnL data was unavailable, so losses could not be calculated.");

  const accounts = accRes.status === "fulfilled" ? accRes.value : [];
  if (accRes.status === "rejected") {
    warnings.push("Could not read token accounts from Solana RPC. Burn, close and rent figures are unavailable.");
  }

  const solPriceUsd = solRes.status === "fulfilled" ? solRes.value : null;

  /* 1. Merge CoinGecko balances with on-chain token accounts, keyed by mint. */
  const drafts = new Map<string, Draft>();
  for (const b of bal.balances) {
    if (b.network !== "solana") continue;
    const key = b.token_type === "native" ? NATIVE_KEY : b.address;
    drafts.set(key, {
      mint: key,
      cg: b,
      accounts: [],
      name: b.name ?? "Unknown token",
      symbol: b.symbol ?? "?",
      image: null,
      decimals: b.decimals,
      balanceRaw: BigInt(b.balance_raw || "0"),
      priceUsd: num(b.price_usd),
      liquidityUsd: num(b.total_reserve_in_usd),
      change24hPct: num(b.h24_price_change_percentage),
      priceSource: src("coingecko", bal.endpoint, fetchedAt),
    });
  }

  for (const a of accounts) {
    let d = drafts.get(a.mint);
    if (!d) {
      d = {
        mint: a.mint,
        cg: null,
        accounts: [],
        name: "Unknown token",
        symbol: "?",
        image: null,
        decimals: a.decimals,
        balanceRaw: BigInt(0),
        priceUsd: null,
        liquidityUsd: null,
        change24hPct: null,
        priceSource: null,
      };
      drafts.set(a.mint, d);
    }
    d.accounts.push(a);
  }
  // On-chain balances are the source of truth for what can be burned.
  if (accRes.status === "fulfilled") {
    for (const d of drafts.values()) {
      if (d.mint === NATIVE_KEY) continue;
      d.balanceRaw = d.accounts.reduce((s, a) => s + BigInt(a.amountRaw), BigInt(0));
    }
  }

  /* 2. Names, images and market data for every SPL mint (fills tokens the wallet endpoint missed). */
  const splMints = [...drafts.keys()].filter((k) => k !== NATIVE_KEY);
  try {
    const multi = await getTokensMulti(splMints);
    const multiAt = now();
    for (const [mint, t] of multi.tokens) {
      const d = drafts.get(mint);
      if (!d) continue;
      d.image = t.image_url && !t.image_url.includes("missing") ? t.image_url : null;
      if (d.name === "Unknown token" && t.name) d.name = t.name;
      if (d.symbol === "?" && t.symbol) d.symbol = t.symbol;
      if (d.priceUsd == null && num(t.price_usd) != null) {
        d.priceUsd = num(t.price_usd);
        d.liquidityUsd = num(t.total_reserve_in_usd);
        d.priceSource = src("coingecko", multi.endpoint, multiAt);
      }
    }
  } catch {
    warnings.push("Token metadata lookup failed. Some names and logos are missing.");
  }

  /* 3. First pass: classify without security data to find the positions worth a deeper look. */
  const pnlByMint = new Map(pnlStats.filter((s) => s.network === "solana").map((s) => [s.address, s]));
  const prelim = [...drafts.values()].map((d) => {
    const balance = Number(d.balanceRaw) / 10 ** d.decimals;
    const paper = d.priceUsd != null ? d.priceUsd * balance : null;
    const isProtected = d.mint === NATIVE_KEY || d.mint in PROTECTED_MINTS;
    const exit = isProtected ? { exitValueUsd: paper, exitImpactPct: 0 } : estimateExit(paper, d.liquidityUsd);
    const base = {
      isProtected,
      balanceRaw: d.balanceRaw.toString(),
      decimals: d.decimals,
      accounts: d.accounts,
      priceUsd: d.priceUsd,
      liquidityUsd: d.liquidityUsd,
      ...exit,
    };
    return { d, balance, paper, exit, base, first: classify({ ...base, security: null }) };
  });

  const needSecurity = prelim
    .filter((p) => p.first.status === "alive" || p.first.status === "dying")
    .sort((a, b) => (b.paper ?? 0) - (a.paper ?? 0))
    .slice(0, MAX_SECURITY_LOOKUPS);

  const security = new Map<string, { sec: Security; at: string; endpoint: string }>();
  await Promise.all(
    needSecurity.map(async (p) => {
      try {
        const { info, endpoint } = await getTokenInfo(p.d.mint);
        if (info) {
          security.set(p.d.mint, { sec: toSecurity(info), at: now(), endpoint });
          if (!p.d.image && info.image_url && !info.image_url.includes("missing")) p.d.image = info.image_url;
        }
      } catch {
        /* a single failed lookup should not fail the scan */
      }
    }),
  );

  /* 4. Final classification, loss math and provenance. */
  const holdings: Holding[] = prelim.map(({ d, balance, paper, exit, base }) => {
    const sec = security.get(d.mint);
    const c = classify({ ...base, security: sec?.sec ?? null });
    const pnl = buildPnl(pnlByMint.get(d.mint === NATIVE_KEY ? WSOL_MINT : d.mint), balance);
    const exitValueUsd = c.status === "dead" ? 0 : exit.exitValueUsd;
    const closable = d.accounts.filter((a) => !a.frozen && !a.closeBlocked);
    const rentLamports =
      c.status === "dead" || c.status === "empty" ? closable.reduce((s, a) => s + a.lamports, 0) : 0;

    const sources: Holding["sources"] = {};
    if (d.cg) sources.balance = src("coingecko", bal.endpoint, fetchedAt);
    if (d.priceSource) {
      sources.price = d.priceSource;
      sources.liquidity = d.priceSource;
    }
    if (sec) sources.security = src("coingecko", sec.endpoint, sec.at);
    if (pnl) sources.pnl = src("coingecko", "/onchain/wallets/{address}/pnl", fetchedAt);
    if (d.accounts.length) sources.accounts = src("solana-rpc", "getTokenAccountsByOwner", fetchedAt);

    return {
      mint: d.mint,
      symbol: d.mint === NATIVE_KEY ? "SOL" : d.symbol,
      name: d.mint === NATIVE_KEY ? "Solana" : d.name,
      image: d.image,
      decimals: d.decimals,
      balance,
      balanceRaw: d.balanceRaw.toString(),
      accounts: d.accounts,
      priceUsd: d.priceUsd,
      paperValueUsd: paper,
      liquidityUsd: d.liquidityUsd,
      change24hPct: d.change24hPct,
      exitValueUsd,
      exitImpactPct: c.status === "dead" ? 100 : exit.exitImpactPct,
      security: sec?.sec ?? null,
      pnl,
      harvestableLossUsd: harvestableLoss(c.status, pnl, exitValueUsd),
      rentLamports,
      status: c.status,
      action: c.action,
      reasons: c.reasons,
      sources,
    };
  });

  holdings.sort(
    (a, b) =>
      STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
      b.harvestableLossUsd - a.harvestableLossUsd ||
      (b.paperValueUsd ?? 0) - (a.paperValueUsd ?? 0),
  );

  const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0])) as Record<Status, number>;
  let paperValueUsd = 0;
  let exitValueUsd = 0;
  let harvestable = 0;
  let reclaimableLamports = 0;
  for (const h of holdings) {
    counts[h.status]++;
    paperValueUsd += h.paperValueUsd ?? 0;
    exitValueUsd += h.exitValueUsd ?? 0;
    harvestable += h.harvestableLossUsd;
    reclaimableLamports += h.rentLamports;
  }

  return {
    wallet,
    scannedAt: now(),
    solPriceUsd,
    totals: {
      paperValueUsd,
      exitValueUsd,
      gapUsd: Math.max(0, paperValueUsd - exitValueUsd),
      harvestableLossUsd: harvestable,
      reclaimableLamports,
      reclaimableSol: reclaimableLamports / 1e9,
      counts,
    },
    holdings,
    warnings,
    apiCalls: { coingecko: coingeckoCallCount() - cgStart, rpc: rpcCallCount() - rpcStart },
  };
}
