import { jsonError } from "@/lib/server/http";
import { getUsdRates } from "@/lib/server/coingecko";
import { connection } from "next/server";

export async function GET() {
  await connection();
  try {
    const { rates, endpoint } = await getUsdRates();
    return Response.json(
      { rates, source: { provider: "coingecko", endpoint, fetchedAt: new Date().toISOString() } },
      { headers: { "cache-control": "public, max-age=300" } },
    );
  } catch (err) {
    return jsonError(err);
  }
}
