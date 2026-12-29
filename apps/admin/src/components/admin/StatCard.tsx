import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type StatAccent = "primary" | "emerald" | "sky" | "violet" | "amber" | "rose";

const ACCENTS: Record<
  StatAccent,
  { badge: string; icon: string; glow: string; edge: string }
> = {
  primary: {
    badge: "bg-primary/12 ring-primary/25",
    icon: "text-primary",
    glow: "bg-primary/25",
    edge: "via-primary/50",
  },
  emerald: {
    badge: "bg-emerald-500/12 ring-emerald-500/25",
    icon: "text-emerald-400",
    glow: "bg-emerald-500/25",
    edge: "via-emerald-400/50",
  },
  sky: {
    badge: "bg-sky-500/12 ring-sky-500/25",
    icon: "text-sky-400",
    glow: "bg-sky-500/25",
    edge: "via-sky-400/50",
  },
  violet: {
    badge: "bg-violet-500/12 ring-violet-500/25",
    icon: "text-violet-400",
    glow: "bg-violet-500/25",
    edge: "via-violet-400/50",
  },
  amber: {
    badge: "bg-amber-500/12 ring-amber-500/25",
    icon: "text-amber-400",
    glow: "bg-amber-500/25",
    edge: "via-amber-400/50",
  },
  rose: {
    badge: "bg-rose-500/12 ring-rose-500/25",
    icon: "text-rose-400",
    glow: "bg-rose-500/25",
    edge: "via-rose-400/50",
  },
};

interface Props {
  label: string;
  value: number | string;
  footer: string;
  icon: LucideIcon;
  loading?: boolean;
  accent?: StatAccent;
}

export function StatCard({ label, value, footer, icon: Icon, loading, accent = "primary" }: Props) {
  const a = ACCENTS[accent];

  return (
    <div className="group surface surface-hover relative animate-fade-up overflow-hidden p-4 hover:-translate-y-0.5">
      {/* Soft corner glow */}
      <div
        className={cn(
          "pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full blur-3xl opacity-40 transition-opacity duration-300 group-hover:opacity-75",
          a.glow,
        )}
      />
      {/* Luminous top edge */}
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent",
          a.edge,
        )}
      />

      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {label}
          </p>
          {loading ? (
            <div className="mt-3 space-y-2">
              <div className="h-7 w-24 animate-pulse rounded-md bg-muted" />
              <div className="h-3 w-32 animate-pulse rounded-md bg-muted/60" />
            </div>
          ) : (
            <p className="mt-2 text-2xl font-bold tracking-tight text-foreground tabular-nums sm:text-[26px]">
              {value}
            </p>
          )}
        </div>

        <span
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset transition-transform duration-300 group-hover:scale-105",
            a.badge,
          )}
        >
          <Icon className={cn("h-5 w-5", a.icon)} />
        </span>
      </div>

      {!loading && (
        <p className="relative mt-2.5 text-[11px] leading-relaxed text-muted-foreground">{footer}</p>
      )}
    </div>
  );
}
