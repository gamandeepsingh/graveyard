import {
  ComputeBudgetProgram,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  createBurnCheckedInstruction,
  createCloseAccountInstruction,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";

/** One token account to clean up: burn whatever is left (if anything), then close it. */
export interface CleanupTarget {
  account: string;
  mint: string;
  symbol: string;
  amountRaw: string;
  decimals: number;
  program: "spl-token" | "token-2022";
  lamports: number;
}

export interface CleanupBatch {
  tx: VersionedTransaction;
  targets: CleanupTarget[];
  burns: number;
  closes: number;
  rentLamports: number;
}

/** Solana's packet limit for a serialized transaction. */
export const MAX_TX_BYTES = 1232;
const CU_PER_BURN = 9_000;
const CU_PER_CLOSE = 6_000;
const CU_BASE = 2_000;

export function instructionsFor(owner: PublicKey, t: CleanupTarget): TransactionInstruction[] {
  const programId = t.program === "token-2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const account = new PublicKey(t.account);
  const ixs: TransactionInstruction[] = [];
  const amount = BigInt(t.amountRaw);
  if (amount > BigInt(0)) {
    ixs.push(createBurnCheckedInstruction(account, new PublicKey(t.mint), owner, amount, t.decimals, [], programId));
  }
  // Rent goes back to the owner.
  ixs.push(createCloseAccountInstruction(account, owner, owner, [], programId));
  return ixs;
}

function computeUnits(targets: CleanupTarget[]) {
  return targets.reduce(
    (cu, t) => cu + CU_PER_CLOSE + (BigInt(t.amountRaw) > BigInt(0) ? CU_PER_BURN : 0),
    CU_BASE,
  );
}

function compile(owner: PublicKey, targets: CleanupTarget[], blockhash: string, microLamports: number) {
  const ixs: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: computeUnits(targets) }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    ...targets.flatMap((t) => instructionsFor(owner, t)),
  ];
  const message = new TransactionMessage({ payerKey: owner, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message();
  return new VersionedTransaction(message);
}

function size(tx: VersionedTransaction) {
  try {
    return tx.serialize().length;
  } catch {
    return Infinity; // web3.js throws when the message itself overflows
  }
}

/**
 * Packs burn+close instructions into as few transactions as fit under the 1232-byte limit.
 * Greedy: keep adding accounts to the current transaction until the next one would overflow.
 */
export function packCleanupTransactions(
  owner: PublicKey,
  targets: CleanupTarget[],
  blockhash: string,
  microLamports: number,
): CleanupBatch[] {
  const batches: CleanupBatch[] = [];
  let current: CleanupTarget[] = [];

  const flush = () => {
    if (!current.length) return;
    const tx = compile(owner, current, blockhash, microLamports);
    batches.push({
      tx,
      targets: current,
      burns: current.filter((t) => BigInt(t.amountRaw) > BigInt(0)).length,
      closes: current.length,
      rentLamports: current.reduce((s, t) => s + t.lamports, 0),
    });
    current = [];
  };

  for (const t of targets) {
    const trial = [...current, t];
    if (size(compile(owner, trial, blockhash, microLamports)) <= MAX_TX_BYTES) {
      current = trial;
      continue;
    }
    if (!current.length) throw new Error(`Token account ${t.account} does not fit in a single transaction`);
    flush();
    current = [t];
  }
  flush();
  return batches;
}

/** Median recent priority fee, clamped so cleanup stays cheap but still lands. */
export function pickPriorityFee(samples: Array<{ prioritizationFee: number }>) {
  const fees = samples.map((s) => s.prioritizationFee).filter((f) => f > 0).sort((a, b) => a - b);
  const median = fees.length ? fees[Math.floor(fees.length / 2)] : 0;
  return Math.min(500_000, Math.max(20_000, median));
}
