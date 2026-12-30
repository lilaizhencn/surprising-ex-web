import { Trash2 } from "lucide-react"
import { useMemo, useState } from "react"
import { cancelTriggerOrder, placeBatchTriggerOrders, placeTriggerOrder } from "../../api/endpoints"
import type { ApiTriggerOrder } from "../../api/types"
import { Button } from "../../components/ui/Primitives"
import { StandardDialog } from "../../components/ui/StandardDialog"
import { t, useLocale } from "../../i18n"
import { formatPrice, priceDecimalsForStep } from "../../lib/format"
import { decimalToStepUnits } from "../../lib/units"
import { type Market, PRODUCT_LINES, type ProductLine } from "../../types/domain"
import "./PositionTpSlModal.css"

export type PositionTpSlTarget = {
  readonly instrumentId: string
  readonly symbol: string
  readonly isLong: boolean
  readonly marginMode: "CROSS" | "ISOLATED"
  readonly positionSide: string
  readonly leverageText: string
  readonly quantitySteps: string
  readonly quantityDisplay: string
  readonly entryPrice: number | null
  readonly entryDisplay: string
  readonly markPrice: number | null
  readonly markDisplay: string
  readonly market: Market
  readonly triggers: readonly ApiTriggerOrder[]
}

const TP_PRESETS = [5, 10, 20, 50] as const
const SL_PRESETS = [2, 5, 10, 15] as const

function ticksToEditableDecimal(
  ticks: string | number | null | undefined,
  market: Market,
  assetScales: Readonly<Record<string, string>>,
): string {
  if (ticks == null || !market.priceTickUnits || !assetScales[market.quoteAsset]) return ""
  const tickSize = Number(market.priceTickUnits) / Number(assetScales[market.quoteAsset])
  if (!Number.isFinite(tickSize) || tickSize <= 0) return ""
  const value = Number(ticks) * tickSize
  if (!Number.isFinite(value) || value <= 0) return ""
  const decimals = priceDecimalsForStep(tickSize, market.pricePrecision)
  return value.toFixed(decimals)
}

function snapToTick(
  rawPrice: number,
  market: Market,
  assetScales: Readonly<Record<string, string>>,
): string {
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) return ""
  const tickSize =
    market.priceTickUnits && assetScales[market.quoteAsset]
      ? Number(market.priceTickUnits) / Number(assetScales[market.quoteAsset])
      : 0
  if (!Number.isFinite(tickSize) || tickSize <= 0) return rawPrice.toFixed(2)
  const snapped = Math.max(tickSize, Math.round(rawPrice / tickSize) * tickSize)
  const decimals = priceDecimalsForStep(tickSize, market.pricePrecision)
  return snapped.toFixed(decimals)
}

export function PositionTpSlModal({
  target,
  productLine,
  userId,
  assetScales,
  onClose,
  onNotice,
}: {
  readonly target: PositionTpSlTarget
  readonly productLine: ProductLine
  readonly userId: string | number
  readonly assetScales: Readonly<Record<string, string>>
  readonly onClose: () => void
  readonly onNotice: (message: string, failed: boolean) => void
}) {
  const locale = useLocale()
  const isZh = locale.startsWith("zh")
  const existingTp = target.triggers.find((row) => row.triggerType === "TAKE_PROFIT")
  const existingSl = target.triggers.find((row) => row.triggerType === "STOP_LOSS")
  const initialSource =
    (existingTp?.priceSource as "MARK" | "LAST" | "INDEX" | undefined) ??
    (existingSl?.priceSource as "MARK" | "LAST" | "INDEX" | undefined) ??
    "MARK"

  const [tpPrice, setTpPrice] = useState(() =>
    ticksToEditableDecimal(existingTp?.triggerPriceTicks, target.market, assetScales),
  )
  const [slPrice, setSlPrice] = useState(() =>
    ticksToEditableDecimal(existingSl?.triggerPriceTicks, target.market, assetScales),
  )
  const [priceSource, setPriceSource] = useState<"MARK" | "LAST" | "INDEX">(initialSource)
  const [busy, setBusy] = useState<"" | "save" | "cancel-tp" | "cancel-sl" | "cancel-all">("")
  const [error, setError] = useState("")

  const refPrice = target.markPrice ?? target.entryPrice ?? 0
  const quoteAsset = target.market.quoteAsset

  const estimatePnl = (triggerPriceStr: string): { pnl: number; pct: number } | null => {
    const val = Number(triggerPriceStr)
    if (!Number.isFinite(val) || val <= 0 || !target.entryPrice || target.entryPrice <= 0)
      return null
    const diff = target.isLong ? val - target.entryPrice : target.entryPrice - val
    const pct = (diff / target.entryPrice) * 100
    const qtyScale = Number(assetScales[target.market.baseAsset] ?? 1)
    const stepUnits = Number(target.market.quantityStepUnits ?? 1)
    const contractMult = Number(target.market.contractMultiplierPpm ?? 1_000_000) / 1_000_000
    const qtyAbs = Math.abs(Number(target.quantitySteps))
    if (!Number.isFinite(qtyAbs) || qtyAbs <= 0 || !Number.isFinite(qtyScale) || qtyScale <= 0) {
      return null
    }
    const baseSize = (qtyAbs * stepUnits) / qtyScale
    const effectiveBase =
      productLine === PRODUCT_LINES.usdMPerpetual || productLine === PRODUCT_LINES.usdMDelivery
        ? baseSize * (contractMult > 0 ? contractMult : 1)
        : baseSize
    const pnl = diff * effectiveBase
    return Number.isFinite(pnl) ? { pnl, pct } : null
  }

  const tpEstimate = useMemo(
    () => estimatePnl(tpPrice),
    [tpPrice, target.entryPrice, target.quantitySteps],
  )
  const slEstimate = useMemo(
    () => estimatePnl(slPrice),
    [slPrice, target.entryPrice, target.quantitySteps],
  )

  const validate = (): { tpTicks: string; slTicks: string } | null => {
    const hasTp = tpPrice.trim() !== ""
    const hasSl = slPrice.trim() !== ""
    const tickUnits = target.market.priceTickUnits ?? ""
    const quoteScale = assetScales[quoteAsset] ?? ""
    if (!tickUnits || !quoteScale) {
      setError(isZh ? "合约精度数据尚未就绪，请稍后重试。" : "Contract precision unavailable.")
      return null
    }
    let tpTicks = "0"
    let slTicks = "0"
    if (hasTp) {
      const tpNum = Number(tpPrice)
      if (!Number.isFinite(tpNum) || tpNum <= 0) {
        setError(isZh ? "请输入有效的止盈触发价。" : "Enter a valid take-profit price.")
        return null
      }
      if (refPrice > 0 && (target.isLong ? tpNum <= refPrice : tpNum >= refPrice)) {
        setError(
          isZh
            ? target.isLong
              ? "多单止盈价须高于当前标记价格。"
              : "空单止盈价须低于当前标记价格。"
            : target.isLong
              ? "Take-profit price must be above mark price for a long position."
              : "Take-profit price must be below mark price for a short position.",
        )
        return null
      }
      try {
        tpTicks = decimalToStepUnits(tpPrice.trim(), tickUnits, quoteScale)
      } catch {
        setError(
          isZh ? "止盈价格不符合最小变动价位。" : "Take-profit price does not match tick size.",
        )
        return null
      }
    }
    if (hasSl) {
      const slNum = Number(slPrice)
      if (!Number.isFinite(slNum) || slNum <= 0) {
        setError(isZh ? "请输入有效的止损触发价。" : "Enter a valid stop-loss price.")
        return null
      }
      if (refPrice > 0 && (target.isLong ? slNum >= refPrice : slNum <= refPrice)) {
        setError(
          isZh
            ? target.isLong
              ? "多单止损价须低于当前标记价格。"
              : "空单止损价须高于当前标记价格。"
            : target.isLong
              ? "Stop-loss price must be below mark price for a long position."
              : "Stop-loss price must be above mark price for a short position.",
        )
        return null
      }
      try {
        slTicks = decimalToStepUnits(slPrice.trim(), tickUnits, quoteScale)
      } catch {
        setError(
          isZh ? "止损价格不符合最小变动价位。" : "Stop-loss price does not match tick size.",
        )
        return null
      }
    }
    if (hasTp && hasSl) {
      const tpBig = BigInt(tpTicks)
      const slBig = BigInt(slTicks)
      if (target.isLong ? tpBig <= slBig : tpBig >= slBig) {
        setError(
          isZh
            ? "止盈价与止损价方向冲突，请检查后重试。"
            : "Take-profit and stop-loss prices are in the wrong order.",
        )
        return null
      }
    }
    setError("")
    return { tpTicks, slTicks }
  }

  const handleCancelSingle = async (trigger: ApiTriggerOrder, kind: "cancel-tp" | "cancel-sl") => {
    setBusy(kind)
    setError("")
    try {
      await cancelTriggerOrder(userId, trigger.triggerOrderId, productLine, target.instrumentId)
      if (kind === "cancel-tp") setTpPrice("")
      else setSlPrice("")
      onNotice(
        isZh
          ? kind === "cancel-tp"
            ? "已取消止盈触发单。"
            : "已取消止损触发单。"
          : t("Trigger order cancellation requested."),
        false,
      )
      if (target.triggers.length <= 1) onClose()
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : t("Request failed. Please try again later."),
      )
    } finally {
      setBusy("")
    }
  }

  const handleCancelAll = async () => {
    if (target.triggers.length === 0) return
    setBusy("cancel-all")
    setError("")
    try {
      for (const trigger of target.triggers) {
        await cancelTriggerOrder(userId, trigger.triggerOrderId, productLine, target.instrumentId)
      }
      onNotice(
        isZh ? "已取消该仓位全部止盈止损。" : "Canceled all TP/SL orders for this position.",
        false,
      )
      onClose()
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : t("Request failed. Please try again later."),
      )
    } finally {
      setBusy("")
    }
  }

  const handleSave = async () => {
    const validated = validate()
    if (!validated) return
    const hasTp = validated.tpTicks !== "0"
    const hasSl = validated.slTicks !== "0"
    if (!hasTp && !hasSl) {
      if (target.triggers.length > 0) {
        await handleCancelAll()
      } else {
        setError(isZh ? "请至少输入止盈价或止损价。" : "Enter at least a TP or SL price.")
      }
      return
    }
    setBusy("save")
    setError("")
    try {
      // Cancel existing triggers on this position first so close capacity is cleanly freed
      for (const existing of target.triggers) {
        await cancelTriggerOrder(userId, existing.triggerOrderId, productLine, target.instrumentId)
      }
      const closeSide = target.isLong ? "SELL" : "BUY"
      const qtySteps = String(Math.abs(Number(target.quantitySteps)))
      const rid = crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      const baseLeg = {
        userId: Number(userId),
        instrumentId: target.instrumentId,
        side: closeSide,
        priceSource,
        orderType: "MARKET",
        timeInForce: "IOC",
        priceTicks: 0,
        quantitySteps: Number(qtySteps),
        marginMode: target.marginMode,
        positionSide: target.positionSide || "NET",
        reduceOnly: true,
        postOnly: false,
      }
      if (hasTp && hasSl) {
        const ocoGroupId = `pos-oco-${rid}`
        await placeBatchTriggerOrders(
          {
            atomic: true,
            orders: [
              {
                ...baseLeg,
                clientTriggerOrderId: `pos-tp-${rid}`,
                ocoGroupId,
                triggerType: "TAKE_PROFIT",
                triggerPriceTicks: Number(validated.tpTicks),
              },
              {
                ...baseLeg,
                clientTriggerOrderId: `pos-sl-${rid}`,
                ocoGroupId,
                triggerType: "STOP_LOSS",
                triggerPriceTicks: Number(validated.slTicks),
              },
            ],
          },
          productLine,
        )
      } else if (hasTp) {
        await placeTriggerOrder(
          {
            ...baseLeg,
            clientTriggerOrderId: `pos-tp-${rid}`,
            triggerType: "TAKE_PROFIT",
            triggerPriceTicks: Number(validated.tpTicks),
          },
          productLine,
        )
      } else {
        await placeTriggerOrder(
          {
            ...baseLeg,
            clientTriggerOrderId: `pos-sl-${rid}`,
            triggerType: "STOP_LOSS",
            triggerPriceTicks: Number(validated.slTicks),
          },
          productLine,
        )
      }
      onNotice(isZh ? "仓位止盈止损已更新。" : "Position TP/SL updated.", false)
      onClose()
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : t("Request failed. Please try again later."),
      )
    } finally {
      setBusy("")
    }
  }

  return (
    <StandardDialog
      title={t("Take profit & stop loss (TP/SL)")}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <div className="pos-tpsl-modal">
        <div className="pos-tpsl-summary">
          <div className="pos-tpsl-summary-head">
            <div className="pos-tpsl-symbol">
              <strong>{target.symbol}</strong>
              <span className={`position-side-pill ${target.isLong ? "is-long" : "is-short"}`}>
                {t(target.isLong ? "Long" : "Short")}
              </span>
              <span className="position-mode-pill">
                {t(target.marginMode === "ISOLATED" ? "Isolated" : "Cross")}
              </span>
              <span className="position-lev-pill">{target.leverageText}</span>
            </div>
            <span className="pos-tpsl-qty mono">{target.quantityDisplay}</span>
          </div>
          <div className="pos-tpsl-summary-prices">
            <div>
              <span>{t("Entry")}</span>
              <strong className="mono">{target.entryDisplay}</strong>
            </div>
            <div>
              <span>{t("Mark")}</span>
              <strong className="mono">{target.markDisplay}</strong>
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
                aria-pressed={priceSource === code}
                className={priceSource === code ? "active" : ""}
                disabled={Boolean(busy)}
                onClick={() => setPriceSource(code)}
              >
                {t(label)}
              </button>
            ))}
          </div>
        </div>

        <div className="pos-tpsl-leg">
          <div className="pos-tpsl-leg-head">
            <label htmlFor="pos-modal-tp-price" className="is-tp">
              {t("Take profit (TP)")}
            </label>
            {existingTp ? (
              <button
                type="button"
                className="pos-tpsl-clear-btn"
                disabled={Boolean(busy)}
                onClick={() => void handleCancelSingle(existingTp, "cancel-tp")}
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>{isZh ? "取消止盈" : "Cancel TP"}</span>
              </button>
            ) : null}
          </div>
          <div className="number-input pos-tpsl-input">
            <input
              id="pos-modal-tp-price"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              disabled={Boolean(busy)}
              value={tpPrice}
              onChange={(e) => {
                setTpPrice(e.target.value)
                setError("")
              }}
              placeholder={
                refPrice > 0
                  ? `${isZh ? "建议" : "e.g."} ${snapToTick(refPrice * (target.isLong ? 1.1 : 0.9), target.market, assetScales)}`
                  : t("TP Price")
              }
            />
            <span>{quoteAsset}</span>
          </div>
          <div className="pos-tpsl-presets">
            {TP_PRESETS.map((pct) => (
              <button
                key={pct}
                type="button"
                disabled={Boolean(busy) || refPrice <= 0}
                onClick={() => {
                  const factor = target.isLong ? 1 + pct / 100 : 1 - pct / 100
                  setTpPrice(snapToTick(refPrice * factor, target.market, assetScales))
                  setError("")
                }}
              >
                {target.isLong ? `+${pct}%` : `-${pct}%`}
              </button>
            ))}
          </div>
          <div className="pos-tpsl-est">
            {tpEstimate ? (
              <span className={tpEstimate.pnl >= 0 ? "is-tp mono" : "is-sl mono"}>
                {isZh ? "预计盈亏：" : "Est. PnL: "}
                {tpEstimate.pnl >= 0 ? "+" : ""}
                {formatPrice(tpEstimate.pnl, 2)} {quoteAsset} ({tpEstimate.pct >= 0 ? "+" : ""}
                {tpEstimate.pct.toFixed(1)}%)
              </span>
            ) : (
              <span>&nbsp;</span>
            )}
          </div>
        </div>

        <div className="pos-tpsl-leg">
          <div className="pos-tpsl-leg-head">
            <label htmlFor="pos-modal-sl-price" className="is-sl">
              {t("Stop loss (SL)")}
            </label>
            {existingSl ? (
              <button
                type="button"
                className="pos-tpsl-clear-btn"
                disabled={Boolean(busy)}
                onClick={() => void handleCancelSingle(existingSl, "cancel-sl")}
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>{isZh ? "取消止损" : "Cancel SL"}</span>
              </button>
            ) : null}
          </div>
          <div className="number-input pos-tpsl-input">
            <input
              id="pos-modal-sl-price"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              disabled={Boolean(busy)}
              value={slPrice}
              onChange={(e) => {
                setSlPrice(e.target.value)
                setError("")
              }}
              placeholder={
                refPrice > 0
                  ? `${isZh ? "建议" : "e.g."} ${snapToTick(refPrice * (target.isLong ? 0.95 : 1.05), target.market, assetScales)}`
                  : t("SL Price")
              }
            />
            <span>{quoteAsset}</span>
          </div>
          <div className="pos-tpsl-presets">
            {SL_PRESETS.map((pct) => (
              <button
                key={pct}
                type="button"
                disabled={Boolean(busy) || refPrice <= 0}
                onClick={() => {
                  const factor = target.isLong ? 1 - pct / 100 : 1 + pct / 100
                  setSlPrice(snapToTick(refPrice * factor, target.market, assetScales))
                  setError("")
                }}
              >
                {target.isLong ? `-${pct}%` : `+${pct}%`}
              </button>
            ))}
          </div>
          <div className="pos-tpsl-est">
            {slEstimate ? (
              <span className={slEstimate.pnl >= 0 ? "is-tp mono" : "is-sl mono"}>
                {isZh ? "预计盈亏：" : "Est. PnL: "}
                {slEstimate.pnl >= 0 ? "+" : ""}
                {formatPrice(slEstimate.pnl, 2)} {quoteAsset} ({slEstimate.pct >= 0 ? "+" : ""}
                {slEstimate.pct.toFixed(1)}%)
              </span>
            ) : (
              <span>&nbsp;</span>
            )}
          </div>
        </div>

        <div className="pos-tpsl-error-slot" role="alert">
          {error || "\u00A0"}
        </div>

        <div className="pos-tpsl-footer">
          {target.triggers.length > 0 ? (
            <Button
              tone="outline"
              disabled={Boolean(busy)}
              loading={busy === "cancel-all"}
              onClick={() => void handleCancelAll()}
            >
              {isZh ? "撤销全部" : "Cancel all"}
            </Button>
          ) : (
            <Button tone="outline" disabled={Boolean(busy)} onClick={onClose}>
              {t("Cancel")}
            </Button>
          )}
          <Button
            disabled={Boolean(busy)}
            loading={busy === "save"}
            onClick={() => void handleSave()}
          >
            {t("Confirm")}
          </Button>
        </div>
      </div>
    </StandardDialog>
  )
}
