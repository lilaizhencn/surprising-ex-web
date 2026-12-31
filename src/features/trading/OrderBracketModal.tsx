import { Trash2 } from "lucide-react"
import { useState } from "react"
import "./PositionTpSlModal.css"
import {
  deleteOrderBracket,
  type OrderBracketRecord,
  updateOrderBracket,
} from "../../api/endpoints"
import { StandardDialog } from "../../components/ui/StandardDialog"
import { t, useLocale } from "../../i18n"
import { decimalToStepUnits, isPositiveDecimal, stepUnitsToDecimal } from "../../lib/units"
import type { Market, ProductLine } from "../../types/domain"

export interface OrderBracketTarget {
  readonly orderId: string
  readonly symbol: string
  readonly side: "BUY" | "SELL"
  readonly orderPriceDisplay: string
  readonly orderPriceNum: number | null
  readonly quantityDisplay: string
  readonly market: Market
  readonly bracket: OrderBracketRecord | null
}

export function OrderBracketModal({
  target,
  productLine,
  assetScales,
  onClose,
  onSaved,
  onNotice,
}: {
  readonly target: OrderBracketTarget
  readonly productLine: ProductLine
  readonly assetScales: Readonly<Record<string, string>>
  readonly onClose: () => void
  readonly onSaved: () => void
  readonly onNotice: (message: string, failed?: boolean) => void
}) {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")
  const quoteAsset = target.market.quoteAsset ?? "USDT"
  const priceTickUnits = target.market.priceTickUnits ?? "1"
  const quoteScale = assetScales[quoteAsset] ?? "1"

  const [tpPrice, setTpPrice] = useState(() =>
    target.bracket && Number(target.bracket.takeProfitPriceTicks) > 0
      ? stepUnitsToDecimal(target.bracket.takeProfitPriceTicks, priceTickUnits, quoteScale)
      : "",
  )
  const [slPrice, setSlPrice] = useState(() =>
    target.bracket && Number(target.bracket.stopLossPriceTicks) > 0
      ? stepUnitsToDecimal(target.bracket.stopLossPriceTicks, priceTickUnits, quoteScale)
      : "",
  )
  const [priceSource, setPriceSource] = useState<"MARK" | "LAST" | "INDEX">(
    target.bracket?.tpSlPriceSource ?? "MARK",
  )
  const [busy, setBusy] = useState<"save" | "clear" | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const isBuy = target.side === "BUY"

  const handleSave = async () => {
    setErrorMsg(null)
    const tpTrim = tpPrice.trim()
    const slTrim = slPrice.trim()
    if (!tpTrim && !slTrim) {
      if (target.bracket) {
        await handleClear()
        return
      }
      setErrorMsg(isZh ? "请至少输入止盈价或止损价" : "Enter at least a TP or SL price")
      return
    }
    if (tpTrim && !isPositiveDecimal(tpTrim)) {
      setErrorMsg(isZh ? "止盈价格无效" : "Invalid take-profit price")
      return
    }
    if (slTrim && !isPositiveDecimal(slTrim)) {
      setErrorMsg(isZh ? "止损价格无效" : "Invalid stop-loss price")
      return
    }
    if (target.orderPriceNum != null && target.orderPriceNum > 0) {
      if (tpTrim) {
        const tpNum = Number(tpTrim)
        if (isBuy && tpNum <= target.orderPriceNum) {
          setErrorMsg(
            isZh ? "买单止盈价必须高于委托价" : "Take-profit must be above order price for BUY",
          )
          return
        }
        if (!isBuy && tpNum >= target.orderPriceNum) {
          setErrorMsg(
            isZh ? "卖单止盈价必须低于委托价" : "Take-profit must be below order price for SELL",
          )
          return
        }
      }
      if (slTrim) {
        const slNum = Number(slTrim)
        if (isBuy && slNum >= target.orderPriceNum) {
          setErrorMsg(
            isZh ? "买单止损价必须低于委托价" : "Stop-loss must be below order price for BUY",
          )
          return
        }
        if (!isBuy && slNum <= target.orderPriceNum) {
          setErrorMsg(
            isZh ? "卖单止损价必须高于委托价" : "Stop-loss must be above order price for SELL",
          )
          return
        }
      }
    }

    setBusy("save")
    try {
      const tpTicks = tpTrim ? Number(decimalToStepUnits(tpTrim, priceTickUnits, quoteScale)) : 0
      const slTicks = slTrim ? Number(decimalToStepUnits(slTrim, priceTickUnits, quoteScale)) : 0
      await updateOrderBracket(
        target.orderId,
        {
          takeProfitPriceTicks: tpTicks,
          stopLossPriceTicks: slTicks,
          tpSlPriceSource: priceSource,
        },
        productLine,
      )
      onNotice(
        isZh
          ? "委托止盈止损已保存，成交后将自动绑定到仓位"
          : "Order TP/SL saved; will auto-bind to position on fill",
      )
      onSaved()
      onClose()
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : isZh ? "保存失败，请重试" : "Failed to save TP/SL",
      )
    } finally {
      setBusy(null)
    }
  }

  const handleClear = async () => {
    setErrorMsg(null)
    setBusy("clear")
    try {
      await deleteOrderBracket(target.orderId, productLine)
      onNotice(isZh ? "已取消该委托绑定的止盈止损" : "Order TP/SL removed")
      onSaved()
      onClose()
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : isZh ? "取消失败，请重试" : "Failed to clear TP/SL",
      )
    } finally {
      setBusy(null)
    }
  }

  return (
    <StandardDialog
      title={isZh ? "委托止盈止损（成交后自动生效）" : "Order TP/SL (auto-binds on fill)"}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <div className="pos-tpsl-modal">
        <div className="pos-tpsl-summary">
          <div className="pos-tpsl-summary-head">
            <div className="pos-tpsl-symbol">
              <strong>{target.symbol}</strong>
              <span className={`position-side-pill ${isBuy ? "is-long" : "is-short"}`}>
                {t(isBuy ? "Buy" : "Sell")}
              </span>
            </div>
            <span className="pos-tpsl-qty mono">{target.quantityDisplay}</span>
          </div>
          <div className="pos-tpsl-summary-prices">
            <div>
              <span>{isZh ? "委托价格" : "Order price"}</span>
              <strong className="mono">{target.orderPriceDisplay}</strong>
            </div>
            <div>
              <span>{isZh ? "生效时机" : "Activation"}</span>
              <strong>{isZh ? "成交后自动挂单" : "Auto-places on fill"}</strong>
            </div>
          </div>
        </div>

        <div className="pos-tpsl-source-row">
          <span className="pos-tpsl-field-label">{t("Price source")}</span>
          <div className="pos-tpsl-source-tabs">
            {(
              [
                ["MARK", "Mark price"],
                ["LAST", "Last traded price"],
                ["INDEX", "Index price"],
              ] as const
            ).map(([code, label]) => (
              <button
                key={code}
                type="button"
                className={priceSource === code ? "active" : ""}
                disabled={Boolean(busy)}
                onClick={() => setPriceSource(code)}
              >
                {t(label)}
              </button>
            ))}
          </div>
        </div>

        <div className="pos-tpsl-section is-tp">
          <div className="pos-tpsl-section-head">
            <span className="pos-tpsl-section-title">{t("Take profit (TP)")}</span>
          </div>
          <div className="number-input pos-tpsl-input">
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              disabled={Boolean(busy)}
              value={tpPrice}
              onChange={(e) => setTpPrice(e.target.value)}
              placeholder={t("TP Price")}
            />
            <span>{quoteAsset}</span>
          </div>
        </div>

        <div className="pos-tpsl-section is-sl">
          <div className="pos-tpsl-section-head">
            <span className="pos-tpsl-section-title">{t("Stop loss (SL)")}</span>
          </div>
          <div className="number-input pos-tpsl-input">
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              disabled={Boolean(busy)}
              value={slPrice}
              onChange={(e) => setSlPrice(e.target.value)}
              placeholder={t("SL Price")}
            />
            <span>{quoteAsset}</span>
          </div>
        </div>

        {errorMsg ? (
          <p className="pos-tpsl-error" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <div className="order-bracket-footer">
          {target.bracket ? (
            <button
              type="button"
              className="pos-tpsl-clear-btn"
              disabled={Boolean(busy)}
              onClick={() => void handleClear()}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>
                {busy === "clear"
                  ? isZh
                    ? "撤销中..."
                    : "Clearing..."
                  : isZh
                    ? "撤销止盈止损"
                    : "Clear TP/SL"}
              </span>
            </button>
          ) : (
            <span />
          )}
          <div className="pos-tpsl-footer-right">
            <button
              type="button"
              className="pos-tpsl-cancel-btn"
              disabled={Boolean(busy)}
              onClick={onClose}
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              className="pos-tpsl-confirm-btn"
              disabled={Boolean(busy)}
              onClick={() => void handleSave()}
            >
              {busy === "save" ? (isZh ? "保存中..." : "Saving...") : t("Confirm")}
            </button>
          </div>
        </div>
      </div>
    </StandardDialog>
  )
}
