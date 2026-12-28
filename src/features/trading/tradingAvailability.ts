import { type Market, PRODUCT_LINES } from "../../types/domain"

const supportedProducts: ReadonlySet<string> = new Set(Object.values(PRODUCT_LINES))
export const PRE_EXPIRY_CLOSE_ONLY_MS = 10 * 60 * 1000

/** Returns true when a delivery/option contract is inside its 10-minute pre-expiry close-only window. */
export function isInPreExpiryCloseOnlyWindow(market: Market | null, now = Date.now()): boolean {
  if (!market) return false
  if (
    market.productLine !== "LINEAR_DELIVERY" &&
    market.productLine !== "INVERSE_DELIVERY" &&
    market.productLine !== "OPTION"
  ) {
    return false
  }
  const expiryMs = Date.parse(market.expiryTime ?? "")
  return Number.isFinite(expiryMs) && expiryMs > now && expiryMs - now <= PRE_EXPIRY_CLOSE_ONLY_MS
}

/** Delivery and option contracts accept only direct reductions while settling or in pre-expiry close-only. */
export function canSubmitTradingOrder(
  market: Market | null,
  reduceOnly: boolean,
  now = Date.now(),
): boolean {
  if (!market || !supportedProducts.has(market.productLine)) return false
  if (market.productLine === "OPTION") {
    const expiryMs = Date.parse(market.expiryTime ?? "")
    if (market.status !== "TRADING" || !Number.isFinite(expiryMs) || expiryMs <= now) return false
    if (expiryMs - now <= PRE_EXPIRY_CLOSE_ONLY_MS) return reduceOnly
    return true
  }
  if (isInPreExpiryCloseOnlyWindow(market, now)) {
    return market.status === "TRADING" && reduceOnly
  }
  return (
    market.status === "TRADING" ||
    ((market.productLine === "LINEAR_DELIVERY" || market.productLine === "INVERSE_DELIVERY") &&
      market.status === "SETTLING" &&
      reduceOnly)
  )
}

/** Settlement admits direct reductions, never new conditional protection. */
export function canSubmitTriggerOrder(market: Market | null, now = Date.now()): boolean {
  if (
    !market ||
    !supportedProducts.has(market.productLine) ||
    market.productLine === "SPOT" ||
    market.status !== "TRADING"
  )
    return false
  if (["LINEAR_DELIVERY", "INVERSE_DELIVERY", "OPTION"].includes(market.productLine))
    return (
      Number.isFinite(Date.parse(market.expiryTime ?? "")) &&
      Date.parse(market.expiryTime ?? "") > now
    )
  return true
}
