import React, { useEffect } from 'react';
import { Loader2, X } from 'lucide-react';
import { cn } from '../../lib/format';

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  className = '',
  children,
  icon: Icon,
  iconRight: IconRight,
  type = 'button',
  ...props
}) {
  const variants = {
    primary:
      'bg-gradient-to-r from-brand-600 to-blue-600 text-white shadow-glow hover:from-brand-700 hover:to-blue-700 focus-visible:ring-brand-500/40',
    secondary:
      'bg-white text-navy-900 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 shadow-sm focus-visible:ring-slate-300',
    subtle:
      'bg-brand-50 text-brand-700 hover:bg-brand-100 border border-brand-100 focus-visible:ring-brand-400/30',
    ghost: 'text-slate-600 hover:bg-slate-100 hover:text-navy-900 focus-visible:ring-slate-300',
    danger:
      'bg-rose-600 text-white hover:bg-rose-700 shadow-sm focus-visible:ring-rose-500/40',
    dangerOutline:
      'bg-white text-rose-600 border border-rose-200 hover:bg-rose-50 focus-visible:ring-rose-300',
    success:
      'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm focus-visible:ring-emerald-500/40',
  };

  const sizes = {
    xs: 'h-7 px-2.5 text-xs gap-1.5 rounded-lg',
    sm: 'h-8 px-3 text-xs font-medium gap-1.5 rounded-lg',
    md: 'h-9.5 py-2 px-4 text-sm font-medium gap-2 rounded-xl',
    lg: 'h-11 px-5 text-sm font-semibold gap-2 rounded-xl',
  };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center whitespace-nowrap transition-all duration-150 focus:outline-none focus-visible:ring-2 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-55',
        variants[variant] || variants.primary,
        sizes[size] || sizes.md,
        className,
      )}
      {...props}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin shrink-0" />
      ) : (
        Icon && <Icon className={cn('shrink-0', size === 'xs' || size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4')} />
      )}
      {children}
      {IconRight && !loading && (
        <IconRight className={cn('shrink-0', size === 'xs' || size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4')} />
      )}
    </button>
  );
}

export function Card({ className = '', children, ...props }) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-slate-200/80 bg-white shadow-card transition-shadow duration-200',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function Badge({ tone = 'slate', pulse = false, className = '', children }) {
  const tones = {
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    amber: 'bg-amber-50 text-amber-800 border-amber-200/80',
    rose: 'bg-rose-50 text-rose-700 border-rose-200/80',
    indigo: 'bg-brand-50 text-brand-700 border-brand-200/80',
    blue: 'bg-blue-50 text-blue-700 border-blue-200/80',
    slate: 'bg-slate-100 text-slate-700 border-slate-200/80',
  };
  const dotTones = {
    emerald: 'bg-emerald-500',
    amber: 'bg-amber-500',
    rose: 'bg-rose-500',
    indigo: 'bg-brand-500',
    blue: 'bg-blue-500',
    slate: 'bg-slate-400',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        tones[tone] || tones.slate,
        className,
      )}
    >
      {pulse && (
        <span className="relative flex h-2 w-2">
          <span
            className={cn(
              'absolute inline-flex h-full w-full animate-ping rounded-full opacity-75',
              dotTones[tone] || dotTones.indigo,
            )}
          />
          <span
            className={cn('relative inline-flex h-2 w-2 rounded-full', dotTones[tone] || dotTones.indigo)}
          />
        </span>
      )}
      {children}
    </span>
  );
}

export function StatCard({ label, value, hint, icon: Icon, tone = 'indigo', trend }) {
  const iconBg = {
    indigo: 'bg-brand-50 text-brand-600 ring-brand-100',
    emerald: 'bg-emerald-50 text-emerald-600 ring-emerald-100',
    rose: 'bg-rose-50 text-rose-600 ring-rose-100',
    amber: 'bg-amber-50 text-amber-600 ring-amber-100',
    blue: 'bg-blue-50 text-blue-600 ring-blue-100',
  };

  return (
    <Card className="group relative overflow-hidden p-5 hover:border-slate-300/80 hover:shadow-md">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-navy-900 tabular">{value}</p>
          {hint && <p className="mt-1.5 text-xs text-slate-500">{hint}</p>}
          {trend && <div className="mt-2">{trend}</div>}
        </div>
        {Icon && (
          <div
            className={cn(
              'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 transition-transform duration-200 group-hover:scale-105',
              iconBg[tone] || iconBg.indigo,
            )}
          >
            <Icon className="h-5 w-5" />
          </div>
        )}
      </div>
    </Card>
  );
}

export function ProgressBar({ value = 0, total = 100, tone = 'brand', size = 'md', animated = false }) {
  const pct = total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : 0;
  const fills = {
    brand: 'bg-gradient-to-r from-brand-600 to-blue-500',
    emerald: 'bg-gradient-to-r from-emerald-500 to-teal-500',
    amber: 'bg-amber-500',
    rose: 'bg-rose-500',
  };
  const heights = {
    sm: 'h-1.5',
    md: 'h-2.5',
    lg: 'h-3.5',
  };

  return (
    <div className={cn('w-full overflow-hidden rounded-full bg-slate-100', heights[size] || heights.md)}>
      <div
        className={cn(
          'h-full rounded-full transition-all duration-500 ease-out',
          fills[tone] || fills.brand,
          animated && 'animate-pulse',
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function Input({ label, error, hint, className = '', id, ...props }) {
  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-slate-700">
          {label}
        </label>
      )}
      <input
        id={id}
        className={cn(
          'w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-navy-900 placeholder:text-slate-400 transition focus:outline-none focus:ring-2',
          error
            ? 'border-rose-300 focus:border-rose-400 focus:ring-rose-200'
            : 'border-slate-200 focus:border-brand-500 focus:ring-brand-500/20',
          className,
        )}
        {...props}
      />
      {error && <p className="mt-1 text-xs font-medium text-rose-600">{error}</p>}
      {!error && hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Textarea({ label, error, hint, className = '', id, ...props }) {
  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-slate-700">
          {label}
        </label>
      )}
      <textarea
        id={id}
        className={cn(
          'w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-navy-900 placeholder:text-slate-400 transition focus:outline-none focus:ring-2',
          error
            ? 'border-rose-300 focus:border-rose-400 focus:ring-rose-200'
            : 'border-slate-200 focus:border-brand-500 focus:ring-brand-500/20',
          className,
        )}
        {...props}
      />
      {error && <p className="mt-1 text-xs font-medium text-rose-600">{error}</p>}
      {!error && hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Modal({ open, onClose, title, subtitle, size = 'lg', footer, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', handleKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;

  const sizes = {
    sm: 'max-w-md',
    md: 'max-w-xl',
    lg: 'max-w-3xl',
    xl: 'max-w-5xl',
    full: 'max-w-6xl',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <div
        className="absolute inset-0 bg-navy-950/45 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          'relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-elevated animate-pop-in',
          sizes[size] || sizes.lg,
        )}
      >
        {(title || subtitle) && (
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
            <div className="min-w-0">
              {title && <h2 className="text-lg font-semibold tracking-tight text-navy-900">{title}</h2>}
              {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
            </div>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              aria-label="Close modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/70 px-6 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action, className = '' }) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-6 py-12 text-center',
        className,
      )}
    >
      {Icon && (
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-sm ring-1 ring-slate-200/80">
          <Icon className="h-6 w-6" />
        </div>
      )}
      <h3 className="text-base font-semibold text-navy-900">{title}</h3>
      {description && <p className="mt-1.5 max-w-md text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className = '' }) {
  return <div className={cn('skeleton-shimmer rounded-lg', className)} />;
}

export function Tabs({ tabs, active, onChange, className = '' }) {
  return (
    <div
      className={cn(
        'inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/70 p-1',
        className,
      )}
    >
      {tabs.map((tab) => {
        const isActive = active === tab.id;
        return (
          <button
            key={tab.id}
            onClick={() => onChange(tab.id)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all',
              isActive
                ? 'bg-white text-navy-900 shadow-sm'
                : 'text-slate-600 hover:text-navy-900',
            )}
          >
            {tab.icon && <tab.icon className="h-3.5 w-3.5" />}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular',
                  isActive ? 'bg-brand-50 text-brand-700' : 'bg-slate-200/80 text-slate-600',
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Alert({ tone = 'info', title, children, action, className = '' }) {
  const styles = {
    info: 'border-brand-200/80 bg-brand-50/70 text-brand-900',
    amber: 'border-amber-200/90 bg-amber-50/80 text-amber-950',
    rose: 'border-rose-200/90 bg-rose-50/80 text-rose-950',
    emerald: 'border-emerald-200/90 bg-emerald-50/80 text-emerald-950',
  };

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between',
        styles[tone] || styles.info,
        className,
      )}
    >
      <div className="min-w-0">
        {title && <p className="text-sm font-semibold">{title}</p>}
        <div className="mt-0.5 text-xs leading-relaxed opacity-90">{children}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
