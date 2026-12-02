import { Connection, VersionedTransaction } from "@solana/web3.js";

export function proxyConnection() {
  const origin = typeof window === "undefined" ? "http://localhost:3000" : window.location.origin;
  // Plain HTTP polling only: the proxy does not carry websockets.
  return new Connection(`${origin}/api/rpc`, { commitment: "confirmed", disableRetryOnRateLimit: false });
}

export interface SimResult {
  ok: boolean;
  error: string | null;
  unitsConsumed: number | null;
}

export async function simulate(connection: Connection, tx: VersionedTransaction): Promise<SimResult> {
  try {
    const res = await connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
    const err = res.value.err;
    const logs = res.value.logs ?? [];
    const failLine = logs.find((l) => /failed|error/i.test(l));
    return {
      ok: !err,
      error: err ? (failLine ?? JSON.stringify(err)) : null,
      unitsConsumed: res.value.unitsConsumed ?? null,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), unitsConsumed: null };
  }
}

/** Sends a signed transaction and polls until it is confirmed, fails, or its blockhash expires. */
export async function sendAndConfirm(
  connection: Connection,
  tx: VersionedTransaction,
  lastValidBlockHeight: number,
): Promise<{ signature: string; ok: boolean; error: string | null }> {
  const signature = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: false, maxRetries: 3 });
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const { value } = await connection.getSignatureStatuses([signature]);
    const st = value[0];
    if (st?.err) return { signature, ok: false, error: JSON.stringify(st.err) };
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
      return { signature, ok: true, error: null };
    }
    if (i % 5 === 4) {
      const height = await connection.getBlockHeight("confirmed");
      if (height > lastValidBlockHeight) return { signature, ok: false, error: "Transaction expired before it landed" };
    }
  }
  return { signature, ok: false, error: "Timed out waiting for confirmation" };
}

export const explorerTx = (sig: string) => `https://solscan.io/tx/${sig}`;
export const explorerToken = (mint: string) => `https://solscan.io/token/${mint}`;
export const explorerAccount = (addr: string) => `https://solscan.io/account/${addr}`;
