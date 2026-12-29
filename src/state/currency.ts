import { useSyncExternalStore } from "react"

export type DisplayCurrencyCode = "USD" | "CNY" | "EUR" | "HKD" | "JPY" | "GBP" | "KRW" | "SGD"

export interface DisplayCurrencyOption {
  readonly code: DisplayCurrencyCode
  readonly symbol: string
  readonly label: string
  readonly decimals: number
  readonly usdRate: number
}

const DEFAULT_CURRENCY: DisplayCurrencyOption = {
  code: "USD",
  symbol: "$",
  label: "US Dollar",
  decimals: 2,
  usdRate: 1,
}

export const DISPLAY_CURRENCIES: readonly DisplayCurrencyOption[] = [
  DEFAULT_CURRENCY,
  { code: "CNY", symbol: "¥", label: "Chinese Yuan", decimals: 2, usdRate: 7.25 },
  { code: "EUR", symbol: "€", label: "Euro", decimals: 2, usdRate: 0.92 },
  { code: "HKD", symbol: "HK$", label: "Hong Kong Dollar", decimals: 2, usdRate: 7.8 },
  { code: "JPY", symbol: "¥", label: "Japanese Yen", decimals: 0, usdRate: 154 },
  { code: "GBP", symbol: "£", label: "British Pound", decimals: 2, usdRate: 0.79 },
  { code: "KRW", symbol: "₩", label: "Korean Won", decimals: 0, usdRate: 1380 },
  { code: "SGD", symbol: "S$", label: "Singapore Dollar", decimals: 2, usdRate: 1.34 },
]

const CURRENCY_STORAGE_KEY = "surprising.displayCurrency"
const CURRENCY_MAP = new Map<DisplayCurrencyCode, DisplayCurrencyOption>(
  DISPLAY_CURRENCIES.map((item) => [item.code, item]),
)

const listeners = new Set<() => void>()

function isDisplayCurrencyCode(value: string | null): value is DisplayCurrencyCode {
  return value !== null && CURRENCY_MAP.has(value as DisplayCurrencyCode)
}

function readStoredCurrency(): DisplayCurrencyCode {
  if (typeof window === "undefined") return "USD"
  try {
    const raw = window.localStorage.getItem(CURRENCY_STORAGE_KEY)
    if (isDisplayCurrencyCode(raw)) return raw
  } catch {
    // ignore storage access errors
  }
  return "USD"
}

let currentCurrency: DisplayCurrencyCode = readStoredCurrency()

export function getDisplayCurrency(): DisplayCurrencyCode {
  return currentCurrency
}

export function getDisplayCurrencyOption(
  code: DisplayCurrencyCode = currentCurrency,
): DisplayCurrencyOption {
  return CURRENCY_MAP.get(code) ?? DEFAULT_CURRENCY
}

export function setDisplayCurrency(code: DisplayCurrencyCode): void {
  if (currentCurrency === code || !CURRENCY_MAP.has(code)) return
  currentCurrency = code
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CURRENCY_STORAGE_KEY, code)
    } catch {
      // ignore storage errors
    }
  }
  for (const listener of listeners) listener()
}

export function useDisplayCurrency(): DisplayCurrencyOption {
  const code = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getDisplayCurrency,
    () => "USD" as DisplayCurrencyCode,
  )
  return getDisplayCurrencyOption(code)
}

function formatNumberWithCommas(value: number, decimals: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

export function formatFiatValue(
  usdValue: number,
  currency: DisplayCurrencyOption,
  options?: { compact?: boolean; decimals?: number },
): string {
  const safeUsd = Number.isFinite(usdValue) ? usdValue : 0
  const converted = safeUsd * currency.usdRate
  const abs = Math.abs(converted)
  const sign = converted < 0 ? "-" : ""
  const decimals = options?.decimals ?? currency.decimals

  if (options?.compact) {
    if (abs >= 1_000_000_000) {
      return `${sign}${currency.symbol}${(abs / 1_000_000_000).toFixed(2)}B`
    }
    if (abs >= 1_000_000) {
      return `${sign}${currency.symbol}${(abs / 1_000_000).toFixed(2)}M`
    }
  }

  return `${sign}${currency.symbol}${formatNumberWithCommas(abs, decimals)}`
}
