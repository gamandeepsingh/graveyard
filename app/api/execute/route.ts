import { z } from "zod";
import { jsonError } from "@/lib/server/http";
import { executeOrder } from "@/lib/server/jupiter";

const Body = z.object({
  signedTransaction: z.string().min(100).max(5_000),
  requestId: z.string().min(8).max(100),
});

/** Lands a wallet-signed Jupiter order transaction through Jupiter's managed /execute. */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  try {
    const result = await executeOrder(parsed.data.signedTransaction, parsed.data.requestId);
    return Response.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
