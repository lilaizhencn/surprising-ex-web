import { memo, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { ApiOrderBook, ApiOrderBookLevel } from "../../api/types"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { Panel } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { formatPrice, priceDecimalsForStep } from "../../lib/format"
import { addDecimalQuantities, isPositiveDecimal } from "../../lib/units"
import { bookPriceMultipliers } from "./bookPriceSteps"
import { displayPrice } from "./tradeFormatting"

type Level = ApiOrderBookLevel
function text(row: Readonly<Record<string, unknown>> | null, key: string): string {
  const value = row?.[key]
  return typeof value === "string" || typeof value === "number" ? String(value) : ""
}
export const OrderBook = memo(function OrderBook({
  book,
  latestTrade,
  depth,
  precision,
  priceStep,
  pricePrecision = priceDecimalsForStep(priceStep),
  baseAsset,
  quoteAsset,
  dollar,
  onDepthChange,
  onPrecisionChange,
  onPriceSelect,
}: {
  readonly book: ApiOrderBook | null
  readonly latestTrade: Readonly<Record<string, unknown>> | null
  readonly depth: 10 | 20 | 50
  readonly precision: number
  readonly priceStep: number
  readonly pricePrecision?: number
  readonly baseAsset: string
  readonly quoteAsset: string
  readonly dollar: boolean
  readonly onPriceSelect?: (price: string) => void
  readonly onDepthChange: (depth: 10 | 20 | 50) => void
  readonly onPrecisionChange: (precision: number) => void
}) {
  const askSideRef = useRef<HTMLDivElement>(null)
  const askAway = useRef(false)
  const askGap = useRef(0)
  const prevTradePriceRef = useRef<number | null>(null)
  const [priceDirection, setPriceDirection] = useState<"up" | "down" | "flat">("flat")
  const [priceFlash, setPriceFlash] = useState<"up" | "down" | null>(null)

  const latestPriceRaw = text(latestTrade, "price")
  const latestSide = text(latestTrade, "side")

  useEffect(() => {
    const parsed = Number(latestPriceRaw)
    if (!Number.isFinite(parsed) || parsed <= 0) return
    const prev = prevTradePriceRef.current
    prevTradePriceRef.current = parsed
    let nextDir: "up" | "down" | "flat" =
      latestSide === "SELL" ? "down" : latestSide === "BUY" ? "up" : "flat"
    if (prev !== null && parsed !== prev) {
      nextDir = parsed > prev ? "up" : "down"
      setPriceDirection(nextDir)
      setPriceFlash(nextDir)
      const timer = window.setTimeout(() => setPriceFlash(null), 420)
      return () => window.clearTimeout(timer)
    }
    if (prev === null) {
      setPriceDirection(nextDir)
    }
    return undefined
  }, [latestPriceRaw, latestSide])
  const programmedTop = useRef<number | null>(null)
  const [hovered, setHovered] = useState<{
    readonly side: "ask" | "bid"
    readonly index: number
  } | null>(null)
  const withTotals = (levels: Level[]) => {
    let total = "0"
    return levels.slice(0, depth).map((level) => {
      total = addDecimalQuantities(
        total,
        String(Array.isArray(level) ? level[1] : level.quantitySteps),
      )
      return { level, total }
    })
  }
  const referencePrice = Number(levelPrice(book?.asks?.[0] ?? book?.bids?.[0] ?? ["0", "0"]))
  const priceMultipliers = bookPriceMultipliers(priceStep, referencePrice)
  const selectedPrecision = priceMultipliers.includes(precision) ? precision : 1
  const aggregatedPricePrecision = priceDecimalsForStep(priceStep * selectedPrecision, 0)
  const bids = withTotals(
    aggregateBookLevels(book?.bids ?? [], priceStep * selectedPrecision, "bid"),
  )
  const asks = withTotals(
    aggregateBookLevels(book?.asks ?? [], priceStep * selectedPrecision, "ask"),
  ).reverse()
  // Keep the bar scale stable while deltas update individual price levels.
  const scaleRef = useRef({ key: "", value: 0 })
  const scaleKey = `${baseAsset}/${quoteAsset}/${depth}/${precision}`
  if (scaleRef.current.key !== scaleKey) scaleRef.current = { key: scaleKey, value: 0 }
  const observedMaximum = Math.max(
    0,
    ...[...bids, ...asks].map(({ level }) => {
      const amount = Number(Array.isArray(level) ? level[1] : level.quantitySteps)
      return Number.isFinite(amount) ? amount : 0
    }),
  )
  if (scaleRef.current.value === 0 && observedMaximum > 0) scaleRef.current.value = observedMaximum
  const maxQuantity = scaleRef.current.value
  const placeAsk = (el: HTMLDivElement, top: number) => {
    if (Math.abs(el.scrollTop - top) <= 1) return
    programmedTop.current = top
    el.scrollTop = top
  }
  useLayoutEffect(() => {
    askAway.current = false
    askGap.current = 0
    const askSide = askSideRef.current
    if (askSide) placeAsk(askSide, askSide.scrollHeight)
  }, [depth, precision])
  const skipAskPin = useRef(false)
  const pinTimer = useRef(0)
  useLayoutEffect(() => {
    const askSide = askSideRef.current
    if (!askSide || skipAskPin.current || askAway.current) return
    placeAsk(askSide, Math.max(0, askSide.scrollHeight - askSide.clientHeight))
    askGap.current = 0
  })
  useEffect(
    () => () => {
      window.clearTimeout(pinTimer.current)
    },
    [],
  )
  const holdAskScroll = (el: HTMLDivElement) => {
    skipAskPin.current = true
    askAway.current = true
    revealScrollbar(el)
    window.clearTimeout(pinTimer.current)
    pinTimer.current = window.setTimeout(() => {
      skipAskPin.current = false
      if (askSideRef.current) rememberAsk(askSideRef.current)
    }, 160)
  }
  const scrollIdle = useRef(new Map<HTMLElement, number>())
  useEffect(
    () => () => {
      for (const timer of scrollIdle.current.values()) window.clearTimeout(timer)
    },
    [],
  )
  const dragging = useRef(false)
  useEffect(() => {
    const release = () => {
      dragging.current = false
    }
    window.addEventListener("pointerup", release)
    window.addEventListener("pointercancel", release)
    return () => {
      window.removeEventListener("pointerup", release)
      window.removeEventListener("pointercancel", release)
    }
  }, [])
  const revealScrollbar = (el: HTMLElement) => {
    el.classList.add("is-scrolling")
    const previous = scrollIdle.current.get(el)
    if (previous !== undefined) window.clearTimeout(previous)
    scrollIdle.current.set(
      el,
      window.setTimeout(() => {
        el.classList.remove("is-scrolling")
        scrollIdle.current.delete(el)
      }, 700),
    )
  }
  const noteUserScroll = (el: HTMLElement, target: EventTarget | null) => {
    if (target instanceof Element && target.closest("button")) return
    dragging.current = true
    revealScrollbar(el)
  }
  const rememberAsk = (el: HTMLDivElement) => {
    if (programmedTop.current !== null && Math.abs(el.scrollTop - programmedTop.current) <= 1) {
      programmedTop.current = null
      return
    }
    programmedTop.current = null
    const gap = Math.max(0, el.scrollHeight - el.clientHeight - el.scrollTop)
    askGap.current = gap
    askAway.current = gap > 2
  }
  return (
    <Panel dense className="order-book-panel">
      <div className="panel-heading book-toolbar">
        <div className="book-toolbar-field">
          <DropdownSelect
            aria-label={t("Price step")}
            leading={<span className="book-field-label">{t("Price step")}</span>}
            value={selectedPrecision}
            onChange={(event) => onPrecisionChange(Number(event.target.value))}
          >
            {priceMultipliers.map((multiple) => (
              <option key={multiple} value={multiple}>
                {priceStep > 0
                  ? formatPrice(priceStep * multiple, priceDecimalsForStep(priceStep * multiple, 0))
                  : "—"}
              </option>
            ))}
          </DropdownSelect>
        </div>
        <div className="book-toolbar-field">
          <DropdownSelect
            aria-label={t("Depth")}
            leading={<span className="book-field-label">{t("Depth")}</span>}
            value={depth}
            onChange={(event) => onDepthChange(Number(event.target.value) as 10 | 20 | 50)}
          >
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
          </DropdownSelect>
        </div>
      </div>
      <div className="order-book-sides">
        <section className="order-book-side" aria-label={t("Asks, high to low")}>
          <div className="order-book-columns">
            <span>
              {t("Price (")}
              {quoteAsset}
              {t(")")}
            </span>
            <span>
              {t("Quantity (")}
              {baseAsset}
              {t(")")}
            </span>
            <span>
              {t("Total (")}
              {baseAsset}
              {t(")")}
            </span>
          </div>
          <div
            ref={askSideRef}
            className="order-book-scroll order-book-asks"
            onWheel={(event) => holdAskScroll(event.currentTarget)}
            onPointerDown={(event) => noteUserScroll(event.currentTarget, event.target)}
            onScroll={(event) => {
              rememberAsk(event.currentTarget)
              if (dragging.current) revealScrollbar(event.currentTarget)
            }}
          >
            <div className="order-book-ask-spacer" aria-hidden="true" />
            <div className="order-book">
              {asks.map(({ level, total }, index) => (
                <LevelRow
                  key={`ask-${levelPrice(level)}`}
                  level={level}
                  total={total}
                  maxQuantity={maxQuantity}
                  tone="negative"
                  dollar={dollar}
                  pricePrecision={aggregatedPricePrecision}
                  onPriceSelect={onPriceSelect}
                  rangeHovered={hovered?.side === "ask" && index >= hovered.index}
                  rangeEdge={hovered?.side === "ask" && index === hovered.index ? "top" : undefined}
                  onHover={() => setHovered({ side: "ask", index })}
                  onLeave={() => setHovered((prev) => (prev?.side === "ask" ? null : prev))}
                />
              ))}
            </div>
          </div>
        </section>
        <div
          className="order-book-last-trade"
          aria-live="polite"
          data-direction={priceDirection}
          data-flash={priceFlash ?? undefined}
        >
          <div className="order-book-last-trade-main">
            <button
              type="button"
              className={`book-price-button ${
                priceDirection === "down" || (priceDirection === "flat" && latestSide === "SELL")
                  ? "negative"
                  : priceDirection === "up" || latestSide === "BUY"
                    ? "positive"
                    : "neutral"
              } mono`}
              disabled={!isPositiveDecimal(latestPriceRaw)}
              onClick={() => onPriceSelect?.(latestPriceRaw)}
              aria-label={t("Use last trade price")}
            >
              <span>{displayPrice(latestPriceRaw, dollar, pricePrecision)}</span>
              {priceDirection === "up" ? (
                <span className="order-book-last-trade-arrow" aria-hidden="true">
                  ↑
                </span>
              ) : priceDirection === "down" ? (
                <span className="order-book-last-trade-arrow" aria-hidden="true">
                  ↓
                </span>
              ) : null}
            </button>
          </div>
          <span className="order-book-last-trade-label">{t("Last trade")}</span>
        </div>
        <section className="order-book-side" aria-label={t("Bids, high to low")}>
          <div className="order-book-columns">
            <span>
              {t("Price (")}
              {quoteAsset}
              {t(")")}
            </span>
            <span>
              {t("Quantity (")}
              {baseAsset}
              {t(")")}
            </span>
            <span>
              {t("Total (")}
              {baseAsset}
              {t(")")}
            </span>
          </div>
          <div
            className="order-book-scroll"
            onWheel={(event) => revealScrollbar(event.currentTarget)}
            onPointerDown={(event) => noteUserScroll(event.currentTarget, event.target)}
            onScroll={(event) => {
              if (dragging.current) revealScrollbar(event.currentTarget)
            }}
          >
            <div className="order-book">
              {bids.map(({ level, total }, index) => (
                <LevelRow
                  key={`bid-${levelPrice(level)}`}
                  level={level}
                  total={total}
                  maxQuantity={maxQuantity}
                  tone="positive"
                  dollar={dollar}
                  pricePrecision={aggregatedPricePrecision}
                  onPriceSelect={onPriceSelect}
                  rangeHovered={hovered?.side === "bid" && index <= hovered.index}
                  rangeEdge={
                    hovered?.side === "bid" && index === hovered.index ? "bottom" : undefined
                  }
                  onHover={() => setHovered({ side: "bid", index })}
                  onLeave={() => setHovered((prev) => (prev?.side === "bid" ? null : prev))}
                />
              ))}
            </div>
          </div>
        </section>
      </div>
    </Panel>
  )
})

function aggregateBookLevels(
  levels: readonly Level[],
  priceStep: number,
  side: "bid" | "ask",
): Level[] {
  const sorted = [...levels].sort((left, right) =>
    side === "bid" ? levelPrice(right) - levelPrice(left) : levelPrice(left) - levelPrice(right),
  )
  if (!Number.isFinite(priceStep) || priceStep <= 0) return sorted
  const buckets = new Map<string, string>()
  for (const level of sorted) {
    const price = levelPrice(level)
    const quantity = String(Array.isArray(level) ? level[1] : level.quantitySteps)
    if (!Number.isFinite(price) || !Number.isFinite(Number(quantity))) continue
    const bucket =
      side === "bid"
        ? Math.floor((price + priceStep * 1e-9) / priceStep)
        : Math.ceil((price - priceStep * 1e-9) / priceStep)
    const key = String(Number((bucket * priceStep).toFixed(priceDecimalsForStep(priceStep))))
    buckets.set(key, addDecimalQuantities(buckets.get(key) ?? "0", quantity))
  }
  return [...buckets].map(([price, quantity]) => [price, String(quantity)] as Level)
}

function LevelRow({
  level,
  total,
  maxQuantity,
  tone,
  dollar,
  pricePrecision,
  onPriceSelect,
  rangeHovered = false,
  rangeEdge,
  onHover,
  onLeave,
}: {
  readonly level: Level
  readonly total: string
  readonly maxQuantity: number
  readonly tone: "positive" | "negative"
  readonly onPriceSelect?: ((price: string) => void) | undefined
  readonly pricePrecision: number
  readonly dollar: boolean
  readonly rangeHovered?: boolean
  readonly rangeEdge?: "top" | "bottom" | undefined
  readonly onHover?: () => void
  readonly onLeave?: () => void
}) {
  const price = Array.isArray(level) ? String(level[0]) : String(level.priceTicks)
  const amount = Array.isArray(level) ? String(level[1]) : String(level.quantitySteps)
  const quantity = Number(amount)
  const fill =
    maxQuantity > 0 && Number.isFinite(quantity)
      ? Math.max(0, Math.min(1, quantity / maxQuantity))
      : 0
  return (
    <button
      type="button"
      className="order-book-row"
      data-tone={tone}
      data-range-hover={rangeHovered ? "true" : undefined}
      data-range-edge={rangeEdge}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      onClick={() => onPriceSelect?.(price)}
      aria-label={`${t("Use price")} ${price}`}
    >
      <span
        className={`order-book-depth-fill ${tone}`}
        aria-hidden="true"
        style={{ transform: `scaleX(${fill})` }}
      />
      <span className={`book-price-button ${tone} mono`}>
        {displayPrice(price, dollar, pricePrecision)}
      </span>
      <span className="mono" title={amount}>
        {amount}
      </span>
      <span className="mono" title={total}>
        {total}
      </span>
    </button>
  )
}

function levelPrice(level: Level): number {
  return Number(Array.isArray(level) ? level[0] : level.priceTicks)
}
