import { describe, expect, it } from "vitest"
import type { Market } from "../../../types/domain"
import {
  buildOptionChainRows,
  computeBreakeven,
  computeOptionOrderMetrics,
  computePayoffCurve,
  groupOptionExpiries,
  groupOptionUnderlyings,
  isInverseOption,
} from "./optionChainModel"

const mkOption = (overrides: Partial<Market>): Market =>
  ({
    instrumentId: "2001",
    symbol: "BTC-270129-50000-C",
    productLine: "OPTION",
    baseAsset: "BTC",
    quoteAsset: "USDT",
    settleAsset: "USDT",
    price: null,
    change24h: null,
    volume24h: null,
    quoteVolume24h: null,
    high24h: null,
    low24h: null,
    pricePrecision: 1,
    quantityPrecision: 2,
    priceTickUnits: "10000000",
    quantityStepUnits: "1000000",
    strikePriceUnits: "5000000000000",
    optionType: "CALL",
    expiryTime: "2027-01-29T08:00:00Z",
    underlyingInstrumentId: "1001",
    underlyingProductLine: "SPOT",
    status: "TRADING",
    takerFeeRatePpm: 300,
    makerFeeRatePpm: 200,
    ...overrides,
  }) as Market

describe("optionChainModel", () => {
  const scales = { USDT: "100000000", BTC: "100000000" }

  it("groups underlyings and expiries cleanly", () => {
    const markets = [
      mkOption({
        instrumentId: "2001",
        baseAsset: "BTC",
        strikePriceUnits: "5000000000000",
        optionType: "CALL",
      }),
      mkOption({
        instrumentId: "2002",
        baseAsset: "BTC",
        strikePriceUnits: "5000000000000",
        optionType: "PUT",
      }),
      mkOption({
        instrumentId: "2005",
        baseAsset: "ETH",
        strikePriceUnits: "160000000000",
        optionType: "CALL",
      }),
    ]
    const underlyings = groupOptionUnderlyings(markets, {}, { "1001": 48500 })
    expect(underlyings.map((u) => u.baseAsset)).toEqual(["BTC", "ETH"])
    expect(underlyings[0]?.spotPrice).toBe(48500)

    const expiries = groupOptionExpiries(markets, "BTC", Date.parse("2026-12-29T08:00:00Z"))
    expect(expiries).toHaveLength(1)
    expect(expiries[0]?.label).toBe("2027/01/29")
    expect(expiries[0]?.cycleBadge).toBe("月")
    expect(expiries[0]?.closeOnly).toBe(false)
  })

  it("builds sorted T-Quote rows with ITM/OTM flags and ATM spot divider", () => {
    const markets = [
      mkOption({ instrumentId: "2003", strikePriceUnits: "4800000000000", optionType: "CALL" }),
      mkOption({ instrumentId: "2004", strikePriceUnits: "4800000000000", optionType: "PUT" }),
      mkOption({ instrumentId: "2001", strikePriceUnits: "5000000000000", optionType: "CALL" }),
      mkOption({ instrumentId: "2002", strikePriceUnits: "5000000000000", optionType: "PUT" }),
    ]
    const rows = buildOptionChainRows({
      markets,
      quotes: {},
      scales,
      baseAsset: "BTC",
      expiryKey: "ALL",
      spotPrice: 48500,
    })
    expect(rows).toHaveLength(2)
    expect(rows[0]?.strike).toBe(48000)
    expect(rows[0]?.callItm).toBe(true)
    expect(rows[0]?.putItm).toBe(false)
    expect(rows[0]?.isAtmRow).toBe(true)
    expect(rows[1]?.strike).toBe(50000)
    expect(rows[1]?.callItm).toBe(false)
    expect(rows[1]?.putItm).toBe(true)
    expect(rows[1]?.showSpotDividerBefore).toBe(true)
  })

  it("computes breakeven, 12.5% fee cap, seller margin cap, and payoff curve", () => {
    expect(computeBreakeven("CALL", 50000, 1200)).toBe(51200)
    expect(computeBreakeven("PUT", 48000, 900)).toBe(47100)

    // Deep OTM option: 300ppm of 50,000 = 15 > 12.5% of 50 = 6.25 -> triggers 12.5% cap!
    const capped = computeOptionOrderMetrics({
      optionType: "CALL",
      side: "BUY",
      strike: 50000,
      spot: 48500,
      price: 50,
      quantity: 1,
      takerFeeRatePpm: 300,
      daysRemaining: 30,
    })
    expect(capped.feeCapped125).toBe(true)
    expect(capped.estimatedFee).toBeCloseTo(6.25, 4)
    expect(capped.maxProfit).toBe("UNLIMITED")
    expect(capped.maxLoss).toBeCloseTo(56.25, 4)

    // Short Put margin is capped at strike price
    const shortPut = computeOptionOrderMetrics({
      optionType: "PUT",
      side: "SELL",
      strike: 500,
      spot: 48500,
      price: 20,
      quantity: 1,
      takerFeeRatePpm: 300,
      daysRemaining: 30,
    })
    expect(shortPut.sellerMarginEstimate).toBeLessThanOrEqual(500)

    const curve = computePayoffCurve({
      optionType: "CALL",
      side: "BUY",
      strike: 50000,
      spot: 48500,
      price: 1000,
      quantity: 2,
      points: 11,
    })
    expect(curve).toHaveLength(11)
    expect(curve[0]?.pnl).toBeCloseTo(-2000, 4)
  })

  it("supports inverse coin-margined options (breakeven, 1-coin call cap, coin payoff)", () => {
    const invCall = mkOption({
      instrumentId: "3001",
      symbol: "BTC-USD-270129-50000-C",
      quoteAsset: "USD",
      settleAsset: "BTC",
    })
    expect(isInverseOption(invCall)).toBe(true)
    expect(isInverseOption(mkOption({}))).toBe(false)

    // Inverse Call breakeven: K / (1 - p) = 50000 / 0.9 = 55555.56
    expect(computeBreakeven("CALL", 50000, 0.1, true)).toBeCloseTo(55555.555, 2)
    // Inverse Put breakeven: K / (1 + p) = 50000 / 1.1 = 45454.55
    expect(computeBreakeven("PUT", 50000, 0.1, true)).toBeCloseTo(45454.545, 2)

    const shortInvCall = computeOptionOrderMetrics({
      optionType: "CALL",
      side: "SELL",
      strike: 10000,
      spot: 50000,
      price: 0.95,
      quantity: 1,
      takerFeeRatePpm: 300,
      daysRemaining: 30,
      inverse: true,
    })
    expect(shortInvCall.sellerMarginEstimate).toBeLessThanOrEqual(1.0)
    expect(shortInvCall.maxLoss).not.toBe("UNLIMITED")

    const invCurve = computePayoffCurve({
      optionType: "CALL",
      side: "BUY",
      strike: 50000,
      spot: 50000,
      price: 0.05,
      quantity: 1,
      points: 11,
      inverse: true,
    })
    expect(invCurve[0]?.pnl).toBeCloseTo(-0.05, 4)
  })
})
