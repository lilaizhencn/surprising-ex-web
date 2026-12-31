import { X } from "lucide-react"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { adjustPositionMargin } from "../../api/endpoints"
import { Button } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { decimalToUnits } from "../../lib/units"
import type { ProductLine } from "../../types/domain"

export type PositionMarginTarget = Readonly<{
  instrumentId: string
  symbol: string
  isLong: boolean
  marginMode: "CROSS" | "ISOLATED"
  positionSide: string
  settleAsset: string
  assetScale: string | undefined
  currentMarginDisplay: string
}>

export function PositionMarginModal({
  target,
  productLine,
  userId,
  onClose,
  onNotice,
}: {
  readonly target: PositionMarginTarget
  readonly productLine: ProductLine
  readonly userId: string | number
  readonly onClose: () => void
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

  const submit = async () => {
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
          <div className="position-margin-summary">
            <span>{t("Position margin")}</span>
            <strong className="mono">{target.currentMarginDisplay}</strong>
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
