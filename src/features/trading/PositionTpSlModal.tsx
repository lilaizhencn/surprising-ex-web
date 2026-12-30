import { Plus, Trash2 } from "lucide-react"
import { useMemo, useState } from "react"
import { cancelTriggerOrder, placeTriggerOrder } from "../../api/endpoints"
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

type LegDraft = {
  readonly id: string
  readonly existingId: string | null
  readonly initialPrice: string
  readonly initialQty: string
  readonly initialSource: "MARK" | "LAST" | "INDEX"
  price: string
  qtySteps: string
}

const MAX_TIERS_PER_TYPE = 5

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

function buildInitialLegs(
  triggers: readonly ApiTriggerOrder[],
  type: "TAKE_PROFIT" | "STOP_LOSS",
  totalQtySteps: number,
  market: Market,
  assetScales: Readonly<Record<string, string>>,
): LegDraft[] {
  const matched = triggers.filter((row) => row.triggerType === type)
  return matched.map((row, idx) => {
    const dec = ticksToEditableDecimal(row.triggerPriceTicks, market, assetScales)
    const qty = String(Math.max(1, Math.abs(Number(row.quantitySteps ?? totalQtySteps))))
    const src = (row.priceSource as "MARK" | "LAST" | "INDEX" | undefined) ?? "MARK"
    return {
      id: `${type.toLowerCase()}-existing-${idx}-${row.triggerOrderId}`,
      existingId: String(row.triggerOrderId),
      initialPrice: dec,
      initialQty: qty,
      initialSource: src,
      price: dec,
      qtySteps: qty,
    }
  })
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

  const [tpLegs, setTpLegs] = useState<LegDraft[]>(() => {
    const existing = buildInitialLegs(
      target.triggers,
      "TAKE_PROFIT",
      totalQtySteps,
      target.market,
      assetScales,
    )
    if (existing.length > 0 || target.triggers.length > 0) return existing
    return [
      {
        id: "tp-init-1",
        existingId: null,
        initialPrice: "",
        initialQty: "",
        initialSource: "MARK",
        price: "",
        qtySteps: String(totalQtySteps),
      },
    ]
  })
  const [slLegs, setSlLegs] = useState<LegDraft[]>(() => {
    const existing = buildInitialLegs(
      target.triggers,
      "STOP_LOSS",
      totalQtySteps,
      target.market,
      assetScales,
    )
    if (existing.length > 0 || target.triggers.length > 0) return existing
    return [
      {
        id: "sl-init-1",
        existingId: null,
        initialPrice: "",
        initialQty: "",
        initialSource: "MARK",
        price: "",
        qtySteps: String(totalQtySteps),
      },
    ]
  })
  const [priceSource, setPriceSource] = useState<"MARK" | "LAST" | "INDEX">(
    () => (target.triggers[0]?.priceSource as "MARK" | "LAST" | "INDEX" | undefined) ?? "MARK",
  )
  const [busy, setBusy] = useState<"" | "save" | "cancel-all">("")
  const [error, setError] = useState("")

  const refPrice = target.markPrice ?? target.entryPrice ?? 0
  const quoteAsset = target.market.quoteAsset

  const sumAllocated = (legs: readonly LegDraft[]) =>
    legs.reduce((sum, leg) => {
      if (leg.price.trim() === "" && legs.length === 1 && !leg.existingId) return sum
      const n = Math.trunc(Number(leg.qtySteps))
      return sum + (Number.isFinite(n) && n > 0 ? n : 0)
    }, 0)

  const tpAllocated = useMemo(() => sumAllocated(tpLegs), [tpLegs])
  const slAllocated = useMemo(() => sumAllocated(slLegs), [slLegs])
  const tpRemaining = Math.max(0, totalQtySteps - tpAllocated)
  const slRemaining = Math.max(0, totalQtySteps - slAllocated)
  const tpOver = tpAllocated > totalQtySteps
  const slOver = slAllocated > totalQtySteps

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

  const addLeg = (kind: "TP" | "SL") => {
    const current = kind === "TP" ? tpLegs : slLegs
    const rem = kind === "TP" ? tpRemaining : slRemaining
    if (current.length >= MAX_TIERS_PER_TYPE || rem <= 0) return
    const next: LegDraft = {
      id: `${kind.toLowerCase()}-new-${Date.now()}-${current.length}`,
      existingId: null,
      initialPrice: "",
      initialQty: "",
      initialSource: priceSource,
      price: "",
      qtySteps: String(rem),
    }
    if (kind === "TP") setTpLegs((prev) => [...prev, next])
    else setSlLegs((prev) => [...prev, next])
    setError("")
  }

  const updateLeg = (
    kind: "TP" | "SL",
    id: string,
    patch: Partial<Pick<LegDraft, "price" | "qtySteps">>,
  ) => {
    const setter = kind === "TP" ? setTpLegs : setSlLegs
    setter((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)))
    setError("")
  }

  const removeLeg = (kind: "TP" | "SL", id: string) => {
    const setter = kind === "TP" ? setTpLegs : setSlLegs
    setter((prev) => prev.filter((row) => row.id !== id))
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
    const tickUnits = target.market.priceTickUnits ?? ""
    const quoteScale = assetScales[quoteAsset] ?? ""
    if (!tickUnits || !quoteScale) {
      setError(isZh ? "合约精度数据尚未就绪，请稍后重试。" : "Contract precision unavailable.")
      return
    }

    type ValidatedLeg = {
      draft: LegDraft
      triggerType: "TAKE_PROFIT" | "STOP_LOSS"
      qty: number
      priceTicks: string
      unchanged: boolean
    }
    const validateGroup = (
      legs: readonly LegDraft[],
      triggerType: "TAKE_PROFIT" | "STOP_LOSS",
    ): ValidatedLeg[] | null => {
      const active = legs.filter((row) => row.price.trim() !== "")
      if (active.length > MAX_TIERS_PER_TYPE) {
        setError(
          isZh
            ? `${triggerType === "TAKE_PROFIT" ? "止盈" : "止损"}最多支持 ${MAX_TIERS_PER_TYPE} 个档位。`
            : `At most ${MAX_TIERS_PER_TYPE} tiers are allowed per side.`,
        )
        return null
      }
      const out: ValidatedLeg[] = []
      let sumQty = 0
      const isTp = triggerType === "TAKE_PROFIT"
      for (let i = 0; i < active.length; i++) {
        const leg = active[i]
        if (!leg) continue
        const label = isZh
          ? `${isTp ? "止盈" : "止损"}档位 ${i + 1}`
          : `${isTp ? "TP" : "SL"} Tier ${i + 1}`
        const qty = Math.trunc(Number(leg.qtySteps))
        if (!Number.isFinite(qty) || qty <= 0) {
          setError(isZh ? `${label} 数量须大于 0。` : `${label} quantity must be positive.`)
          return null
        }
        sumQty += qty
        const priceNum = Number(leg.price)
        if (!Number.isFinite(priceNum) || priceNum <= 0) {
          setError(isZh ? `${label} 触发价无效。` : `${label} price is invalid.`)
          return null
        }
        if (refPrice > 0) {
          const invalidDir = isTp
            ? target.isLong
              ? priceNum <= refPrice
              : priceNum >= refPrice
            : target.isLong
              ? priceNum >= refPrice
              : priceNum <= refPrice
          if (invalidDir) {
            setError(
              isZh
                ? `${label}：${
                    isTp
                      ? target.isLong
                        ? "多单止盈价须高于标记价"
                        : "空单止盈价须低于标记价"
                      : target.isLong
                        ? "多单止损价须低于标记价"
                        : "空单止损价须高于标记价"
                  }。`
                : `${label} price direction conflicts with current mark price.`,
            )
            return null
          }
        }
        let priceTicks = "0"
        try {
          priceTicks = decimalToStepUnits(leg.price.trim(), tickUnits, quoteScale)
        } catch {
          setError(isZh ? `${label} 不符合最小变动价位。` : `${label} tick size invalid.`)
          return null
        }
        const unchanged =
          leg.existingId !== null &&
          leg.price.trim() === leg.initialPrice &&
          String(qty) === leg.initialQty &&
          priceSource === leg.initialSource
        out.push({ draft: leg, triggerType, qty, priceTicks, unchanged })
      }
      if (sumQty > totalQtySteps) {
        setError(
          isZh
            ? `${isTp ? "止盈" : "止损"}总数量（${sumQty}）超出当前持仓（${totalQtySteps}）。`
            : `Total ${isTp ? "TP" : "SL"} quantity (${sumQty}) exceeds position size (${totalQtySteps}).`,
        )
        return null
      }
      return out
    }

    const validatedTp = validateGroup(tpLegs, "TAKE_PROFIT")
    if (!validatedTp) return
    const validatedSl = validateGroup(slLegs, "STOP_LOSS")
    if (!validatedSl) return

    const allValidated = [...validatedTp, ...validatedSl]
    if (allValidated.length === 0) {
      if (target.triggers.length > 0) {
        await handleCancelAll()
      } else {
        setError(isZh ? "请至少设置一个止盈或止损档位。" : "Add at least one TP or SL tier.")
      }
      return
    }

    setBusy("save")
    setError("")
    try {
      const keptIds = new Set<string>()
      for (const item of allValidated) {
        if (item.unchanged && item.draft.existingId) keptIds.add(item.draft.existingId)
      }
      for (const existing of target.triggers) {
        const idStr = String(existing.triggerOrderId)
        if (!keptIds.has(idStr)) {
          await cancelTriggerOrder(
            userId,
            existing.triggerOrderId,
            productLine,
            target.instrumentId,
          )
        }
      }
      const closeSide = target.isLong ? "SELL" : "BUY"
      for (const item of allValidated) {
        if (item.unchanged) continue
        const rid = crypto.randomUUID().replace(/-/g, "").slice(0, 12)
        const prefix = item.triggerType === "TAKE_PROFIT" ? "pos-tp-" : "pos-sl-"
        await placeTriggerOrder(
          {
            userId: Number(userId),
            clientTriggerOrderId: `${prefix}${rid}`,
            instrumentId: target.instrumentId,
            side: closeSide,
            triggerType: item.triggerType,
            priceSource,
            triggerPriceTicks: Number(item.priceTicks),
            orderType: "MARKET",
            timeInForce: "IOC",
            priceTicks: 0,
            quantitySteps: item.qty,
            marginMode: target.marginMode,
            positionSide: target.positionSide || "NET",
            reduceOnly: true,
            postOnly: false,
          },
          productLine,
        )
      }
      onNotice(isZh ? "仓位多档止盈止损已更新。" : "Position TP/SL tiers updated.", false)
      onClose()
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : t("Request failed. Please try again later."),
      )
    } finally {
      setBusy("")
    }
  }

  const renderSection = (
    kind: "TP" | "SL",
    legs: readonly LegDraft[],
    allocated: number,
    remaining: number,
    over: boolean,
  ) => {
    const isTp = kind === "TP"
    return (
      <div className="pos-tpsl-group">
        <div className="pos-tpsl-group-head">
          <div className="pos-tpsl-group-title">
            <strong className={isTp ? "is-tp" : "is-sl"}>
              {isTp ? t("Take profit (TP)") : t("Stop loss (SL)")}
            </strong>
            <span className={`pos-tpsl-group-quota mono${over ? " is-over" : ""}`}>
              {allocated} / {totalQtySteps} {t("Contracts")} · {legs.length}/{MAX_TIERS_PER_TYPE}
            </span>
          </div>
          <button
            type="button"
            className="pos-tpsl-add-mini-btn"
            disabled={Boolean(busy) || legs.length >= MAX_TIERS_PER_TYPE || remaining <= 0}
            onClick={() => addLeg(kind)}
          >
            <Plus size={12} aria-hidden="true" />
            <span>{isZh ? "添加档位" : "Add tier"}</span>
          </button>
        </div>

        {legs.length > 0 ? (
          <div className="pos-tpsl-rows">
            {legs.map((leg, idx) => {
              const est = estimatePnl(leg.price, leg.qtySteps)
              return (
                <div className="pos-tpsl-row-card" key={leg.id}>
                  <div className="pos-tpsl-row-inputs">
                    <span className="pos-tpsl-row-idx">#{idx + 1}</span>
                    <div className="number-input pos-tpsl-input pos-tpsl-price-field">
                      <input
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label={`${isTp ? t("Take profit (TP)") : t("Stop loss (SL)")} ${idx + 1}`}
                        disabled={Boolean(busy)}
                        value={leg.price}
                        onChange={(e) => updateLeg(kind, leg.id, { price: e.target.value })}
                        placeholder={isTp ? t("TP Price") : t("SL Price")}
                      />
                      <span>{quoteAsset}</span>
                    </div>
                    <div className="number-input pos-tpsl-input pos-tpsl-qty-field">
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={`${t("Quantity")} ${idx + 1}`}
                        disabled={Boolean(busy)}
                        value={leg.qtySteps}
                        onChange={(e) =>
                          updateLeg(kind, leg.id, {
                            qtySteps: e.target.value.replace(/[^\d]/g, ""),
                          })
                        }
                        placeholder="0"
                      />
                      <span>{t("Contracts")}</span>
                    </div>
                    <button
                      type="button"
                      className="pos-tpsl-remove-btn"
                      aria-label={isZh ? "删除档位" : "Remove tier"}
                      disabled={Boolean(busy)}
                      onClick={() => removeLeg(kind, leg.id)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="pos-tpsl-row-meta">
                    <div className="pos-tpsl-qty-chips">
                      {[25, 50, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() => {
                            const val = Math.max(1, Math.round((totalQtySteps * pct) / 100))
                            updateLeg(kind, leg.id, { qtySteps: String(val) })
                          }}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                    <span
                      className={`pos-tpsl-est mono ${est ? (est.pnl >= 0 ? "is-tp" : "is-sl") : ""}`}
                    >
                      {est
                        ? `${est.pnl >= 0 ? "+" : ""}${formatPrice(est.pnl, 2)} ${quoteAsset} (${est.pct >= 0 ? "+" : ""}${est.pct.toFixed(1)}%)`
                        : "\u00A0"}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="pos-tpsl-empty-group">
            <span>{isZh ? "未设置" : "Not set"}</span>
          </div>
        )}
      </div>
    )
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

        <div className="pos-tpsl-groups-scroll">
          {renderSection("TP", tpLegs, tpAllocated, tpRemaining, tpOver)}
          {renderSection("SL", slLegs, slAllocated, slRemaining, slOver)}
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
            disabled={Boolean(busy) || tpOver || slOver}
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
