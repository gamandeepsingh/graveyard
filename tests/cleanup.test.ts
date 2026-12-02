import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { MAX_TX_BYTES, packCleanupTransactions, pickPriorityFee, type CleanupTarget } from "../lib/client/cleanup";

const owner = Keypair.generate().publicKey;
const blockhash = Keypair.generate().publicKey.toBase58(); // any 32-byte base58 value works offline

const target = (burn: boolean, program: CleanupTarget["program"] = "spl-token"): CleanupTarget => ({
  account: Keypair.generate().publicKey.toBase58(),
  mint: Keypair.generate().publicKey.toBase58(),
  symbol: "TEST",
  amountRaw: burn ? "123456789" : "0",
  decimals: 6,
  program,
  lamports: 2_039_280,
});

describe("packCleanupTransactions", () => {
  it("keeps every transaction under the packet limit", () => {
    const targets = Array.from({ length: 40 }, (_, i) => target(i % 3 !== 0, i % 2 ? "token-2022" : "spl-token"));
    const batches = packCleanupTransactions(owner, targets, blockhash, 50_000);
    for (const b of batches) expect(b.tx.serialize().length).toBeLessThanOrEqual(MAX_TX_BYTES);
    expect(batches.reduce((n, b) => n + b.targets.length, 0)).toBe(40);
  });

  it("fits more close-only accounts per transaction than burn+close", () => {
    const closes = packCleanupTransactions(owner, Array.from({ length: 30 }, () => target(false)), blockhash, 50_000);
    const burns = packCleanupTransactions(owner, Array.from({ length: 30 }, () => target(true)), blockhash, 50_000);
    expect(closes[0].targets.length).toBeGreaterThan(burns[0].targets.length);
    expect(burns[0].targets.length).toBeGreaterThanOrEqual(5);
  });

  it("totals the rent returned per batch", () => {
    const [b] = packCleanupTransactions(owner, [target(true), target(false)], blockhash, 50_000);
    expect(b.rentLamports).toBe(2 * 2_039_280);
    expect(b.burns).toBe(1);
    expect(b.closes).toBe(2);
  });
});

describe("pickPriorityFee", () => {
  it("uses the median of non-zero samples within bounds", () => {
    expect(pickPriorityFee([{ prioritizationFee: 0 }, { prioritizationFee: 30_000 }, { prioritizationFee: 90_000 }, { prioritizationFee: 60_000 }])).toBe(60_000);
    expect(pickPriorityFee([])).toBe(20_000);
    expect(pickPriorityFee([{ prioritizationFee: 9_000_000 }])).toBe(500_000);
  });
});
