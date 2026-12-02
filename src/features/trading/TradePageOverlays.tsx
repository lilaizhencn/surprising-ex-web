import { AlertCircle, CheckCircle2, X } from "lucide-react"
import { useEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { Panel } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { unitsToDecimal } from "../../lib/units"
import { type Market, PRODUCT_LINES } from "../../types/domain"

export function OptionDetails({
  market,
  scales,
}: {
  readonly market: Market | null
  readonly scales: Readonly<Record<string, string>>
}) {
  return (
    <Panel dense className="contract-details">
      <div className="panel-heading">
        <h2>{t("Option contract")}</h2>
        <a className="route-link" href="/assets/ledger?category=option-exercise&productLine=OPTION">
          {t("Option exercise cash ledger")}
        </a>
      </div>
      <div className="contract-detail-grid">
        <Detail
          label={t("Underlying")}
          value={market ? `${market.baseAsset} · ${market.underlyingInstrumentId ?? "—"}` : "—"}
        />
        <Detail label={t("Expiry")} value={formatDate(market?.expiryTime)} />
        <Detail
          label={t("Strike price")}
          value={
            market?.strikePriceUnits && scales[market.quoteAsset]
              ? `${unitsToDecimal(market.strikePriceUnits, scales[market.quoteAsset] ?? "")} ${market.quoteAsset}`
              : "—"
          }
        />
        <Detail label={t("Call / Put")} value={market?.optionType ?? "—"} />
        <Detail label={t("Exercise")} value={market?.optionExerciseStyle ?? "—"} />
        <Detail label={t("Settlement")} value={market?.settlementMethod ?? "—"} />
      </div>
    </Panel>
  )
}

export function DeliveryDetails({
  market,
  scales,
}: {
  readonly market: Market | null
  readonly scales: Readonly<Record<string, string>>
}) {
  return (
    <Panel dense className="contract-details">
      <div className="panel-heading">
        <h2>{t("Delivery contract")}</h2>
        <a
          className="route-link"
          href={`/assets/ledger?category=delivery-ledger&productLine=${market?.productLine ?? PRODUCT_LINES.usdMDelivery}`}
        >
          {t("Delivery cash ledger")}
        </a>
      </div>
      <div className="contract-detail-grid">
        <Detail
          label={t("Contract value")}
          value={
            market?.productLine === PRODUCT_LINES.coinMDelivery
              ? market.notionalMultiplierUnits && scales[market.quoteAsset]
                ? `${unitsToDecimal(market.notionalMultiplierUnits, scales[market.quoteAsset] ?? "")} ${market.quoteAsset}`
                : "—"
              : (market?.contractValueAsset ?? "—")
          }
        />
        <Detail label={t("Expiry")} value={formatDate(market?.expiryTime)} />
        <Detail label={t("Delivery time")} value={formatDate(market?.deliveryTime)} />
        <Detail label={t("Settlement")} value={market?.settlementMethod ?? "—"} />
        <Detail label={t("Contract multiplier")} value={ppmValue(market?.contractMultiplierPpm)} />
        <Detail
          label={t("Maintenance margin")}
          value={ppmValue(market?.maintenanceMarginRatePpm)}
        />
      </div>
    </Panel>
  )
}

function Detail({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="contract-detail">
      <small>{label}</small>
      <strong className="mono">{value}</strong>
    </div>
  )
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString()
}

function ppmValue(value: number | undefined): string {
  return value === undefined ? "—" : `${(value / 10_000).toFixed(4)}%`
}

export function TradePageErrorToast({
  demo,
  error,
  marketDataError,
  notify,
}: {
  readonly demo: boolean
  readonly error: string | null
  readonly marketDataError: string | undefined
  readonly notify: (message: string, error?: boolean) => void
}) {
  const shown = useRef<{ message: string; at: number } | null>(null)
  const message = demo ? null : [error, marketDataError].filter(Boolean).join("\n")
  useEffect(() => {
    if (!message) return
    const now = Date.now()
    if (shown.current?.message === message && now - shown.current.at < 30_000) return
    shown.current = { message, at: now }
    notify(message, true)
  }, [message, notify])
  return null
}

export function TradeToast({
  message,
  error,
  onClose,
}: {
  readonly message: string
  readonly error: boolean
  readonly onClose: () => void
}) {
  const toastRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = toastRef.current
    if (!node) return
    const announcing = node as HTMLDivElement & {
      ariaNotify?: (text: string, options?: { priority?: "normal" | "high" }) => void
    }
    const announce = announcing.ariaNotify
    if (typeof announce === "function") {
      try {
        announce.call(announcing, message, { priority: error ? "high" : "normal" })
      } catch {
        // Ignore experimental ariaNotify option mismatches across browser versions.
      }
    }
    if (!node.matches(":popover-open")) node.showPopover()
    let remaining = 3000
    let started = Date.now()
    let timer = window.setTimeout(onClose, remaining)
    const pause = () => {
      window.clearTimeout(timer)
      remaining -= Date.now() - started
    }
    const resume = (event: FocusEvent) => {
      if (node.contains(event.relatedTarget as Node | null)) return
      started = Date.now()
      timer = window.setTimeout(onClose, Math.max(remaining, 300))
    }
    node.addEventListener("focusin", pause)
    node.addEventListener("focusout", resume)
    return () => {
      window.clearTimeout(timer)
      node.removeEventListener("focusin", pause)
      node.removeEventListener("focusout", resume)
      if (node.matches(":popover-open")) node.hidePopover()
    }
  }, [error, message, onClose])
  const toast = (
    <div
      ref={toastRef}
      popover="manual"
      className={`trade-toast ${error ? "trade-toast-error" : "trade-toast-success"}`}
      role="region"
      aria-label={t("Notifications")}
    >
      {error ? (
        <AlertCircle className="trade-toast-icon" size={18} aria-hidden="true" />
      ) : (
        <CheckCircle2 className="trade-toast-icon" size={18} aria-hidden="true" />
      )}
      <span
        className="trade-toast-message"
        role={
          typeof HTMLElement !== "undefined" && "ariaNotify" in HTMLElement.prototype
            ? undefined
            : error
              ? "alert"
              : "status"
        }
      >
        {message}
      </span>
      <button type="button" className="trade-toast-close" onClick={onClose} aria-label={t("Close")}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  )
  return typeof document === "undefined" ? toast : createPortal(toast, document.body)
}
