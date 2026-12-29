import type { ComponentType, ReactNode } from "react";

interface Props {
  icon: ComponentType<{ className?: string }>;
  title: string;
  subtitle: string;
  actions?: ReactNode;
}

/**
 * Shared elevated page banner for the admin console. Gives every page the
 * same icon badge, title hierarchy, and action cluster for a consistent,
 * premium look across the dashboard and Marketplace Staff surface.
 */
export function PageHeader({ icon: Icon, title, subtitle, actions }: Props) {
  return (
    <div className="surface edge-glow relative animate-fade-up overflow-hidden p-5">
      <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-primary/10 blur-3xl" />
      <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/12 ring-1 ring-inset ring-primary/25">
            <Icon className="h-5 w-5 text-primary" />
          </span>
          <div>
            <h2 className="text-lg font-bold tracking-tight text-foreground">{title}</h2>
            <p className="mt-1 max-w-2xl text-xs text-muted-foreground">{subtitle}</p>
          </div>
        </div>

        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
