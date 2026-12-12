import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { LoaderIcon } from './Icons'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle'
type Size = 'sm' | 'md' | 'lg'

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-paper-100 text-ink-950 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_1px_2px_rgba(0,0,0,0.45)] hover:bg-paper-50 active:bg-paper-200 focus-visible:outline-accent-400',
  secondary:
    'bg-ink-800/60 text-ink-100 border border-ink-600/90 hover:border-ink-500 hover:bg-ink-750/80 active:bg-ink-750 focus-visible:outline-accent-400',
  ghost:
    'text-ink-300 hover:bg-ink-800/70 hover:text-ink-100 active:bg-ink-750 focus-visible:outline-accent-400',
  danger:
    'bg-red-500/10 text-red-300 border border-red-500/30 hover:bg-red-500/15 hover:text-red-200 focus-visible:outline-red-400',
  subtle:
    'bg-ink-850/80 text-ink-200 border border-ink-700 hover:border-ink-600 hover:bg-ink-800 focus-visible:outline-accent-400'
}

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-2.5 text-[11.5px] gap-1.5 rounded-md',
  md: 'h-10 px-4 text-[12.5px] gap-2 rounded-lg',
  lg: 'h-11 px-[1.125rem] text-[13px] gap-2 rounded-lg'
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  icon?: ReactNode
  /** 0-100. When set (or indeterminate), renders a progress fill behind the label. */
  progress?: number
  progressIndeterminate?: boolean
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  progress,
  progressIndeterminate = false,
  ...rest
}: ButtonProps) {
  const showProgress = progress !== undefined || progressIndeterminate
  const clamped = Math.max(0, Math.min(100, progress ?? 0))
  const fill =
    variant === 'primary'
      ? 'bg-ink-950/12'
      : variant === 'danger'
        ? 'bg-red-400/15'
        : 'bg-accent-500/18'
  const disabledStyle = showProgress
    ? 'disabled:cursor-default disabled:opacity-100 disabled:shadow-none'
    : 'disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none'

  return (
    <button
      className={`relative overflow-hidden inline-flex select-none items-center justify-center font-medium tracking-[-0.005em] transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${disabledStyle} ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      disabled={disabled || loading}
      {...rest}
    >
      {showProgress && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-0">
          {progressIndeterminate ? (
            <span className={`progress-sweep absolute inset-y-0 left-0 w-full ${fill}`} />
          ) : (
            <span
              className={`absolute inset-y-0 left-0 transition-[width] duration-300 ease-out ${fill}`}
              style={{ width: `${clamped}%` }}
            />
          )}
        </span>
      )}
      <span className="relative inline-flex items-center gap-[inherit]">
        {loading ? <LoaderIcon className="h-3.5 w-3.5 animate-spin" /> : icon}
        {children}
      </span>
    </button>
  )
}

export function IconButton({
  label,
  children,
  className = '',
  active = false,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-400 ${
        active ? 'bg-ink-750 text-ink-100' : 'text-ink-300 hover:bg-ink-800 hover:text-ink-100'
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Badge({
  children,
  tone = 'neutral',
  className = ''
}: {
  children: ReactNode
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent'
  className?: string
}) {
  const tones = {
    neutral: 'bg-ink-800/70 text-ink-300 border-ink-700',
    success: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
    warning: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
    danger: 'bg-red-500/10 text-red-300 border-red-500/25',
    accent: 'bg-paper-100/[0.06] text-paper-100 border-paper-200/20'
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2 py-0.5 text-[10.5px] font-medium leading-4 tracking-[0.002em] ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  )
}

export function ProgressBar({
  percent,
  indeterminate = false,
  tone = 'accent',
  className = ''
}: {
  percent: number
  indeterminate?: boolean
  tone?: 'accent' | 'success' | 'warning'
  className?: string
}) {
  const colors = {
    accent: 'bg-accent-500',
    success: 'bg-emerald-500',
    warning: 'bg-amber-500'
  }
  const clamped = Math.max(0, Math.min(100, percent))
  return (
    <div className={`relative h-1 w-full overflow-hidden rounded-full bg-ink-750 ${className}`}>
      {indeterminate ? (
        <div className={`progress-sweep relative h-full w-full ${colors[tone]}`} style={{ opacity: 0.3 }} />
      ) : (
        <div
          className={`h-full rounded-full transition-[width] duration-300 ease-out ${colors[tone]}`}
          style={{ width: `${clamped}%` }}
        />
      )}
    </div>
  )
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <p className="text-[10.5px] font-medium leading-4 tracking-[0.005em] text-ink-400">{children}</p>
}

export function Toggle({
  checked,
  onChange,
  disabled,
  label,
  labelId
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  label: string
  labelId?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={labelId ? undefined : label}
      aria-labelledby={labelId}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
        checked ? 'border-accent-500 bg-accent-500' : 'border-ink-600 bg-ink-750'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.45)] transition-transform duration-150 ${
          checked ? 'translate-x-[18px] bg-ink-950' : 'translate-x-[3px] bg-paper-50'
        }`}
      />
    </button>
  )
}
