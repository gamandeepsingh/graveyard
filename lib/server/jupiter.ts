import "server-only";
import { createThrottle, UpstreamError } from "./throttle";

const BASE = "https://api.jup.ag/swap/v2";

// Keyless access is 0.5 RPS; a free key from developers.jup.ag raises it to 1 RPS.
const throttle = createThrottle(process.env.JUPITER_API_KEY ? 55 : 28, 1);

function headers(extra: Record<string, string> = {}) {
  const h: Record<string, string> = { accept: "application/json", ...extra };
  if (process.env.JUPITER_API_KEY) h["x-api-key"] = process.env.JUPITER_API_KEY;
  return h;
}

export interface JupOrder {
  requestId: string;
  inAmount: string;
  outAmount: string;
  inUsdValue?: number;
  outUsdValue?: number;
  priceImpact?: number;
  router?: string;
  feeBps?: number;
  transaction: string | null;
  errorCode?: number;
  errorMessage?: string;
  error?: string;
}

export async function getOrder(params: { inputMint: string; outputMint: string; amount: string; taker?: string }) {
  const qs = new URLSearchParams({ inputMint: params.inputMint, outputMint: params.outputMint, amount: params.amount });
  if (params.taker) qs.set("taker", params.taker);
  const res = await throttle(() =>
    fetch(`${BASE}/order?${qs}`, { headers: headers(), signal: AbortSignal.timeout(20_000), cache: "no-store" }),
  );
  const body = (await res.json().catch(() => ({}))) as JupOrder;
  if (!res.ok) {
    // "Failed to get quotes" means no route exists: the token is not tradable anywhere Jupiter routes.
    const msg = body.error ?? `Jupiter /order returned ${res.status}`;
    throw new UpstreamError(msg, res.status === 429 ? 429 : 400, "jupiter");
  }
  return body;
}

export async function executeOrder(signedTransaction: string, requestId: string) {
  const res = await fetch(`${BASE}/execute`, {
    method: "POST",
    headers: headers({ "content-type": "application/json" }),
    body: JSON.stringify({ signedTransaction, requestId }),
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as {
    status?: "Success" | "Failed";
    signature?: string;
    code?: number;
    error?: string;
    totalInputAmount?: string;
    totalOutputAmount?: string;
  };
  if (!res.ok) throw new UpstreamError(body.error ?? `Jupiter /execute returned ${res.status}`, res.status, "jupiter");
  return body;
}
