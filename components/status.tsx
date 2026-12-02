import { CircleCheck, CircleOff, CircleSlash, PackageOpen, ShieldCheck, TriangleAlert, type LucideIcon } from "lucide-react";
import type { Status } from "@/lib/types";
import { cn } from "@/lib/utils";

export const STATUS_META: Record<Status, { label: string; icon: LucideIcon; text: string; bg: string; blurb: string }> = {
  dead: {
    label: "Dead",
    icon: CircleOff,
    text: "text-muted-foreground",
    bg: "bg-muted",
    blurb: "No real market left. Burn them and close their accounts to get the rent back.",
  },
  dying: {
    label: "At risk",
    icon: TriangleAlert,
    text: "text-warning",
    bg: "bg-warning/10",
    blurb: "Still tradable, but thin, concentrated or flagged. Review and sell what you no longer want.",
  },
  empty: {
    label: "Empty",
    icon: PackageOpen,
    text: "text-chart-3",
    bg: "bg-chart-1/15",
    blurb: "Zero-balance token accounts still holding rent. Closing them returns the SOL.",
  },
  alive: {
    label: "Healthy",
    icon: CircleCheck,
    text: "text-success",
    bg: "bg-success/10",
    blurb: "Liquid tokens with no risk flags. Nothing to do.",
  },
  protected: {
    label: "Protected",
    icon: ShieldCheck,
    text: "text-success",
    bg: "bg-success/10",
    blurb: "SOL, stablecoins and liquid-staked SOL. Graveyard never touches these.",
  },
  skipped: {
    label: "Skipped",
    icon: CircleSlash,
    text: "text-muted-foreground",
    bg: "bg-muted",
    blurb: "NFTs, frozen accounts and accounts that cannot be closed.",
  },
};

export function StatusBadge({ status, className }: { status: Status; className?: string }) {
  const m = STATUS_META[status];
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap",
        m.bg,
        m.text,
        className,
      )}
    >
      <m.icon className="size-3" />
      {m.label}
    </span>
  );
}
