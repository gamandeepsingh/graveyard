import "server-only";
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from "@/lib/constants";
import type { TokenAccountInfo } from "@/lib/types";
import { UpstreamError } from "./throttle";

export const rpcUrl = () => process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

let callCount = 0;
export const rpcCallCount = () => callCount;

export async function rpcCall<T>(method: string, params: unknown[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    callCount++;
    const res = await fetch(rpcUrl(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 600 * 2 ** attempt));
      continue;
    }
    if (!res.ok) throw new UpstreamError(`Solana RPC ${res.status} on ${method}`, res.status, "solana-rpc");
    const body = (await res.json()) as { result?: T; error?: { message: string } };
    if (body.error) throw new UpstreamError(`Solana RPC ${method}: ${body.error.message}`, 502, "solana-rpc");
    return body.result as T;
  }
}

interface ParsedTokenAccount {
  pubkey: string;
  account: {
    lamports: number;
    data: {
      program: string;
      parsed: {
        info: {
          mint: string;
          state: "initialized" | "frozen";
          tokenAmount: { amount: string; decimals: number };
          extensions?: Array<{ extension: string; state?: Record<string, unknown> }>;
        };
      };
    };
  };
}

function closeBlockedReason(exts: ParsedTokenAccount["account"]["data"]["parsed"]["info"]["extensions"]) {
  for (const e of exts ?? []) {
    if (e.extension === "transferFeeAmount") {
      const withheld = Number((e.state as { withheldAmount?: number | string } | undefined)?.withheldAmount ?? 0);
      if (withheld > 0) return "Has withheld transfer fees, so the account cannot be closed";
    }
    if (e.extension === "confidentialTransferAccount") return "Has a confidential balance, so the account cannot be closed";
  }
  return null;
}

/** Every token account the wallet owns, across the classic Token program and Token-2022. */
export async function getTokenAccounts(owner: string): Promise<TokenAccountInfo[]> {
  const programs = [
    { id: TOKEN_PROGRAM, name: "spl-token" as const },
    { id: TOKEN_2022_PROGRAM, name: "token-2022" as const },
  ];
  const results = await Promise.all(
    programs.map((p) =>
      rpcCall<{ value: ParsedTokenAccount[] }>("getTokenAccountsByOwner", [
        owner,
        { programId: p.id },
        { encoding: "jsonParsed", commitment: "confirmed" },
      ]).then((r) => ({ program: p.name, accounts: r.value })),
    ),
  );
  return results.flatMap(({ program, accounts }) =>
    accounts.map((a) => {
      const info = a.account.data.parsed.info;
      return {
        address: a.pubkey,
        mint: info.mint,
        program,
        amountRaw: info.tokenAmount.amount,
        decimals: info.tokenAmount.decimals,
        frozen: info.state === "frozen",
        lamports: a.account.lamports,
        closeBlocked: closeBlockedReason(info.extensions),
      };
    }),
  );
}
