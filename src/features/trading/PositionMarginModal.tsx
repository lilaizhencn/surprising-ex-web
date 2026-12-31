import { X } from "lucide-react"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { adjustPositionMargin } from "../../api/endpoints"
import { Button } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { decimalToUnits, unitsToDecimal } from "../../lib/units"
import type { ProductLine } from "../../types/domain"

export type PositionMarginTarget = Readonly<{
  instrumentId: string
  symbol: string
  isLong: boolean
  marginMode: "CROSS" | "ISOLATED"
  positionSide: string
  settleAsset: string
  assetScale: string | undefined
  currentMarginUnits: string
  currentMarginDisplay: string
  availableUnits: string
  availableDisplay: string
}>

export function PositionMarginModal({
  target,
  productLine,
  userId,
  onClose,
  onRefresh,
  onNotice,
}: {
  readonly target: PositionMarginTarget
  readonly productLine: ProductLine
  readonly userId: string | number
  readonly onClose: () => void
  readonly onRefresh?: (() => void) | undefined
  readonly onNotice?: ((message: string, failed: boolean) => void) | undefined
}) {
  const [direction, setDirection] = useState<"ADD" | "REDUCE">("ADD")
  const [amount, setAmount] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const applyPercent = (pct: number) => {
    if (!target.assetScale) return
    try {
      const avail = BigInt(target.availableUnits || "0")
      if (avail <= 0n) {
        setAmount("")
        return
      }
      const slice = pct === 100 ? avail : (avail * BigInt(pct)) / 100n
      setAmount(unitsToDecimal(slice.toString(), target.assetScale))
      setError("")
    } catch {
      // Ignore malformed scale/balance
    }
  }

  const submit = async () => {
    if (target.marginMode !== "ISOLATED") {
      setError(t("Only isolated positions support manual margin adjustment."))
      return
    }
    if (!target.assetScale) {
      setError(t("Account syncing"))
      return
    }
    let unitsText: string
    try {
      const positive = BigInt(decimalToUnits(amount, target.assetScale))
      if (positive <= 0n) {
        setError(t("Enter an amount greater than 0."))
        return
      }
      if (direction === "ADD") {
        const avail = BigInt(target.availableUnits || "0")
        if (positive > avail) {
          setError(t("Insufficient available balance."))
          return
        }
      } else {
        const curMargin = BigInt(target.currentMarginUnits || "0")
        if (curMargin > 0n && positive >= curMargin) {
          setError(t("Reduction amount must be less than current position margin."))
          return
        }
      }
      unitsText = (direction === "REDUCE" ? -positive : positive).toString()
    } catch {
      setError(t("Enter a valid numeric amount."))
      return
    }

    setSaving(true)
    setError("")
    try {
      await adjustPositionMargin(
        userId,
        target.instrumentId,
        productLine,
        target.marginMode,
        target.positionSide,
        unitsText,
        `web-margin-${crypto.randomUUID()}`,
        `web ${direction.toLowerCase()} position margin`,
      )
      onRefresh?.()
      onNotice?.(t("Position margin adjustment submitted."), false)
      onClose()
    } catch (reason: unknown) {
      const message =
        reason instanceof Error ? reason.message : t("Position margin adjustment failed.")
      setError(message)
    } finally {
      setSaving(false)
    }
  }

  const modal = (
    <div
      className="position-margin-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t("Adjust margin")}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="position-margin-modal">
        <div className="position-margin-header">
          <div className="position-margin-title-group">
            <h3>{t("Adjust margin")}</h3>
            <span className="mono">{target.symbol}</span>
            <span className={`position-side-pill ${target.isLong ? "is-long" : "is-short"}`}>
              {t(target.isLong ? "Long" : "Short")}
            </span>
            <span className="position-mode-pill">
              {t(target.marginMode === "ISOLATED" ? "Isolated" : "Cross")}
            </span>
          </div>
          <button
            type="button"
            className="position-margin-close"
            aria-label={t("Close")}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="position-margin-body">
          <div className="position-margin-summary-grid">
            <div className="position-margin-summary">
              <span>{t("Position margin")}</span>
              <strong className="mono">{target.currentMarginDisplay}</strong>
            </div>
            <div className="position-margin-summary">
              <span>{t("Available")}</span>
              <span className="position-margin-avail-right">
                <strong className="mono">{target.availableDisplay}</strong>
                {direction === "ADD" && BigInt(target.availableUnits || "0") <= 0n ? (
                  <a className="position-margin-transfer-link" href="/assets/transfer">
                    {t("Transfer")}
                  </a>
                ) : null}
              </span>
            </div>
          </div>

          <div className="position-margin-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={direction === "ADD"}
              className={direction === "ADD" ? "active is-add" : ""}
              onClick={() => {
                setDirection("ADD")
                setError("")
              }}
            >
              {t("Add")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={direction === "REDUCE"}
              className={direction === "REDUCE" ? "active is-reduce" : ""}
              onClick={() => {
                setDirection("REDUCE")
                setError("")
              }}
            >
              {t("Reduce")}
            </button>
          </div>

          <div className="position-margin-input-box">
            <input
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value)
                if (error) setError("")
              }}
              inputMode="decimal"
              placeholder="0.00"
              aria-label={t("Position margin amount")}
            />
            <span className="position-margin-asset mono">{target.settleAsset}</span>
          </div>

          {direction === "ADD" ? (
            <div className="position-margin-presets">
              {[25, 50, 75, 100].map((pct) => (
                <button key={pct} type="button" onClick={() => applyPercent(pct)}>
                  {pct === 100 ? "MAX" : `${pct}%`}
                </button>
              ))}
            </div>
          ) : (
            <p className="position-margin-hint">
              {t(
                "Reducing margin increases liquidation risk and must stay above maintenance margin.",
              )}
            </p>
          )}

          {error ? (
            <p className="position-margin-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <div className="position-margin-footer">
          <Button tone="outline" onClick={onClose} disabled={saving}>
            {t("Cancel")}
          </Button>
          <Button
            tone={direction === "ADD" ? "positive" : "negative"}
            loading={saving}
            onClick={() => void submit()}
          >
            {t(direction === "ADD" ? "Add" : "Reduce")}
          </Button>
        </div>
      </div>
    </div>
  )

  return typeof document === "undefined" ? modal : createPortal(modal, document.body)
}
