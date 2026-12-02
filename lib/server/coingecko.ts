import "server-only";
import { createCache, createThrottle, UpstreamError } from "./throttle";

const BASE = "https://pro-api.coingecko.com/api/v3";

// Analyst plan: 500 calls/min. Leave headroom for parallel scans.
const throttle = createThrottle(420, 8);
const cache = createCache<{ body: unknown }>(2_000, 5 * 60_000);

let callCount = 0;
export const coingeckoCallCount = () => callCount;

function apiKey() {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new UpstreamError("COINGECKO_API_KEY is not set", 500, "coingecko");
  return key;
}

interface GetOptions {
  /** Cache lifetime in ms. Defaults to 5 minutes. 0 disables caching. */
  ttlMs?: number;
  /** Treat 404 as "no data" and resolve to null instead of throwing. */
  allow404?: boolean;
}

export async function cgGet<T>(
  path: string,
  params: Record<string, string | number | undefined> = {},
  opts: GetOptions = {},
): Promise<T | null> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
  const url = `${BASE}${path}${qs.size ? `?${qs}` : ""}`;

  const ttl = opts.ttlMs ?? 5 * 60_000;
  if (ttl > 0) {
    const hit = cache.get(url);
    if (hit) return hit.body as T;
  }

  for (let attempt = 0; ; attempt++) {
    const res = await throttle(() => {
      callCount++;
      return fetch(url, {
        headers: { "x-cg-pro-api-key": apiKey(), accept: "application/json" },
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
    });

    if (res.ok) {
      const body = (await res.json()) as T;
      if (ttl > 0) cache.set(url, { body }, { ttl });
      return body;
    }
    if (res.status === 404 && opts.allow404) return null;
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      const retryAfter = Number(res.headers.get("retry-after"));
      await new Promise((r) => setTimeout(r, retryAfter > 0 ? retryAfter * 1000 : 800 * 2 ** attempt));
      continue;
    }
    const text = await res.text().catch(() => "");
    throw new UpstreamError(`CoinGecko ${res.status} on ${path}: ${text.slice(0, 200)}`, res.status, "coingecko");
  }
}

/* ---------- Response shapes (only the fields Graveyard reads) ---------- */

export interface CgWalletBalance {
  network: string;
  address: string;
  token_type: "native" | "spl" | "erc20";
  name: string | null;
  symbol: string | null;
  decimals: number;
  coingecko_coin_id: string | null;
  balance_raw: string;
  balance: string | null;
  price_usd: string | null;
  value_usd: string | null;
  h24_price_change_percentage: string | null;
  total_reserve_in_usd: string | null;
}

interface CgWalletBalancesResponse {
  data: {
    attributes: {
      total_value_usd: string | null;
      total_holdings: number;
      balances: CgWalletBalance[];
    };
  };
}

export interface CgPnlTokenStat {
  network: string;
  address: string;
  symbol: string | null;
  realized_pnl_usd: string | null;
  unrealized_pnl_usd: string | null;
  average_buy_price_usd: string | null;
  total_buy_usd: string | null;
  total_sell_usd: string | null;
  total_buy_token_amount: string | null;
  total_sell_token_amount: string | null;
}

interface CgWalletPnlResponse {
  data: {
    attributes: {
      total_realized_pnl_usd: string | null;
      total_unrealized_pnl_usd: string | null;
      total_tokens: number;
      token_stats: CgPnlTokenStat[];
    };
  };
}

export interface CgTokenInfo {
  address: string;
  name: string | null;
  symbol: string | null;
  image_url: string | null;
  gt_score: number | null;
  holders: {
    count: number | null;
    distribution_percentage: { top_10: string | null } | null;
  } | null;
  mint_authority: string | null;
  freeze_authority: string | null;
  is_honeypot: string | boolean | null;
  developer_holding_percentage: string | null;
}

export interface CgTokenData {
  address: string;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  image_url: string | null;
  price_usd: string | null;
  total_reserve_in_usd: string | null;
}

/* ---------- Endpoint wrappers ---------- */

const MAX_PAGES = 5;

export async function getWalletBalances(wallet: string) {
  const path = `/onchain/wallets/${wallet}/balances`;
  const all: CgWalletBalance[] = [];
  let total = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await cgGet<CgWalletBalancesResponse>(
      path,
      { networks: "solana", per_page: 100, page },
      { ttlMs: 60_000 },
    );
    const attrs = res?.data.attributes;
    if (!attrs) break;
    total = attrs.total_holdings;
    all.push(...attrs.balances);
    if (attrs.balances.length < 100 || all.length >= total) break;
  }
  return { balances: all, totalHoldings: total, endpoint: "/onchain/wallets/{address}/balances", truncated: all.length < total };
}

export async function getWalletPnl(wallet: string) {
  const path = `/onchain/wallets/${wallet}/pnl`;
  const all: CgPnlTokenStat[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await cgGet<CgWalletPnlResponse>(
      path,
      { networks: "solana", per_page: 100, page },
      { ttlMs: 60_000 },
    );
    const stats = res?.data.attributes.token_stats ?? [];
    all.push(...stats);
    if (stats.length < 100) break;
  }
  return { stats: all, endpoint: "/onchain/wallets/{address}/pnl" };
}

export async function getTokenInfo(mint: string) {
  const path = `/onchain/networks/solana/tokens/${mint}/info`;
  const res = await cgGet<{ data: { attributes: CgTokenInfo } }>(path, {}, { ttlMs: 10 * 60_000, allow404: true });
  return { info: res?.data.attributes ?? null, endpoint: "/onchain/networks/solana/tokens/{address}/info" };
}

/** Market data for up to 50 tokens per call (Analyst plan). Used for tokens the wallet endpoint could not price. */
export async function getTokensMulti(mints: string[]) {
  const out = new Map<string, CgTokenData>();
  for (let i = 0; i < mints.length; i += 50) {
    const chunk = mints.slice(i, i + 50);
    const path = `/onchain/networks/solana/tokens/multi/${chunk.join(",")}`;
    const res = await cgGet<{ data: Array<{ attributes: CgTokenData }> }>(path, {}, { allow404: true });
    for (const t of res?.data ?? []) out.set(t.attributes.address, t.attributes);
  }
  return { tokens: out, endpoint: "/onchain/networks/solana/tokens/multi/{addresses}" };
}

/** USD -> other fiat, derived from CoinGecko's BTC exchange-rate table. */
export async function getUsdRates() {
  const path = "/exchange_rates";
  const res = await cgGet<{ rates: Record<string, { name: string; unit: string; value: number; type: string }> }>(
    path,
    {},
    { ttlMs: 10 * 60_000 },
  );
  const rates = res?.rates ?? {};
  const usd = rates.usd?.value;
  const out: Record<string, { name: string; unit: string; perUsd: number }> = {};
  if (!usd) return { rates: out, endpoint: path };
  for (const [code, r] of Object.entries(rates)) {
    if (r.type !== "fiat") continue;
    out[code] = { name: r.name, unit: r.unit, perUsd: r.value / usd };
  }
  return { rates: out, endpoint: path };
}

export async function getSolPriceUsd() {
  const path = "/simple/price";
  const res = await cgGet<{ solana?: { usd?: number } }>(path, { ids: "solana", vs_currencies: "usd" }, { ttlMs: 60_000 });
  return res?.solana?.usd ?? null;
}
