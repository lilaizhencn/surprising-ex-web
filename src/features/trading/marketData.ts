import type { ApiOrderBook, ApiOrderBookLevel } from "../../api/types"
import { stepUnitsToDecimal } from "../../lib/units"
import type { Candle, Market } from "../../types/domain"
import { marketQuantitySpec } from "./marketQuantity"

const CANDLE_PERIOD_MS: Readonly<Record<string, number>> = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
}

export function applyTradeToCandles(
  rows: readonly Candle[],
  period: string,
  price: number,
  tradeTime: string,
): readonly Candle[] {
  const interval = CANDLE_PERIOD_MS[period]
  const tradeMs = Date.parse(tradeTime)
  if (
    !interval ||
    rows.length === 0 ||
    !Number.isFinite(tradeMs) ||
    !Number.isFinite(price) ||
    price <= 0
  ) {
    return rows
  }
  const bucketMs = Math.floor(tradeMs / interval) * interval
  const bucketTime = new Date(bucketMs).toISOString()
  const live = rows.find((row) => row.time === bucketTime)
  if (live) {
    if (live.close === price && price <= live.high && price >= live.low) return rows
    return rows.map((row) =>
      row.time === bucketTime
        ? {
            ...row,
            high: Math.max(row.high, price),
            low: Math.min(row.low, price),
            close: price,
          }
        : row,
    )
  }
  const last = rows[rows.length - 1]
  if (!last || bucketMs <= Date.parse(last.time)) return rows
  return [
    ...rows,
    {
      time: bucketTime,
      open: last.close,
      high: Math.max(last.close, price),
      low: Math.min(last.close, price),
      close: price,
      volume: 0,
    },
  ].slice(-1500)
}

export function mergeCandleSnapshot(snapshot: Candle, live: Candle | undefined): Candle {
  // History can finish after a newer WebSocket aggregate. Both carry the server's
  // aggregation time; quantities from the trade tape never enter this cumulative volume.
  if (live?.updatedAt && snapshot.updatedAt) {
    const liveMs = Date.parse(live.updatedAt)
    const snapMs = Date.parse(snapshot.updatedAt)
    if (liveMs > snapMs || (liveMs === snapMs && live.volume > snapshot.volume)) return live
  }
  return snapshot
}

export function normalizeOrderBook(
  book: ApiOrderBook,
  market: Market,
  assetScales: Readonly<Record<string, string>>,
): ApiOrderBook {
  const priceScale = assetScales[market.quoteAsset]
  if (!priceScale) throw new Error(`Missing price scale for ${market.quoteAsset}`)
  const quantitySpec = marketQuantitySpec(market, assetScales)
  const normalizeLevel = (level: ApiOrderBookLevel): ApiOrderBookLevel => {
    if (Array.isArray(level) || !market.priceTickUnits || !market.quantityStepUnits) return level
    return {
      priceTicks: stepUnitsToDecimal(level.priceTicks, market.priceTickUnits, priceScale),
      quantitySteps: stepUnitsToDecimal(
        level.quantitySteps,
        quantitySpec.unitSize,
        quantitySpec.scale,
      ),
      orderCount: level.orderCount,
    }
  }
  return {
    ...book,
    bids: book.bids?.map(normalizeLevel),
    asks: book.asks?.map(normalizeLevel),
  }
}

export function normalizeTrade(
  trade: Readonly<Record<string, unknown>>,
  market: Market,
  assetScales: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const priceScale = assetScales[market.quoteAsset]
  if (!priceScale) throw new Error(`Missing price scale for ${market.quoteAsset}`)
  const price =
    trade["price"] ??
    trade["lastPrice"] ??
    (trade["priceTicks"] !== undefined && market.priceTickUnits
      ? stepUnitsToDecimal(String(trade["priceTicks"]), market.priceTickUnits, priceScale)
      : undefined)
  const quantitySpec = marketQuantitySpec(market, assetScales)
  const quantity =
    (trade["quantitySteps"] !== undefined && market.quantityStepUnits
      ? stepUnitsToDecimal(
          String(trade["quantitySteps"]),
          quantitySpec.unitSize,
          quantitySpec.scale,
        )
      : undefined) ??
    trade["quantity"] ??
    trade["qty"]
  return {
    ...trade,
    ...(price !== undefined ? { price } : {}),
    ...(quantity !== undefined ? { quantity } : {}),
  }
}

export function marketPriceFromRecord(
  row: Record<string, unknown>,
  market: Market,
  assetScales: Readonly<Record<string, string>>,
): number | null {
  for (const key of ["price", "lastPrice", "markPrice", "indexPrice"]) {
    const direct = numberValue(row, key)
    if (direct !== null && direct > 0) return direct
  }
  const ticks =
    row["priceTicks"] ?? row["lastPriceTicks"] ?? row["markPriceTicks"] ?? row["indexPriceTicks"]
  const priceScale = assetScales[market.quoteAsset]
  if (ticks === undefined || !market.priceTickUnits || !priceScale) return null
  try {
    const converted = Number(stepUnitsToDecimal(String(ticks), market.priceTickUnits, priceScale))
    return Number.isFinite(converted) && converted > 0 ? converted : null
  } catch {
    return null
  }
}

function numberValue(row: Record<string, unknown>, key: string): number | null {
  const value = row[key]
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
