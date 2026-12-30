import { Plus, Trash2 } from "lucide-react"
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

type TierDraft = {
  readonly id: string
  readonly existingIds: readonly string[]
  readonly initialTp: string
  readonly initialSl: string
  readonly initialQty: string
  readonly initialSource: "MARK" | "LAST" | "INDEX"
  tpPrice: string
  slPrice: string
  qtySteps: string
}

const MAX_TIERS = 6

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

function buildInitialTiers(
  triggers: readonly ApiTriggerOrder[],
  totalQtySteps: number,
  market: Market,
  assetScales: Readonly<Record<string, string>>,
): TierDraft[] {
  if (triggers.length === 0) {
    return [
      {
        id: "tier-1",
        existingIds: [],
        initialTp: "",
        initialSl: "",
        initialQty: String(Math.max(1, totalQtySteps)),
        initialSource: "MARK",
        tpPrice: "",
        slPrice: "",
        qtySteps: String(Math.max(1, totalQtySteps)),
      },
    ]
  }
  const byOco = new Map<string, ApiTriggerOrder[]>()
  const standalone: ApiTriggerOrder[] = []
  for (const row of triggers) {
    const group = String(row["ocoGroupId"] ?? "").trim()
    if (group) {
      const list = byOco.get(group) ?? []
      list.push(row)
      byOco.set(group, list)
    } else {
      standalone.push(row)
    }
  }
  const drafts: TierDraft[] = []
  let idx = 1
  for (const [, groupRows] of byOco) {
    const tp = groupRows.find((r) => r.triggerType === "TAKE_PROFIT")
    const sl = groupRows.find((r) => r.triggerType === "STOP_LOSS")
    const tpDec = ticksToEditableDecimal(tp?.triggerPriceTicks, market, assetScales)
    const slDec = ticksToEditableDecimal(sl?.triggerPriceTicks, market, assetScales)
    const qty = String(Math.max(1, Math.abs(Number((tp ?? sl)?.quantitySteps ?? totalQtySteps))))
    const src = ((tp ?? sl)?.priceSource as "MARK" | "LAST" | "INDEX" | undefined) ?? "MARK"
    drafts.push({
      id: `tier-existing-${idx++}`,
      existingIds: groupRows.map((r) => String(r.triggerOrderId)),
      initialTp: tpDec,
      initialSl: slDec,
      initialQty: qty,
      initialSource: src,
      tpPrice: tpDec,
      slPrice: slDec,
      qtySteps: qty,
    })
  }
  for (const row of standalone) {
    const isTp = row.triggerType === "TAKE_PROFIT"
    const dec = ticksToEditableDecimal(row.triggerPriceTicks, market, assetScales)
    const qty = String(Math.max(1, Math.abs(Number(row.quantitySteps ?? totalQtySteps))))
    const src = (row.priceSource as "MARK" | "LAST" | "INDEX" | undefined) ?? "MARK"
    drafts.push({
      id: `tier-existing-${idx++}`,
      existingIds: [String(row.triggerOrderId)],
      initialTp: isTp ? dec : "",
      initialSl: isTp ? "" : dec,
      initialQty: qty,
      initialSource: src,
      tpPrice: isTp ? dec : "",
      slPrice: isTp ? "" : dec,
      qtySteps: qty,
    })
  }
  return drafts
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
  const totalQtySteps = Math.max(1, Math.abs(Math.trunc(Number(target.quantitySteps) || 1)))

  const [tiers, setTiers] = useState<TierDraft[]>(() =>
    buildInitialTiers(target.triggers, totalQtySteps, target.market, assetScales),
  )
  const [priceSource, setPriceSource] = useState<"MARK" | "LAST" | "INDEX">(
    () => (target.triggers[0]?.priceSource as "MARK" | "LAST" | "INDEX" | undefined) ?? "MARK",
  )
  const [busy, setBusy] = useState<"" | "save" | "cancel-all">("")
  const [error, setError] = useState("")

  const refPrice = target.markPrice ?? target.entryPrice ?? 0
  const quoteAsset = target.market.quoteAsset

  const allocatedQty = useMemo(
    () =>
      tiers.reduce((sum, tier) => {
        const n = Math.trunc(Number(tier.qtySteps))
        return sum + (Number.isFinite(n) && n > 0 ? n : 0)
      }, 0),
    [tiers],
  )
  const remainingQty = Math.max(0, totalQtySteps - allocatedQty)
  const overAllocated = allocatedQty > totalQtySteps
  const allocationPct = Math.min(100, Math.round((allocatedQty / totalQtySteps) * 100))

  const estimatePnl = (
    triggerPriceStr: string,
    qtyStr: string,
  ): { pnl: number; pct: number } | null => {
    const val = Number(triggerPriceStr)
    const qtyAbs = Math.abs(Number(qtyStr))
    if (
      !Number.isFinite(val) ||
      val <= 0 ||
      !Number.isFinite(qtyAbs) ||
      qtyAbs <= 0 ||
      !target.entryPrice ||
      target.entryPrice <= 0
    ) {
      return null
    }
    const diff = target.isLong ? val - target.entryPrice : target.entryPrice - val
    const pct = (diff / target.entryPrice) * 100
    const qtyScale = Number(assetScales[target.market.baseAsset] ?? 1)
    const stepUnits = Number(target.market.quantityStepUnits ?? 1)
    const contractMult = Number(target.market.contractMultiplierPpm ?? 1_000_000) / 1_000_000
    if (!Number.isFinite(qtyScale) || qtyScale <= 0) return null
    const baseSize = (qtyAbs * stepUnits) / qtyScale
    const effectiveBase =
      productLine === PRODUCT_LINES.usdMPerpetual || productLine === PRODUCT_LINES.usdMDelivery
        ? baseSize * (contractMult > 0 ? contractMult : 1)
        : baseSize
    const pnl = diff * effectiveBase
    return Number.isFinite(pnl) ? { pnl, pct } : null
  }

  const updateTier = (
    id: string,
    patch: Partial<Pick<TierDraft, "tpPrice" | "slPrice" | "qtySteps">>,
  ) => {
    setTiers((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)))
    setError("")
  }

  const addTier = () => {
    if (tiers.length >= MAX_TIERS || remainingQty <= 0) return
    setTiers((prev) => [
      ...prev,
      {
        id: `tier-new-${Date.now()}-${prev.length}`,
        existingIds: [],
        initialTp: "",
        initialSl: "",
        initialQty: "",
        initialSource: priceSource,
        tpPrice: "",
        slPrice: "",
        qtySteps: String(remainingQty),
      },
    ])
    setError("")
  }

  const removeTier = (id: string) => {
    setTiers((prev) => prev.filter((row) => row.id !== id))
    setError("")
  }

  const handleCancelAll = async () => {
    if (target.triggers.length === 0) {
      onClose()
      return
    }
    setBusy("cancel-all")
    setError("")
    try {
      for (const trigger of target.triggers) {
        await cancelTriggerOrder(userId, trigger.triggerOrderId, productLine, target.instrumentId)
      }
      onNotice(
        isZh ? "已撤销该仓位全部止盈止损。" : "Canceled all TP/SL orders for this position.",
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
    const activeTiers = tiers.filter(
      (tier) => tier.tpPrice.trim() !== "" || tier.slPrice.trim() !== "",
    )
    if (activeTiers.length === 0) {
      if (target.triggers.length > 0) {
        await handleCancelAll()
      } else {
        setError(
          isZh ? "请至少为一个档位填写止盈价或止损价。" : "Enter at least one TP or SL price.",
        )
      }
      return
    }
    const tickUnits = target.market.priceTickUnits ?? ""
    const quoteScale = assetScales[quoteAsset] ?? ""
    if (!tickUnits || !quoteScale) {
      setError(isZh ? "合约精度数据尚未就绪，请稍后重试。" : "Contract precision unavailable.")
      return
    }

    type ValidatedTier = {
      draft: TierDraft
      qty: number
      tpTicks: string
      slTicks: string
      unchanged: boolean
    }
    const validated: ValidatedTier[] = []
    let sumQty = 0

    for (let i = 0; i < activeTiers.length; i++) {
      const tier = activeTiers[i]
      if (!tier) continue
      const label = isZh ? `档位 ${i + 1}` : `Tier ${i + 1}`
      const qty = Math.trunc(Number(tier.qtySteps))
      if (!Number.isFinite(qty) || qty <= 0) {
        setError(isZh ? `${label} 数量必须大于 0。` : `${label} quantity must be positive.`)
        return
      }
      sumQty += qty
      let tpTicks = "0"
      let slTicks = "0"
      if (tier.tpPrice.trim() !== "") {
        const tpNum = Number(tier.tpPrice)
        if (!Number.isFinite(tpNum) || tpNum <= 0) {
          setError(isZh ? `${label} 止盈价格无效。` : `${label} take-profit price is invalid.`)
          return
        }
        if (refPrice > 0 && (target.isLong ? tpNum <= refPrice : tpNum >= refPrice)) {
          setError(
            isZh
              ? `${label}：${target.isLong ? "多单止盈价须高于标记价" : "空单止盈价须低于标记价"}。`
              : `${label}: TP must be ${target.isLong ? "above" : "below"} mark price.`,
          )
          return
        }
        try {
          tpTicks = decimalToStepUnits(tier.tpPrice.trim(), tickUnits, quoteScale)
        } catch {
          setError(isZh ? `${label} 止盈价不符合最小变动价位。` : `${label} TP tick invalid.`)
          return
        }
      }
      if (tier.slPrice.trim() !== "") {
        const slNum = Number(tier.slPrice)
        if (!Number.isFinite(slNum) || slNum <= 0) {
          setError(isZh ? `${label} 止损价格无效。` : `${label} stop-loss price is invalid.`)
          return
        }
        if (refPrice > 0 && (target.isLong ? slNum >= refPrice : slNum <= refPrice)) {
          setError(
            isZh
              ? `${label}：${target.isLong ? "多单止损价须低于标记价" : "空单止损价须高于标记价"}。`
              : `${label}: SL must be ${target.isLong ? "below" : "above"} mark price.`,
          )
          return
        }
        try {
          slTicks = decimalToStepUnits(tier.slPrice.trim(), tickUnits, quoteScale)
        } catch {
          setError(isZh ? `${label} 止损价不符合最小变动价位。` : `${label} SL tick invalid.`)
          return
        }
      }
      if (tpTicks !== "0" && slTicks !== "0") {
        const tpBig = BigInt(tpTicks)
        const slBig = BigInt(slTicks)
        if (target.isLong ? tpBig <= slBig : tpBig >= slBig) {
          setError(
            isZh
              ? `${label} 止盈价与止损价方向冲突。`
              : `${label} TP and SL prices are in the wrong order.`,
          )
          return
        }
      }
      const unchanged =
        tier.existingIds.length > 0 &&
        tier.tpPrice.trim() === tier.initialTp &&
        tier.slPrice.trim() === tier.initialSl &&
        String(qty) === tier.initialQty &&
        priceSource === tier.initialSource
      validated.push({ draft: tier, qty, tpTicks, slTicks, unchanged })
    }

    if (sumQty > totalQtySteps) {
      setError(
        isZh
          ? `各档位合计数量（${sumQty}）超出当前持仓（${totalQtySteps}）。`
          : `Total tier quantity (${sumQty}) exceeds position size (${totalQtySteps}).`,
      )
      return
    }

    setBusy("save")
    setError("")
    try {
      // Determine which existing triggers to keep vs cancel
      const keptTriggerIds = new Set<string>()
      for (const item of validated) {
        if (item.unchanged) {
          for (const id of item.draft.existingIds) keptTriggerIds.add(id)
        }
      }
      // Cancel all removed or modified triggers first to free position close capacity
      for (const existing of target.triggers) {
        const idStr = String(existing.triggerOrderId)
        if (!keptTriggerIds.has(idStr)) {
          await cancelTriggerOrder(
            userId,
            existing.triggerOrderId,
            productLine,
            target.instrumentId,
          )
        }
      }

      const closeSide = target.isLong ? "SELL" : "BUY"
      for (const item of validated) {
        if (item.unchanged) continue
        const rid = crypto.randomUUID().replace(/-/g, "").slice(0, 12)
        const baseLeg = {
          userId: Number(userId),
          instrumentId: target.instrumentId,
          side: closeSide,
          priceSource,
          orderType: "MARKET",
          timeInForce: "IOC",
          priceTicks: 0,
          quantitySteps: item.qty,
          marginMode: target.marginMode,
          positionSide: target.positionSide || "NET",
          reduceOnly: true,
          postOnly: false,
        }
        if (item.tpTicks !== "0" && item.slTicks !== "0") {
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
                  triggerPriceTicks: Number(item.tpTicks),
                },
                {
                  ...baseLeg,
                  clientTriggerOrderId: `pos-sl-${rid}`,
                  ocoGroupId,
                  triggerType: "STOP_LOSS",
                  triggerPriceTicks: Number(item.slTicks),
                },
              ],
            },
            productLine,
          )
        } else if (item.tpTicks !== "0") {
          await placeTriggerOrder(
            {
              ...baseLeg,
              clientTriggerOrderId: `pos-tp-${rid}`,
              triggerType: "TAKE_PROFIT",
              triggerPriceTicks: Number(item.tpTicks),
            },
            productLine,
          )
        } else {
          await placeTriggerOrder(
            {
              ...baseLeg,
              clientTriggerOrderId: `pos-sl-${rid}`,
              triggerType: "STOP_LOSS",
              triggerPriceTicks: Number(item.slTicks),
            },
            productLine,
          )
        }
      }
      onNotice(isZh ? "仓位止盈止损档位已更新。" : "Position TP/SL tiers updated.", false)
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
          <div className="pos-tpsl-alloc">
            <div className="pos-tpsl-alloc-head">
              <span>{isZh ? "仓位分配进度" : "Position allocation"}</span>
              <strong className={`mono${overAllocated ? " is-over" : ""}`}>
                {allocatedQty} / {totalQtySteps} {t("Contracts")}
              </strong>
            </div>
            <div className="pos-tpsl-alloc-track">
              <div
                className={`pos-tpsl-alloc-fill${overAllocated ? " is-over" : ""}`}
                style={{ width: `${allocationPct}%` }}
              />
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

        <div className="pos-tpsl-tiers">
          {tiers.map((tier, index) => {
            const tpEst = estimatePnl(tier.tpPrice, tier.qtySteps)
            const slEst = estimatePnl(tier.slPrice, tier.qtySteps)
            return (
              <div className="pos-tpsl-tier-card" key={tier.id}>
                <div className="pos-tpsl-tier-head">
                  <span className="pos-tpsl-tier-badge">
                    {isZh ? `档位 ${index + 1}` : `Tier ${index + 1}`}
                  </span>
                  <div className="pos-tpsl-tier-qty-wrap">
                    <span className="pos-tpsl-tier-qty-label">{t("Quantity")}</span>
                    <div className="number-input pos-tpsl-input pos-tpsl-qty-input">
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={`${isZh ? "档位数量" : "Tier quantity"} ${index + 1}`}
                        disabled={Boolean(busy)}
                        value={tier.qtySteps}
                        onChange={(e) =>
                          updateTier(tier.id, { qtySteps: e.target.value.replace(/[^\d]/g, "") })
                        }
                        placeholder="0"
                      />
                      <span>{t("Contracts")}</span>
                    </div>
                    <div className="pos-tpsl-qty-chips">
                      {[25, 50, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() => {
                            const val = Math.max(1, Math.round((totalQtySteps * pct) / 100))
                            updateTier(tier.id, { qtySteps: String(val) })
                          }}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="pos-tpsl-remove-btn"
                    aria-label={isZh ? "删除档位" : "Remove tier"}
                    disabled={Boolean(busy)}
                    onClick={() => removeTier(tier.id)}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>

                <div className="pos-tpsl-tier-prices">
                  <div className="pos-tpsl-tier-col">
                    <label className="is-tp" htmlFor={`${tier.id}-tp`}>
                      {t("Take profit (TP)")}
                    </label>
                    <div className="number-input pos-tpsl-input">
                      <input
                        id={`${tier.id}-tp`}
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        disabled={Boolean(busy)}
                        value={tier.tpPrice}
                        onChange={(e) => updateTier(tier.id, { tpPrice: e.target.value })}
                        placeholder={t("TP Price")}
                      />
                      <span>{quoteAsset}</span>
                    </div>
                    <div className="pos-tpsl-est">
                      {tpEst ? (
                        <span className={tpEst.pnl >= 0 ? "is-tp mono" : "is-sl mono"}>
                          {tpEst.pnl >= 0 ? "+" : ""}
                          {formatPrice(tpEst.pnl, 2)} ({tpEst.pct >= 0 ? "+" : ""}
                          {tpEst.pct.toFixed(1)}%)
                        </span>
                      ) : (
                        <span>&nbsp;</span>
                      )}
                    </div>
                  </div>

                  <div className="pos-tpsl-tier-col">
                    <label className="is-sl" htmlFor={`${tier.id}-sl`}>
                      {t("Stop loss (SL)")}
                    </label>
                    <div className="number-input pos-tpsl-input">
                      <input
                        id={`${tier.id}-sl`}
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        disabled={Boolean(busy)}
                        value={tier.slPrice}
                        onChange={(e) => updateTier(tier.id, { slPrice: e.target.value })}
                        placeholder={t("SL Price")}
                      />
                      <span>{quoteAsset}</span>
                    </div>
                    <div className="pos-tpsl-est">
                      {slEst ? (
                        <span className={slEst.pnl >= 0 ? "is-tp mono" : "is-sl mono"}>
                          {slEst.pnl >= 0 ? "+" : ""}
                          {formatPrice(slEst.pnl, 2)} ({slEst.pct >= 0 ? "+" : ""}
                          {slEst.pct.toFixed(1)}%)
                        </span>
                      ) : (
                        <span>&nbsp;</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        <button
          type="button"
          className="pos-tpsl-add-tier-btn"
          disabled={Boolean(busy) || tiers.length >= MAX_TIERS || remainingQty <= 0}
          onClick={addTier}
        >
          <Plus size={14} aria-hidden="true" />
          <span>
            {remainingQty > 0
              ? isZh
                ? `添加档位（剩余可配 ${remainingQty} 张）`
                : `Add tier (${remainingQty} remaining)`
              : isZh
                ? "仓位已全部分配"
                : "Full position allocated"}
          </span>
        </button>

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
            disabled={Boolean(busy) || overAllocated}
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
