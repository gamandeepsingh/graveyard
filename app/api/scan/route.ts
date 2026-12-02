import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/server/http";
import { isValidWallet, scanWallet } from "@/lib/server/scan";

export async function GET(request: NextRequest) {
  const wallet = request.nextUrl.searchParams.get("wallet")?.trim() ?? "";
  if (!isValidWallet(wallet)) {
    return Response.json({ error: "That is not a valid Solana address." }, { status: 400 });
  }
  try {
    const result = await scanWallet(wallet);
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    return jsonError(err);
  }
}
