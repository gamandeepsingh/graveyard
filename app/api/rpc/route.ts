import { rpcUrl } from "@/lib/server/rpc";

/**
 * JSON-RPC proxy so the browser never sees a private RPC URL or key.
 * Only the methods the cleanup flow needs are forwarded.
 */
const ALLOWED = new Set([
  "getLatestBlockhash",
  "getBlockHeight",
  "isBlockhashValid",
  "simulateTransaction",
  "sendTransaction",
  "getSignatureStatuses",
  "getRecentPrioritizationFees",
  "getBalance",
  "getAccountInfo",
  "getMinimumBalanceForRentExemption",
  "getTokenAccountsByOwner",
  "getGenesisHash",
  "getVersion",
  "getSlot",
  "getEpochInfo",
]);

type RpcReq = { jsonrpc: "2.0"; id: unknown; method: string; params?: unknown };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as RpcReq | RpcReq[] | null;
  if (!body) return Response.json({ error: "Invalid JSON" }, { status: 400 });
  const calls = Array.isArray(body) ? body : [body];
  if (calls.length > 20) return Response.json({ error: "Batch too large" }, { status: 400 });
  const blocked = calls.find((c) => !ALLOWED.has(c?.method));
  if (blocked) {
    return Response.json(
      { jsonrpc: "2.0", id: blocked?.id ?? null, error: { code: -32601, message: `Method not allowed: ${blocked?.method}` } },
      { status: 403 },
    );
  }
  const upstream = await fetch(rpcUrl(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
