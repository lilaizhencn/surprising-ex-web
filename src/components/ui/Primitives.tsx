import { Check, Copy, LoaderCircle, Search, Star, TriangleAlert, X } from "lucide-react"
import { type ButtonHTMLAttributes, type ReactNode, useId, useRef } from "react"
import { t } from "../../i18n"
import { assetLogos } from "../../lib/assetLogos"

import { formatPrice } from "../../lib/format"

type ButtonTone = "primary" | "outline" | "ghost" | "positive" | "negative"

export function Button({
  children,
  tone = "primary",
  loading = false,
  disabled,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly tone?: ButtonTone
  readonly loading?: boolean
}) {
  return (
    <button
      type="button"
      {...props}
      className={`button button-${tone} ${className}`.trim()}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : null}
      {children}
    </button>
  )
}

export function IconButton({
  label,
  children,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { readonly label: string }) {
  return (
    <button
      type="button"
      className={`icon-button ${className}`.trim()}
      aria-label={t(label)}
      title={t(label)}
      {...props}
    >
      {children}
    </button>
  )
}

export function Panel({
  children,
  className = "",
  dense = false,
}: {
  readonly children: ReactNode
  readonly className?: string
  readonly dense?: boolean
}) {
  return (
    <section className={`panel ${dense ? "panel-dense" : ""} ${className}`}>{children}</section>
  )
}

export function Field({
  label,
  error,
  hint,
  children,
}: {
  readonly label: ReactNode
  readonly error?: string
  readonly hint?: string
  readonly children: ReactNode
}) {
  return (
    <div className="field">
      <span className="field-label">{typeof label === "string" ? t(label) : label}</span>
      {children}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="field-hint">{t(hint)}</span>
      ) : null}
    </div>
  )
}

export function SearchField({
  value,
  onChange,
  placeholder = "Search...",
}: {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly placeholder?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="search-field">
      <Search size={18} aria-hidden="true" />
      <input
        ref={input}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      {value ? (
        <button
          type="button"
          className="search-clear"
          aria-label={t("Clear search")}
          onClick={() => {
            onChange("")
            input.current?.focus()
          }}
        >
          <X size={16} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

export function AssetIcon({ asset }: { readonly asset: string }) {
  const instrumentId = asset.trim().toUpperCase()
  const logo = assetLogos[instrumentId]
  return (
    <span className={`asset-icon${logo ? " asset-icon-logo" : ""}`} aria-hidden="true">
      {logo ? (
        <img src={logo} alt="" width={30} height={30} decoding="async" />
      ) : (
        instrumentId.slice(0, 1)
      )}
    </span>
  )
}

export function Badge({
  children,
  tone = "neutral",
}: {
  readonly children: ReactNode
  readonly tone?: "neutral" | "positive" | "negative" | "warning" | "info"
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>
}

export function Price({
  value,
  prefix = "",
  dollar = false,
  pricePrecision,
}: {
  readonly value: number | null
  readonly prefix?: string
  readonly dollar?: boolean
  readonly pricePrecision?: number
}) {
  return (
    <span className="mono">
      {value === null || value <= 0
        ? "—"
        : `${prefix}${formatPrice(value, pricePrecision ?? (dollar && value >= 1 ? 2 : undefined))}`}
    </span>
  )
}

export function Sparkline({
  values,
  positive = true,
}: {
  readonly values: readonly number[]
  readonly positive?: boolean
}) {
  const gradId = useId().replace(/:/g, "")
  const safe = values.length > 1 ? values : [0, 1]
  const min = Math.min(...safe)
  const max = Math.max(...safe)
  const range = max - min || 1
  const coords = safe.map(
    (value, index) =>
      `${(index / (safe.length - 1)) * 100},${100 - ((value - min) / range) * 82 - 9}`,
  )
  const points = coords.join(" ")
  const areaPoints = `0,100 ${points} 100,100`
  const strokeColor = positive ? "var(--up-base)" : "var(--down-base)"
  return (
    <svg
      className={`sparkline ${positive ? "sparkline-positive" : "sparkline-negative"}`}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      role="img"
      aria-label={t("Price trend")}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <polygon points={areaPoints} fill={`url(#${gradId})`} />
      <polyline points={points} fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function EmptyStateGlyph() {
  return (
    <svg
      className="empty-state-glyph"
      width="48"
      height="48"
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="8"
        y="12"
        width="32"
        height="26"
        rx="7"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeOpacity="0.45"
      />
      <path
        d="M14 12V10.5C14 8.567 15.567 7 17.5 7H30.5C32.433 7 34 8.567 34 10.5V12"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeOpacity="0.28"
      />
      <path
        d="M16 22H32"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeOpacity="0.38"
      />
      <path
        d="M16 28H25"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeOpacity="0.24"
      />
    </svg>
  )
}

export function StateView({
  kind,
  message,
  retry: _retry,
  retryLabel: _retryLabel = "Retry",
}: {
  readonly kind: "loading" | "empty" | "error"
  readonly message: string
  readonly retry?: (() => void) | undefined
  readonly retryLabel?: string
}) {
  if (kind === "loading")
    return (
      <div className="state-view">
        <div className="skeleton state-icon" />
        <div className="skeleton state-line" />
        <div className="skeleton state-line state-line-short" />
      </div>
    )
  const calmEmpty =
    kind === "empty" ||
    message === "No data available." ||
    message === "Unable to load the response. Check your connection and try again."
  const displayMessage =
    message === "Unable to load the response. Check your connection and try again."
      ? "No data available."
      : message
  return (
    <div className="state-view" role={calmEmpty ? "status" : "alert"}>
      {calmEmpty ? <EmptyStateGlyph /> : <TriangleAlert size={22} aria-hidden="true" />}
      {displayMessage ? <p>{t(displayMessage)}</p> : null}
    </div>
  )
}

export function CopyButton({ value }: { readonly value: string }) {
  const copy = async () => {
    await navigator.clipboard.writeText(value)
  }
  return (
    <IconButton label={t("Copy")} onClick={() => void copy()}>
      <Copy size={16} />
    </IconButton>
  )
}

export function FavoriteButton({
  active,
  onClick,
  symbol,
}: {
  readonly active: boolean
  readonly onClick: () => void
  readonly symbol?: string
}) {
  return (
    <IconButton
      label={`${t(active ? "Remove from favorites" : "Add to favorites")}${symbol ? `: ${symbol}` : ""}`}
      aria-pressed={active}
      className={active ? "favorite-active" : ""}
      onClick={onClick}
    >
      <Star size={17} fill={active ? "currentColor" : "none"} />
    </IconButton>
  )
}

export function SuccessMark() {
  return (
    <span className="success-mark" role="img" aria-label={t("Success")}>
      <Check size={16} />
    </span>
  )
}
