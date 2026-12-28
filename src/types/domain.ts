export const PRODUCT_LINES = {
  spot: "SPOT",
  usdMPerpetual: "LINEAR_PERPETUAL",
  coinMPerpetual: "INVERSE_PERPETUAL",
  usdMDelivery: "LINEAR_DELIVERY",
  coinMDelivery: "INVERSE_DELIVERY",
  option: "OPTION",
} as const

export type ProductLine = (typeof PRODUCT_LINES)[keyof typeof PRODUCT_LINES]

export type Market = {
  readonly status?: string | undefined
  readonly symbol: string
  readonly instrumentId: string
  readonly changeId?: string | undefined
  readonly baseAsset: string
  readonly quoteAsset: string
  readonly settleAsset?: string
  readonly productLine: ProductLine | "UNKNOWN"
  readonly price: number | null
  readonly priceSource?: "trade" | "mark"
  readonly change24h: number | null
  readonly volume24h: number | null
  readonly quoteVolume24h?: number | null
  readonly high24h: number | null
  readonly low24h: number | null
  readonly trend?: readonly number[]
  readonly pricePrecision: number
  readonly quantityPrecision: number
  readonly notionalMultiplierUnits?: string | undefined
  readonly minQuantitySteps?: string | undefined
  readonly maxQuantitySteps?: string | undefined
  readonly minNotionalUnits?: string | undefined
  readonly maxNotionalUnits?: string | undefined
  readonly maxPositionNotionalUnits?: string | undefined
  readonly userOpenInterestLimitFloorUnits?: string | undefined
  readonly priceTickUnits?: string | undefined
  readonly quantityStepUnits?: string | undefined
  readonly maxLeverage: number | null
  readonly instrumentType?: string | undefined
  readonly contractValueAsset?: string | undefined
  readonly contractMultiplierPpm?: number | undefined
  readonly initialMarginRatePpm?: number | undefined
  readonly maintenanceMarginRatePpm?: number | undefined
  readonly makerFeeRatePpm?: number | undefined
  readonly takerFeeRatePpm?: number | undefined
  readonly fundingIntervalHours?: number | undefined
  readonly expiryTime?: string | null | undefined
  readonly deliveryTime?: string | null | undefined
  readonly underlyingInstrumentId?: string | null | undefined
  readonly underlyingProductLine?: ProductLine | null | undefined
  readonly strikePriceUnits?: string | null | undefined
  readonly optionType?: string | null | undefined
  readonly optionExerciseStyle?: string | null | undefined
  readonly settlementMethod?: string | null | undefined
}

export type Candle = {
  readonly time: string
  readonly open: number
  readonly high: number
  readonly low: number
  readonly close: number
  readonly volume: number
  readonly updatedAt?: string
}

export type Balance = {
  readonly asset: string
  readonly accountType?: string
  readonly available: number | null
  readonly locked: number | null
  readonly estimatedUsd: number | null
  readonly availableUnits?: string
  readonly lockedUnits?: string
  readonly scaleUnits?: string
}

export type ApiState<T> =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly data: T; readonly stale: boolean }
  | { readonly kind: "error"; readonly message: string; readonly retry: () => void }
  | { readonly kind: "empty"; readonly retry: () => void }

export type OrderSide = "BUY" | "SELL"
export type OrderType = "LIMIT" | "MARKET" | "STOP" | "MARKET_TO_LIMIT" | "PEGGED"
export type TimeInForce = "GTC" | "IOC" | "FOK" | "GTX" | "GTD" | "DAY"
export type PegPriceType = "PRIMARY" | "MIDPOINT" | "LAST_TRADE"
