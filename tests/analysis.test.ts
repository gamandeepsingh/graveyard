import { describe, expect, it } from "vitest";
import { buildPnl, classify, estimateExit, harvestableLoss, type ClassifyInput } from "../lib/analysis";
import type { TokenAccountInfo } from "../lib/types";

const account = (over: Partial<TokenAccountInfo> = {}): TokenAccountInfo => ({
  address: "Acc1111111111111111111111111111111111111111",
  mint: "Mint111111111111111111111111111111111111111",
  program: "spl-token",
  amountRaw: "1000000",
  decimals: 6,
  frozen: false,
  lamports: 2_039_280,
  closeBlocked: null,
  ...over,
});

const input = (over: Partial<ClassifyInput> = {}): ClassifyInput => ({
  isProtected: false,
  balanceRaw: "1000000",
  decimals: 6,
  accounts: [account()],
  priceUsd: 1,
  liquidityUsd: 5_000_000,
  exitValueUsd: 100,
  exitImpactPct: 0.5,
  security: null,
  ...over,
});

describe("estimateExit", () => {
  it("applies constant-product impact against half the reserve", () => {
    // WOJAK, live 2 Dec 2026: $19,575 into $224,991 of liquidity. Jupiter quoted $17,100.
    const r = estimateExit(19_575, 224_991, 30);
    expect(r.exitValueUsd).toBeGreaterThan(16_000);
    expect(r.exitValueUsd).toBeLessThan(17_500);
  });
  it("returns zero when there is no liquidity", () => {
    expect(estimateExit(500, 0)).toEqual({ exitValueUsd: 0, exitImpactPct: 100 });
  });
  it("is near-lossless for small trades in deep pools", () => {
    expect(estimateExit(100, 100_000_000, 0).exitImpactPct!).toBeLessThan(0.01);
  });
});

describe("classify", () => {
  it("never touches protected assets", () => {
    expect(classify(input({ isProtected: true, liquidityUsd: 0 })).status).toBe("protected");
  });
  it("marks empty accounts for closing", () => {
    expect(classify(input({ balanceRaw: "0" }))).toMatchObject({ status: "empty", action: "close" });
  });
  it("skips frozen accounts", () => {
    expect(classify(input({ accounts: [account({ frozen: true })] })).status).toBe("skipped");
  });
  it("skips empty accounts that cannot be closed", () => {
    const blocked = account({ amountRaw: "0", closeBlocked: "Has withheld transfer fees" });
    expect(classify(input({ balanceRaw: "0", accounts: [blocked] })).status).toBe("skipped");
  });
  it("skips NFTs", () => {
    expect(classify(input({ decimals: 0, balanceRaw: "1" })).status).toBe("skipped");
  });
  it("marks tokens with no price and no liquidity as dead", () => {
    expect(classify(input({ priceUsd: null, liquidityUsd: null }))).toMatchObject({ status: "dead", action: "burn" });
  });
  it("marks tokens below the liquidity floor as dead", () => {
    expect(classify(input({ liquidityUsd: 250 })).status).toBe("dead");
  });
  it("marks dust as dead", () => {
    expect(classify(input({ exitValueUsd: 0.4 })).status).toBe("dead");
  });
  it("flags high price impact and thin liquidity as dying", () => {
    const c = classify(input({ liquidityUsd: 12_000, exitImpactPct: 22 }));
    expect(c.status).toBe("dying");
    expect(c.reasons).toHaveLength(2);
  });
  it("flags security risks as dying", () => {
    const c = classify(
      input({
        security: {
          mintAuthority: true,
          freezeAuthority: false,
          honeypot: "unknown",
          top10Pct: 72,
          gtScore: 55,
          devHoldingPct: 3,
          holderCount: 1000,
        },
      }),
    );
    expect(c.status).toBe("dying");
    expect(c.reasons.join(" ")).toMatch(/Mint authority/);
    expect(c.reasons.join(" ")).toMatch(/Top 10 holders own 72.0%/);
  });
  it("keeps healthy tokens", () => {
    expect(classify(input())).toMatchObject({ status: "alive", action: "keep" });
  });
});

describe("pnl", () => {
  const stat = {
    average_buy_price_usd: "0.0007872515560032693",
    total_buy_usd: "47147.05",
    total_sell_usd: "3535.42",
    realized_pnl_usd: "391.48",
    unrealized_pnl_usd: "-41407.07",
    total_buy_token_amount: "59888170.73",
    total_sell_token_amount: "3993570.93",
  };

  it("costs only the tokens that were bought and still held", () => {
    const p = buildPnl(stat, 55_894_517.83)!;
    expect(p.remainingCostUsd).toBeCloseTo(0.0007872515560032693 * 55_894_517.8, 0);
  });
  it("does not assign cost to airdropped tokens beyond what was bought", () => {
    const p = buildPnl(stat, 500_000_000)!;
    expect(p.remainingCostUsd).toBeCloseTo(0.0007872515560032693 * (59888170.73 - 3993570.93), 0);
  });
  it("returns null with no trade history", () => {
    expect(buildPnl(undefined, 10)).toBeNull();
  });
  it("counts a burn as a full loss and a sale as cost minus proceeds", () => {
    const p = buildPnl(stat, 55_894_517.83)!;
    expect(harvestableLoss("dead", p, 0)).toBeCloseTo(p.remainingCostUsd!, 6);
    expect(harvestableLoss("dying", p, 2_000)).toBeCloseTo(p.remainingCostUsd! - 2_000, 6);
    expect(harvestableLoss("alive", p, 2_000)).toBe(0);
  });
});
