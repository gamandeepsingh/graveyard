"use client";

import { useCallback, useEffect, useState } from "react";
import { Buffer } from "buffer";
import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { ArrowRightLeft, CheckCircle2, CircleDashed, ExternalLink, Flame, Loader2, PackageOpen, XCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { packCleanupTransactions, pickPriorityFee, type CleanupTarget } from "@/lib/client/cleanup";
import { explorerTx, proxyConnection, sendAndConfirm, simulate } from "@/lib/client/solana";
import { closableAccounts, type ActionRecord } from "@/lib/client/state";
import { money, sol, type Currency } from "@/lib/format";
import type { Holding } from "@/lib/types";

type StepState = "pending" | "ready" | "failed" | "sending" | "done";

interface Step {
  id: string;
  kind: "cleanup" | "sell";
  title: string;
  detail: string;
  holdings: Holding[];
  tx: VersionedTransaction | null;
  requestId?: string;
  quoteOutUsd?: number;
  rentLamports: number;
  burns: number;
  state: StepState;
  error: string | null;
  signature: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  holdings: Holding[];
  currency: Currency;
  onRecords: (records: ActionRecord[]) => void;
  onFinished: () => void;
}

/** Mount only while open (keyed by the parent): the selection is snapshotted so finished actions don't re-trigger a build. */
export function CleanupDialog({ open, onOpenChange, holdings: selection, currency, onRecords, onFinished }: Props) {
  const { publicKey, signAllTransactions } = useWallet();
  const [holdings] = useState(selection);
  const [steps, setSteps] = useState<Step[]>([]);
  const [phase, setPhase] = useState<"preparing" | "review" | "running" | "finished">("preparing");
  const [blockInfo, setBlockInfo] = useState<{ lastValidBlockHeight: number } | null>(null);
  const [ack, setAck] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);

  const patch = (id: string, p: Partial<Step>) => setSteps((s) => s.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const build = useCallback(async () => {
    if (!publicKey) return;
    try {
      const connection = proxyConnection();
      const owner = publicKey;
      const [{ blockhash, lastValidBlockHeight }, fees] = await Promise.all([
        connection.getLatestBlockhash("confirmed"),
        connection.getRecentPrioritizationFees().catch(() => []),
      ]);
      setBlockInfo({ lastValidBlockHeight });
      const microLamports = pickPriorityFee(fees);

      // Burn+close for dead tokens, close-only for empty accounts.
      const targets: Array<CleanupTarget & { holding: Holding }> = holdings
        .filter((h) => h.status === "dead" || h.status === "empty")
        .flatMap((h) =>
          closableAccounts(h).map((a) => ({
            account: a.address,
            mint: a.mint,
            symbol: h.symbol,
            amountRaw: h.status === "dead" ? a.amountRaw : "0",
            decimals: a.decimals,
            program: a.program,
            lamports: a.lamports,
            holding: h,
          })),
        );

      const batches = targets.length ? packCleanupTransactions(owner, targets, blockhash, microLamports) : [];
      const next: Step[] = batches.map((b, i) => {
        const hs = [...new Map(b.targets.map((t) => [t.mint, targets.find((x) => x.account === t.account)!.holding])).values()];
        const parts = [b.burns && `burn ${b.burns}`, `close ${b.closes}`].filter(Boolean).join(" and ");
        return {
          id: `cleanup-${i}`,
          kind: "cleanup",
          title: `${parts[0].toUpperCase()}${parts.slice(1)} token account${b.closes === 1 ? "" : "s"}`,
          detail: `${hs.map((h) => h.symbol).slice(0, 6).join(", ")}${hs.length > 6 ? ` +${hs.length - 6}` : ""} · returns ${sol(b.rentLamports)}`,
          holdings: hs,
          tx: b.tx,
          rentLamports: b.rentLamports,
          burns: b.burns,
          state: "pending",
          error: null,
          signature: null,
        };
      });

      const sells = holdings.filter((h) => h.status === "dying");
      for (const h of sells) {
        next.push({
          id: `sell-${h.mint}`,
          kind: "sell",
          title: `Sell ${h.symbol} for USDC`,
          detail: `Estimated ${money(h.exitValueUsd, currency)} · fetching Jupiter quote`,
          holdings: [h],
          tx: null,
          rentLamports: 0,
          burns: 0,
          state: "pending",
          error: null,
          signature: null,
        });
      }
      setSteps(next);

      // Simulate every cleanup transaction before asking for a signature.
      for (const s of next.filter((x) => x.kind === "cleanup")) {
        const sim = await simulate(connection, s.tx!);
        patch(s.id, sim.ok ? { state: "ready" } : { state: "failed", error: sim.error });
      }

      // Jupiter orders come back as unsigned transactions tied to a requestId.
      for (const h of sells) {
        const id = `sell-${h.mint}`;
        try {
          const qs = new URLSearchParams({ mint: h.mint, amount: h.balanceRaw, taker: owner.toBase58() });
          const res = await fetch(`/api/quote?${qs}`);
          const q = await res.json();
          if (!res.ok) throw new Error(q.error ?? `Quote failed (${res.status})`);
          if (!q.tradable) throw new Error("Jupiter found no route. Consider burning this token instead.");
          if (!q.transaction) throw new Error(q.errorMessage ?? "Jupiter could not build a transaction");
          const tx = VersionedTransaction.deserialize(Buffer.from(q.transaction, "base64"));
          patch(id, {
            tx,
            requestId: q.requestId,
            quoteOutUsd: q.outUsd,
            state: "ready",
            detail: `Jupiter quote ${money(q.outUsd, currency)}${q.priceImpactPct != null ? ` · ${q.priceImpactPct.toFixed(1)}% impact` : ""} · CoinGecko est. ${money(h.exitValueUsd, currency)}`,
          });
        } catch (e) {
          patch(id, { state: "failed", error: e instanceof Error ? e.message : String(e) });
        }
      }
      setPhase("review");
    } catch (e) {
      setFatal(e instanceof Error ? e.message : String(e));
      setPhase("review");
    }
  }, [publicKey, holdings, currency]);

  // Deferred and cancellable, so StrictMode's double-mount in development builds and simulates only once.
  useEffect(() => {
    const t = setTimeout(() => void build(), 0);
    return () => clearTimeout(t);
  }, [build]);

  function rebuild() {
    setPhase("preparing");
    setFatal(null);
    setAck(false);
    setSteps([]);
    void build();
  }

  const ready = steps.filter((s) => s.state === "ready");
  const burns = ready.reduce((n, s) => n + s.burns, 0);
  const rent = ready.reduce((n, s) => n + s.rentLamports, 0);
  const needsAck = burns > 0;

  async function run() {
    if (!signAllTransactions || !publicKey || !ready.length) return;
    setPhase("running");
    let signed: VersionedTransaction[];
    try {
      signed = await signAllTransactions(ready.map((s) => s.tx!));
    } catch (e) {
      setFatal(e instanceof Error && /reject/i.test(e.message) ? "You declined the signature request." : String(e));
      setPhase("review");
      return;
    }

    const connection = proxyConnection();
    const records: ActionRecord[] = [];
    const now = () => new Date().toISOString();

    for (let i = 0; i < ready.length; i++) {
      const step = ready[i];
      const tx = signed[i];
      patch(step.id, { state: "sending" });
      try {
        if (step.kind === "cleanup") {
          const r = await sendAndConfirm(connection, tx, blockInfo?.lastValidBlockHeight ?? Number.MAX_SAFE_INTEGER);
          patch(step.id, { state: r.ok ? "done" : "failed", signature: r.signature, error: r.error });
          for (const h of step.holdings) {
            records.push({
              mint: h.mint,
              symbol: h.symbol,
              action: h.status === "dead" ? "burn" : "close",
              ok: r.ok,
              signature: r.signature,
              proceedsUsd: 0,
              rentLamports: h.rentLamports,
              error: r.error,
              at: now(),
            });
          }
        } else {
          const res = await fetch("/api/execute", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ signedTransaction: Buffer.from(tx.serialize()).toString("base64"), requestId: step.requestId }),
          });
          const r = await res.json();
          const ok = res.ok && r.status === "Success";
          const proceeds = r.totalOutputAmount ? Number(r.totalOutputAmount) / 1e6 : null;
          const error = ok ? null : (r.error ?? `Jupiter execute failed (code ${r.code ?? res.status})`);
          patch(step.id, { state: ok ? "done" : "failed", signature: r.signature ?? null, error });
          const h = step.holdings[0];
          records.push({
            mint: h.mint,
            symbol: h.symbol,
            action: "sell",
            ok,
            signature: r.signature ?? null,
            proceedsUsd: ok ? proceeds : null,
            rentLamports: 0,
            error,
            at: now(),
          });
        }
      } catch (e) {
        patch(step.id, { state: "failed", error: e instanceof Error ? e.message : String(e) });
      }
    }
    onRecords(records);
    setPhase("finished");
  }

  const doneSteps = steps.filter((s) => s.state === "done");
  const doneRent = doneSteps.reduce((n, s) => n + s.rentLamports, 0);

  return (
    <Dialog open={open} onOpenChange={(o) => phase !== "running" && onOpenChange(o)}>
      <DialogContent className="sm:max-w-xl" showCloseButton={phase !== "running"}>
        <DialogHeader>
          <DialogTitle>{phase === "finished" ? "Cleanup complete" : "Review cleanup"}</DialogTitle>
          <DialogDescription>
            {phase === "finished"
              ? `${doneSteps.length} of ${steps.length} transactions landed. ${doneRent ? `${sol(doneRent)} returned to your wallet.` : ""}`
              : "Every transaction is simulated against mainnet before you sign. You approve them all in one wallet prompt."}
          </DialogDescription>
        </DialogHeader>

        {fatal && (
          <Alert variant="destructive">
            <XCircle />
            <AlertDescription>{fatal}</AlertDescription>
          </Alert>
        )}

        <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-lg border">
          {phase === "preparing" && !steps.length && (
            <li className="flex items-center gap-3 p-3 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Building transactions…
            </li>
          )}
          {steps.map((s) => (
            <li key={s.id} className="flex items-start gap-3 p-3">
              <StepIcon kind={s.kind} burns={s.burns} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{s.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{s.detail}</p>
                {s.error && <p className="mt-1 text-xs wrap-break-word text-destructive">{s.error}</p>}
                {s.signature && (
                  <a
                    href={explorerTx(s.signature)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                  >
                    View on Solscan <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
              <StepState state={s.state} />
            </li>
          ))}
        </ul>

        {phase === "review" && needsAck && (
          <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
            <Checkbox id="ack" checked={ack} onCheckedChange={(v) => setAck(v === true)} className="mt-0.5" />
            <Label htmlFor="ack" className="text-sm leading-snug font-normal">
              I understand that {burns} token balance{burns === 1 ? "" : "s"} will be burned permanently. This cannot be
              undone.
            </Label>
          </div>
        )}

        <DialogFooter>
          {phase === "finished" ? (
            <Button
              onClick={() => {
                onOpenChange(false);
                onFinished();
              }}
            >
              Rescan wallet
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={phase === "running"}>
                Cancel
              </Button>
              {phase === "review" && steps.some((s) => s.state === "failed") && (
                <Button variant="outline" onClick={rebuild}>
                  Rebuild
                </Button>
              )}
              <Button onClick={run} disabled={phase !== "review" || !ready.length || (needsAck && !ack)}>
                {phase === "running" ? (
                  <>
                    <Loader2 className="animate-spin" /> Processing…
                  </>
                ) : phase === "preparing" ? (
                  <>
                    <Loader2 className="animate-spin" /> Simulating…
                  </>
                ) : (
                  `Sign ${ready.length} transaction${ready.length === 1 ? "" : "s"}${rent ? ` · +${sol(rent)}` : ""}`
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StepIcon({ kind, burns }: { kind: Step["kind"]; burns: number }) {
  const Icon = kind === "sell" ? ArrowRightLeft : burns ? Flame : PackageOpen;
  return (
    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
      <Icon className="size-4 text-muted-foreground" />
    </span>
  );
}

function StepState({ state }: { state: StepState }) {
  switch (state) {
    case "pending":
      return <Loader2 className="mt-1 size-4 shrink-0 animate-spin text-muted-foreground" />;
    case "ready":
      return <CircleDashed className="mt-1 size-4 shrink-0 text-success" aria-label="Simulation passed" />;
    case "sending":
      return <Loader2 className="mt-1 size-4 shrink-0 animate-spin text-primary" />;
    case "done":
      return <CheckCircle2 className="mt-1 size-4 shrink-0 text-success" />;
    case "failed":
      return <XCircle className="mt-1 size-4 shrink-0 text-destructive" />;
  }
}

