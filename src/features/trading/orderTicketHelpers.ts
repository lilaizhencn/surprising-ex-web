import type { ApiBalance, ApiOrderBookLevel } from "../../api/types"
import { t } from "../../i18n"
import { unitsToDecimal } from "../../lib/units"
import { type Market, PRODUCT_LINES } from "../../types/domain"
import { displayPrice, isDollarQuote } from "./tradeFormatting"

export function balanceAmount(
  balance: ApiBalance | null,
  assetScales: Readonly<Record<string, string>>,
  snapshotReady: boolean,
): string | null {
  if (!snapshotReady) return null
  // A complete account snapshot lists only held assets. Keep this display-only.
  if (!balance) return "0"
  const direct = numericValue(balance.free)
  if (direct !== null) return String(balance.free)
  const scale = assetScales[balance.asset]
  if (balance.availableUnits === undefined || scale === undefined) return null
  return unitsToDecimal(balance.availableUnits, scale)
}

export function estimatedFee(
  market: Market | null,
  price: string,
  quantity: string,
  rate: number | null,
): string {
  const priceValue = Number(price)
  const quantityValue = Number(quantity)
  if (
    rate === null ||
    !Number.isFinite(priceValue) ||
    !Number.isFinite(quantityValue) ||
    priceValue <= 0 ||
    quantityValue <= 0
  ) {
    return "—"
  }
  const contractSize =
    market?.productLine === PRODUCT_LINES.spot
      ? 1
      : market?.productLine === PRODUCT_LINES.usdMPerpetual ||
          market?.productLine === PRODUCT_LINES.usdMDelivery
        ? (market.contractMultiplierPpm ?? 0) / 1_000_000
        : 0
  if (contractSize <= 0) return "—"
  const fee = ((priceValue * quantityValue * contractSize * rate) / 1_000_000).toFixed(8)
  return `${displayPrice(fee, isDollarQuote(market?.quoteAsset))} ${market?.quoteAsset ?? ""}`
}

export function numericValue(value: string | number | undefined): number | null {
  if (value === undefined) return null
  const result = typeof value === "number" ? value : Number(value)
  return Number.isFinite(result) ? result : null
}

export function numberValue(row: Record<string, unknown> | null, key: string): number | null {
  const value = row?.[key]
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value !== "string" || value.trim() === "") return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function readError(reason: unknown): string {
  return reason instanceof Error
    ? reason.message
    : t("Trading service is unavailable. Please retry later.")
}

export function triggerSubmitError(reason: unknown): string {
  const message = readError(reason)
  const explanations: Record<string, string> = {
    TRIGGER_POSITION_REQUIRED: "Open a position in this pair before setting TP/SL.",
    TRIGGER_SIDE_NOT_REDUCING: "Select the side that closes your current position.",
    TRIGGER_CLOSE_CAPACITY_EXCEEDED:
      "TP/SL quantity exceeds the position available to close, including existing close orders.",
    POSITION_MARGIN_ADJUSTMENT_INVALID: "TP/SL margin mode must match the current position.",
    POSITION_MODE_MISMATCH: "TP/SL position side must match your account position mode.",
    INVALID_COMMAND:
      "TP/SL request is invalid. Check trigger price, execution price, quantity and position settings.",
  }
  const code = Object.keys(explanations).find((key) => message.includes(key))
  return code ? t(explanations[code] ?? message) : message
}

export function levelPrice(level: ApiOrderBookLevel): number {
  return Number(Array.isArray(level) ? level[0] : level.priceTicks)
}
