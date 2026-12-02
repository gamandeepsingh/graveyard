import "server-only";
import { UpstreamError } from "./throttle";

export function jsonError(err: unknown) {
  if (err instanceof UpstreamError) {
    const status = err.status === 429 ? 429 : err.status >= 500 ? 502 : err.status;
    return Response.json({ error: err.message, provider: err.provider }, { status });
  }
  console.error(err);
  return Response.json({ error: "Unexpected server error" }, { status: 500 });
}
