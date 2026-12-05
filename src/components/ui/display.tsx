import { cva, type VariantProps } from 'class-variance-authority';
import { AlertTriangle, Inbox, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export const badgeVariants = cva('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', {
  variants: {
    tone: {
      neutral: 'bg-surface-muted text-muted',
      brand: 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-400',
      cyan: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-400/15 dark:text-cyan-400',
      ember: 'bg-ember-50 text-ember-700 dark:bg-ember-500/15 dark:text-ember-300',
      success: 'bg-success-soft text-success',
      warning: 'bg-warning-soft text-warning',
      danger: 'bg-danger-soft text-danger',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export function Badge({ className, tone, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  // min-w-0: cards are often grid/flex items; without it wide content (charts, long text) widens the page on mobile.
  return <div className={cn('min-w-0 rounded-lg border bg-surface shadow-card', className)} {...props} />;
}
export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-start justify-between gap-4 border-b px-5 py-4', className)} {...props} />;
}
export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn('text-[15px] font-semibold tracking-tight', className)} {...props} />;
}
export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('mt-0.5 text-[13px] text-muted', className)} {...props} />;
}
export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-5 py-4', className)} {...props} />;
}

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('animate-pulse rounded-md bg-surface-muted', className)} aria-hidden="true" {...props} />;
}

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }: {
  icon?: LucideIcon; title: string; description?: string; action?: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      <span className={cn('mb-4 size-12 rounded-2xl', iconTile.brand)}>
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ title, description, action }: {
  title: string; description?: string; action?: React.ReactNode;
}) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="mb-4 flex size-11 items-center justify-center rounded-full bg-danger-soft text-danger">
        <AlertTriangle className="size-5" aria-hidden="true" />
      </span>
      <h3 className="text-[15px] font-semibold">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/**
 * Soft gradient icon tiles in the logo colours: `brand` (logo blue to cyan) for information, `ember` (logo orange) for
 * things that need attention. Colour always sits next to a text label, never alone.
 */
export const iconTile = {
  brand: 'flex items-center justify-center bg-gradient-to-br from-brand-50 to-cyan-100 text-brand-600 ring-1 ring-inset ring-brand-100 dark:from-brand-500/20 dark:to-cyan-400/10 dark:text-cyan-300 dark:ring-white/10',
  ember: 'flex items-center justify-center bg-gradient-to-br from-ember-50 to-ember-100 text-ember-600 ring-1 ring-inset ring-ember-100 dark:from-ember-500/20 dark:to-ember-400/10 dark:text-ember-300 dark:ring-white/10',
} as const;

/** KPI tile for dashboards (CRM-FR-014). */
export function StatCard({ label, value, hint, icon: Icon, trend, tone = 'brand' }: {
  label: string; value: string; hint?: string; icon?: LucideIcon; trend?: { label: string; positive: boolean }; tone?: keyof typeof iconTile;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-muted">{label}</p>
        {Icon && <span className={cn('size-9 rounded-xl', iconTile[tone])}><Icon className="size-[18px]" aria-hidden="true" /></span>}
      </div>
      <p className="tabular mt-2 text-2xl font-semibold tracking-tight">{value}</p>
      <div className="mt-1 flex items-center gap-2 text-xs">
        {trend && <span className={trend.positive ? 'font-medium text-success' : 'font-medium text-danger'}>{trend.label}</span>}
        {hint && <span className="text-muted">{hint}</span>}
      </div>
    </Card>
  );
}

/**
 * Thin progress bar in the logo gradient (blue to cyan); complete = success green. Always paired with a visible
 * text value by the caller; `label` names it for assistive technology.
 */
export function Progress({ value, label, className }: { value: number; label: string; className?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className={cn('h-1.5 w-full overflow-hidden rounded-full bg-surface-muted ring-1 ring-inset ring-border/60', className)}>
      <div className={cn('h-full rounded-full transition-[width]', pct >= 100 ? 'bg-success' : 'bg-gradient-to-r from-brand-600 to-cyan-400')} style={{ width: `${pct}%` }} />
    </div>
  );
}
