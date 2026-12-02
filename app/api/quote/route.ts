import type { NextRequest } from "next/server";
import { USDC_MINT } from "@/lib/constants";
import { jsonError } from "@/lib/server/http";
import { getOrder } from "@/lib/server/jupiter";
import { isValidWallet } from "@/lib/server/scan";
import { UpstreamError } from "@/lib/server/throttle";

/**
 * Live Jupiter quote for selling `amount` (raw units) of `mint` into USDC.
 * With `taker`, Jupiter also returns an unsigned transaction and a requestId for /api/execute.
 */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const mint = p.get("mint") ?? "";
  const amount = p.get("amount") ?? "";
  const taker = p.get("taker") ?? undefined;

  if (!isValidWallet(mint)) return Response.json({ error: "Invalid mint" }, { status: 400 });
  if (!/^\d{1,30}$/.test(amount) || BigInt(amount) === BigInt(0)) {
    return Response.json({ error: "Invalid amount" }, { status: 400 });
  }
  if (taker && !isValidWallet(taker)) return Response.json({ error: "Invalid wallet" }, { status: 400 });

  try {
    const order = await getOrder({ inputMint: mint, outputMint: USDC_MINT, amount, taker });
    return Response.json({
      tradable: true,
      requestId: order.requestId,
      inAmount: order.inAmount,
      outAmount: order.outAmount,
      outUsd: Number(order.outAmount) / 1e6,
      inUsdValue: order.inUsdValue ?? null,
      priceImpactPct: order.priceImpact != null ? Math.abs(order.priceImpact) : null,
      router: order.router ?? null,
      feeBps: order.feeBps ?? null,
      transaction: order.transaction,
      errorMessage: order.errorMessage ?? null,
      source: { provider: "jupiter", endpoint: "/swap/v2/order", fetchedAt: new Date().toISOString() },
    });
  } catch (err) {
    if (err instanceof UpstreamError && err.provider === "jupiter" && err.status === 400) {
      return Response.json({
        tradable: false,
        reason: err.message,
        source: { provider: "jupiter", endpoint: "/swap/v2/order", fetchedAt: new Date().toISOString() },
      });
    }
    return jsonError(err);
  }
}
