import type { OptionReference } from "../../../api/optionQuote"
import type { Market, OrderSide } from "../../../types/domain"
import { isInPreExpiryCloseOnlyWindow } from "../tradingAvailability"

export interface OptionUnderlyingGroup {
  readonly baseAsset: string
  readonly quoteAsset: string
  readonly underlyingInstrumentId: string
  readonly count: number
  readonly spotPrice: number | null
}

export interface OptionExpiryGroup {
  readonly expiryKey: string
  readonly expiryMs: number
  readonly label: string
  readonly shortLabel: string
  readonly daysRemaining: number
  readonly cycleBadge: string
  readonly closeOnly: boolean
  readonly count: number
}

export interface OptionChainRow {
  readonly rowKey: string
  readonly expiryMs: number
  readonly expiryLabel: string
  readonly strikeUnits: string
  readonly strike: number
  readonly call: Market | null
  readonly put: Market | null
  readonly callQuote: OptionReference | null
  readonly putQuote: OptionReference | null
  readonly callItm: boolean
  readonly putItm: boolean
  readonly isAtmRow: boolean
  readonly showSpotDividerBefore: boolean
  readonly showExpiryHeaderBefore: boolean
}

export interface OptionOrderMetrics {
  readonly premiumTotal: number | null
  readonly estimatedFee: number | null
  readonly feeCapped125: boolean
  readonly sellerMarginEstimate: number | null
  readonly maxProfit: number | "UNLIMITED" | null
  readonly maxLoss: number | "UNLIMITED" | null
  readonly breakeven: number | null
  readonly breakevenDistancePct: number | null
  readonly annualYieldPct: number | null
}

export interface PayoffPoint {
  readonly spot: number
  readonly pnl: number
}

export function isInverseOption(market: Market | null | undefined): boolean {
  if (market?.productLine !== "OPTION") return false
  const settle = (market.settleAsset ?? market.quoteAsset).toUpperCase()
  return settle === market.baseAsset.toUpperCase() && settle !== market.quoteAsset.toUpperCase()
}

export function strikeFromUnits(
  strikeUnits: string | null | undefined,
  quoteScale: string | undefined,
): number | null {
  if (!strikeUnits || !/^\d+$/.test(strikeUnits)) return null
  const scale = Number(quoteScale ?? "100000000")
  if (!Number.isFinite(scale) || scale <= 0) return null
  const value = Number(strikeUnits) / scale
  return Number.isFinite(value) && value > 0 ? value : null
}

export function groupOptionUnderlyings(
  markets: readonly Market[],
  quotes: Readonly<Record<string, OptionReference>>,
  marketQuotes: Readonly<Record<string, number>>,
): OptionUnderlyingGroup[] {
  const map = new Map<string, OptionUnderlyingGroup>()
  for (const market of markets) {
    if (market.productLine !== "OPTION") continue
    const key = market.baseAsset
    const quote = quotes[market.instrumentId]
    const spot =
      quote?.underlyingIndexPrice ?? marketQuotes[market.underlyingInstrumentId ?? ""] ?? null
    const existing = map.get(key)
    if (!existing) {
      map.set(key, {
        baseAsset: market.baseAsset,
        quoteAsset: market.quoteAsset,
        underlyingInstrumentId: market.underlyingInstrumentId ?? "",
        count: 1,
        spotPrice: spot,
      })
    } else {
      map.set(key, {
        ...existing,
        count: existing.count + 1,
        spotPrice: existing.spotPrice ?? spot,
      })
    }
  }
  return [...map.values()].sort((a, b) => a.baseAsset.localeCompare(b.baseAsset))
}

export function formatExpiryDate(expiryMs: number): { label: string; shortLabel: string } {
  const d = new Date(expiryMs)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, "0")
  const day = String(d.getUTCDate()).padStart(2, "0")
  return {
    label: `${y}/${m}/${day}`,
    shortLabel: `${String(y).slice(2)}${m}${day}`,
  }
}

export function expiryCycleBadge(daysRemaining: number): string {
  if (daysRemaining <= 2) return "日"
  if (daysRemaining <= 10) return "周"
  if (daysRemaining <= 45) return "月"
  return "季"
}

export function formatCountdown(expiryMs: number, now: number): string {
  const diff = Math.max(0, expiryMs - now)
  const totalSeconds = Math.floor(diff / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (days > 0) return `${days}d ${hours}h ${minutes}m`
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`
  return `${minutes}m ${seconds}s`
}

export function groupOptionExpiries(
  markets: readonly Market[],
  baseAsset: string,
  now = Date.now(),
): OptionExpiryGroup[] {
  const map = new Map<string, { expiryMs: number; count: number; closeOnly: boolean }>()
  for (const market of markets) {
    if (market.productLine !== "OPTION" || market.baseAsset !== baseAsset) continue
    const ms = Date.parse(market.expiryTime ?? "")
    if (!Number.isFinite(ms)) continue
    const key = String(ms)
    const closeOnly = isInPreExpiryCloseOnlyWindow(market, now)
    const cur = map.get(key)
    if (!cur) {
      map.set(key, { expiryMs: ms, count: 1, closeOnly })
    } else {
      map.set(key, {
        expiryMs: ms,
        count: cur.count + 1,
        closeOnly: cur.closeOnly || closeOnly,
      })
    }
  }
  return [...map.entries()]
    .sort((a, b) => a[1].expiryMs - b[1].expiryMs)
    .map(([expiryKey, info]) => {
      const daysRemaining = Math.max(0, (info.expiryMs - now) / 86_400_000)
      const { label, shortLabel } = formatExpiryDate(info.expiryMs)
      return {
        expiryKey,
        expiryMs: info.expiryMs,
        label,
        shortLabel,
        daysRemaining,
        cycleBadge: expiryCycleBadge(daysRemaining),
        closeOnly: info.closeOnly,
        count: info.count,
      }
    })
}

export function buildOptionChainRows(params: {
  readonly markets: readonly Market[]
  readonly quotes: Readonly<Record<string, OptionReference>>
  readonly scales: Readonly<Record<string, string>>
  readonly baseAsset: string
  readonly expiryKey: string
  readonly spotPrice: number | null
  readonly strikeMin?: number | null
  readonly strikeMax?: number | null
  readonly aroundCount?: number | null
}): OptionChainRow[] {
  const {
    markets,
    quotes,
    scales,
    baseAsset,
    expiryKey,
    spotPrice,
    strikeMin,
    strikeMax,
    aroundCount,
  } = params
  const byStrike = new Map<
    string,
    { expiryMs: number; strike: number; call: Market | null; put: Market | null }
  >()
  for (const market of markets) {
    if (market.productLine !== "OPTION" || market.baseAsset !== baseAsset) continue
    const ms = Date.parse(market.expiryTime ?? "")
    if (expiryKey !== "ALL" && String(ms) !== expiryKey) continue
    const strike = strikeFromUnits(market.strikePriceUnits, scales[market.quoteAsset])
    if (strike == null) continue
    if (strikeMin != null && strike < strikeMin) continue
    if (strikeMax != null && strike > strikeMax) continue
    const key = `${expiryKey === "ALL" ? ms : 0}:${market.strikePriceUnits}`
    const row = byStrike.get(key) ?? {
      expiryMs: Number.isFinite(ms) ? ms : 0,
      strike,
      call: null,
      put: null,
    }
    if (market.optionType === "CALL" && !row.call) row.call = market
    if (market.optionType === "PUT" && !row.put) row.put = market
    byStrike.set(key, row)
  }

  let sorted = [...byStrike.entries()].sort((a, b) =>
    a[1].expiryMs !== b[1].expiryMs ? a[1].expiryMs - b[1].expiryMs : a[1].strike - b[1].strike,
  )

  // Find ATM index closest to spotPrice
  let atmIndex = -1
  if (spotPrice != null && sorted.length > 0) {
    let bestDist = Number.POSITIVE_INFINITY
    sorted.forEach(([, item], idx) => {
      const dist = Math.abs(item.strike - spotPrice)
      if (dist < bestDist) {
        bestDist = dist
        atmIndex = idx
      }
    })
    if (aroundCount != null && aroundCount > 0 && sorted.length > aroundCount * 2) {
      const start = Math.max(0, atmIndex - aroundCount)
      const end = Math.min(sorted.length, start + aroundCount * 2)
      sorted = sorted.slice(start, end)
      atmIndex = atmIndex - start
    }
  }

  const distinctExpiries = new Set(sorted.map(([, item]) => item.expiryMs)).size
  const dividerPlacedForExpiry = new Set<number>()
  let lastExpiryMs = -1
  return sorted.map(([rowKey, item], idx) => {
    const callQuote = item.call ? (quotes[item.call.instrumentId] ?? null) : null
    const putQuote = item.put ? (quotes[item.put.instrumentId] ?? null) : null
    const refSpot =
      spotPrice ?? callQuote?.underlyingIndexPrice ?? putQuote?.underlyingIndexPrice ?? null
    const callItm = refSpot != null && item.strike < refSpot
    const putItm = refSpot != null && item.strike > refSpot
    const showExpiryHeaderBefore =
      expiryKey === "ALL" && distinctExpiries > 1 && item.expiryMs !== lastExpiryMs
    const isFirstInExpiry = item.expiryMs !== lastExpiryMs
    lastExpiryMs = item.expiryMs
    let showSpotDividerBefore = false
    if (
      !dividerPlacedForExpiry.has(item.expiryMs) &&
      refSpot != null &&
      item.strike >= refSpot &&
      !isFirstInExpiry
    ) {
      showSpotDividerBefore = true
      dividerPlacedForExpiry.add(item.expiryMs)
    }
    return {
      rowKey,
      expiryMs: item.expiryMs,
      expiryLabel: item.expiryMs > 0 ? formatExpiryDate(item.expiryMs).label : "",
      strikeUnits: item.call?.strikePriceUnits ?? item.put?.strikePriceUnits ?? String(item.strike),
      strike: item.strike,
      call: item.call,
      put: item.put,
      callQuote,
      putQuote,
      callItm,
      putItm,
      isAtmRow: idx === atmIndex,
      showSpotDividerBefore,
      showExpiryHeaderBefore,
    }
  })
}

export function computeBreakeven(
  optionType: "CALL" | "PUT" | undefined,
  strike: number | null,
  premium: number | null,
  inverse = false,
): number | null {
  if (!optionType || strike == null || premium == null || premium <= 0) return null
  if (inverse) {
    if (optionType === "CALL") {
      return premium < 1 ? strike / (1 - premium) : null
    }
    return strike / (1 + premium)
  }
  return optionType === "CALL" ? strike + premium : Math.max(0, strike - premium)
}

export function computeOptionOrderMetrics(params: {
  readonly optionType: string | null | undefined
  readonly side: OrderSide
  readonly strike: number | null
  readonly spot: number | null
  readonly price: number | null
  readonly quantity: number | null
  readonly takerFeeRatePpm: number
  readonly daysRemaining: number
  readonly inverse?: boolean
}): OptionOrderMetrics {
  const {
    optionType,
    side,
    strike,
    spot,
    price,
    quantity,
    takerFeeRatePpm,
    daysRemaining,
    inverse = false,
  } = params
  if (
    (optionType !== "CALL" && optionType !== "PUT") ||
    strike == null ||
    price == null ||
    price <= 0
  ) {
    return {
      premiumTotal: null,
      estimatedFee: null,
      feeCapped125: false,
      sellerMarginEstimate: null,
      maxProfit: null,
      maxLoss: null,
      breakeven: null,
      breakevenDistancePct: null,
      annualYieldPct: null,
    }
  }
  const qty = quantity != null && quantity > 0 ? quantity : 1
  const premiumTotal = price * qty
  const underlyingNotional = inverse ? qty : (spot ?? strike) * qty
  const rawFee = (underlyingNotional * Math.max(0, takerFeeRatePpm)) / 1_000_000
  const cap125 = premiumTotal * 0.125
  const feeCapped125 = rawFee > cap125 && cap125 > 0
  const estimatedFee = Math.min(rawFee, cap125)

  const breakeven = computeBreakeven(optionType, strike, price, inverse)
  const breakevenDistancePct =
    breakeven != null && spot != null && spot > 0 ? ((breakeven - spot) / spot) * 100 : null

  const refSpot = spot ?? strike
  let sellerMarginEstimate: number | null = null
  if (side === "SELL") {
    if (inverse) {
      const otmRatio =
        optionType === "CALL"
          ? Math.max(0, (strike - refSpot) / Math.max(1e-9, refSpot))
          : Math.max(0, (refSpot - strike) / Math.max(1e-9, refSpot))
      const rawCoinIm = Math.max(0.15 - otmRatio, 0.1) + price
      const cappedCoinIm =
        optionType === "CALL" ? Math.min(1.0, Math.max(price, rawCoinIm)) : rawCoinIm
      sellerMarginEstimate = cappedCoinIm * qty
    } else {
      const otm =
        optionType === "CALL" ? Math.max(0, strike - refSpot) : Math.max(0, refSpot - strike)
      const perUnitMarginRaw = Math.max(0.15 * refSpot - otm, 0.1 * refSpot) + price
      const perUnitMargin =
        optionType === "PUT" ? Math.min(strike, perUnitMarginRaw) : perUnitMarginRaw
      sellerMarginEstimate = perUnitMargin * qty
    }
  }

  const annualYieldPct =
    side === "SELL" && sellerMarginEstimate != null && sellerMarginEstimate > 0 && daysRemaining > 0
      ? (premiumTotal / sellerMarginEstimate) * (365 / Math.max(daysRemaining, 1 / 24)) * 100
      : null

  let maxProfit: number | "UNLIMITED" | null = null
  let maxLoss: number | "UNLIMITED" | null = null
  if (inverse) {
    if (side === "BUY") {
      maxLoss = premiumTotal + estimatedFee
      maxProfit =
        optionType === "CALL" ? Math.max(0, (1 - price) * qty - estimatedFee) : "UNLIMITED"
    } else {
      maxProfit = Math.max(0, premiumTotal - estimatedFee)
      maxLoss = optionType === "CALL" ? Math.max(0, (1 - price) * qty + estimatedFee) : "UNLIMITED"
    }
  } else if (side === "BUY") {
    maxLoss = premiumTotal + estimatedFee
    maxProfit =
      optionType === "CALL" ? "UNLIMITED" : Math.max(0, (strike - price) * qty - estimatedFee)
  } else {
    maxProfit = Math.max(0, premiumTotal - estimatedFee)
    maxLoss =
      optionType === "CALL" ? "UNLIMITED" : Math.max(0, (strike - price) * qty + estimatedFee)
  }

  return {
    premiumTotal,
    estimatedFee,
    feeCapped125,
    sellerMarginEstimate,
    maxProfit,
    maxLoss,
    breakeven,
    breakevenDistancePct,
    annualYieldPct,
  }
}

export function computePayoffCurve(params: {
  readonly optionType: "CALL" | "PUT"
  readonly side: OrderSide
  readonly strike: number
  readonly spot: number
  readonly price: number
  readonly quantity: number
  readonly points?: number
  readonly inverse?: boolean
}): PayoffPoint[] {
  const { optionType, side, strike, spot, price, quantity, points = 41, inverse = false } = params
  const center = spot > 0 ? spot : strike
  const span = Math.max(Math.abs(strike - center) * 1.6, center * 0.22)
  const minSpot = Math.max(inverse ? center * 0.05 : 0, center - span)
  const maxSpot = center + span
  const step = (maxSpot - minSpot) / Math.max(1, points - 1)
  const result: PayoffPoint[] = []
  for (let i = 0; i < points; i++) {
    const s = minSpot + step * i
    const intrinsicUsd = optionType === "CALL" ? Math.max(0, s - strike) : Math.max(0, strike - s)
    const intrinsic = inverse ? (s > 0 ? intrinsicUsd / s : 0) : intrinsicUsd
    const pnl = side === "BUY" ? (intrinsic - price) * quantity : (price - intrinsic) * quantity
    result.push({ spot: s, pnl })
  }
  return result
}
