import { t } from "../i18n"
import translations from "../i18n/zh.json"

// Public messages are deliberately bounded: arbitrary server/driver exception text is diagnostic data.
const messages: Record<string, string> = {}
function register(codes: string, message: string) {
  for (const code of codes.split(" ")) messages[code] = message
}
register(
  "LEVERAGE_UPDATE_BLOCKED",
  "Close positions and cancel open orders before changing leverage.",
)
register(
  "LEVERAGE_EXCEEDS_INSTRUMENT_LIMIT LEVERAGE_EXCEEDS_RISK_BRACKET",
  "The selected leverage exceeds the contract or position limit.",
)
register(
  "OPTION_LEVERAGE_UNSUPPORTED",
  "Leverage adjustment is unavailable for this option contract.",
)
register("LEVERAGE_REPRICE_REQUIRES_CROSS", "Margin repricing requires cross margin.")
register(
  "LEVERAGE_REPRICE_INCREASE_BLOCKED",
  "Only lowering leverage is supported while repricing margin.",
)
register(
  "INSUFFICIENT_BALANCE INSUFFICIENT_AVAILABLE_BALANCE INSUFFICIENT_LOCKED_BALANCE INSUFFICIENT_ORDER_RESERVATION POSITION_MARGIN_INSUFFICIENT",
  "Insufficient available balance.",
)
register("USER_NOT_FOUND", "The trading account does not exist.")
register("BALANCE_NOT_FOUND", "The requested asset balance does not exist.")
register("INSTRUMENT_NOT_FOUND", "The specified contract or instrument does not exist.")
register(
  "ORDER_OWNER_MISMATCH TRIGGER_ORDER_OWNER_MISMATCH ALGO_ORDER_OWNER_MISMATCH CANCEL_ALL_AFTER_OWNER_MISMATCH",
  "You do not have permission to operate on this order.",
)
register("REDUCE_ONLY_UNSUPPORTED", "Reduce-only is not supported for this product or order type.")
register("POSITION_MARGIN_ADJUSTMENT_INVALID", "Invalid position margin adjustment amount or mode.")
register("TRIGGER_CONDITION_NOT_MET", "Trigger condition is not met for the current market price.")
register("ARITHMETIC_OVERFLOW", "The order price or quantity exceeds supported numeric limits.")
register("INVALID_REQUEST", "Invalid request format or payload size.")
register(
  "WEBSOCKET_CONNECTION_LIMIT",
  "Too many active WebSocket connections. Close unused connections and retry.",
)
register(
  "POSITION_MODE_SWITCH_BLOCKED",
  "Close positions and cancel open orders before changing position mode.",
)
register(
  "POSITION_NOT_FOUND REDUCE_ONLY_REQUIRES_POSITION_STATE TRIGGER_POSITION_REQUIRED",
  "The position is no longer open. Refresh and try again.",
)
register("PRODUCT_UNAVAILABLE PRODUCT_NOT_ENABLED", "This product line is not enabled yet.")
register(
  "ORDER_NOT_FOUND ENTITY_NOT_FOUND TRIGGER_ORDER_NOT_FOUND CANCEL_ALL_AFTER_NOT_FOUND",
  "The requested order or record is no longer available.",
)
register(
  "MARK_PRICE_NOT_FOUND MARK_PRICE_MISSING MARK_PRICE_UNAVAILABLE STALE_MARK_PRICE OPTION_RISK_PRICE_MISSING",
  "A current reference price is unavailable. Please try again shortly.",
)
register("LIFECYCLE_IN_PROGRESS", "Settlement is in progress. Please try again shortly.")
register(
  "RISK_BRACKET_EXCEEDED POSITION_NOTIONAL_LIMIT_EXCEEDED OPEN_INTEREST_LIMIT_EXCEEDED",
  "This order exceeds the position or market risk limit. Reduce the quantity and try again.",
)
register(
  "REDUCE_ONLY_CAPACITY_EXCEEDED TRIGGER_CLOSE_CAPACITY_EXCEEDED TRIGGER_SIDE_NOT_REDUCING",
  "The closing quantity or direction conflicts with the current position or existing close orders.",
)
register(
  "OPEN_ORDER_LIMIT_EXCEEDED",
  "Maximum of 20 open orders per product line reached. Cancel existing orders before placing new ones.",
)
register(
  "SELF_TRADE_PREVENTED",
  "This order would trade with your own order. Cancel the conflicting order first.",
)
register(
  "INSTRUMENT_NOT_TRADING INSTRUMENT_SETTLED MARKET_ORDER_DISABLED ORDER_TYPE_DISABLED TIME_IN_FORCE_DISABLED POST_ONLY_DISABLED REDUCE_ONLY_DISABLED",
  "The selected order type or contract is currently unavailable for trading.",
)
register(
  "DUPLICATE_ORDER_ID DUPLICATE_CLIENT_ORDER_ID DUPLICATE_TRIGGER_ORDER_ID DUPLICATE_CLIENT_TRIGGER_ORDER_ID DUPLICATE_CLIENT_ALGO_ORDER_ID IDEMPOTENCY_CONFLICT",
  "This request conflicts with an earlier request. Check its result before submitting again.",
)
register(
  "MATCHING_BACKPRESSURE EXPORT_BACKLOG_FULL MATCHING_PENDING PENDING_TRANSFER_CAPACITY_FULL",
  "The service is busy. Please check your orders before trying again.",
)
register(
  "RESULT_UNKNOWN_OUTSIDE_RETENTION RESULT_UNKNOWN",
  "The result is not yet confirmed. Check your orders or settings before submitting again.",
)
register(
  "INVALID_COMMAND INVALID_MESSAGE MATCHING_REJECTED",
  "The request could not be completed. Refresh your account and check the requested settings.",
)
register(
  "PRODUCT_LINE_MISMATCH INSTRUMENT_ORDER_MISMATCH POSITION_MODE_MISMATCH",
  "The contract or account mode has changed. Refresh the page and try again.",
)
register("INVALID_ORDER_PRICE", "Please enter a valid price within the contract limits.")
register("REQUEST_NOT_ACCEPTED", "The request was not accepted. Please try again shortly.")
register(
  "REQUEST_EXCEEDS_RATE_BURST",
  "Reduce the batch size or requested rows before trying again.",
)
register(
  "GATEWAY_BUSY RATE_LIMIT_STORAGE_UNAVAILABLE",
  "The gateway is temporarily busy. Check the result before retrying.",
)
register("LOGIN_PASSWORD_INVALID", "Incorrect login password.")
register("LOGIN_VERIFICATION_INVALID", "Incorrect verification code. Check all required codes.")
register(
  "LOGIN_CHALLENGE_EXPIRED",
  "Verification expired or too many attempts. Please start again.",
)
register("LOGIN_VERIFICATION_RATE_LIMITED", "Too many requests. Please wait before trying again.")
register("LOGIN_SMS_UNAVAILABLE", "SMS verification is not configured yet.")
register("LOGIN_CODE_DELIVERY_FAILED", "Unable to send verification codes. Please try again later.")
register("LOGIN_RECENT_AUTHENTICATION_REQUIRED", "Sign in again before changing security settings.")
register("LOGIN_CONTACT_INVALID", "Enter a valid email address or international phone number.")
register(
  "LOGIN_CONTACT_MISSING",
  "Bind an email address or phone number before enabling this method.",
)
register("LOGIN_SECURITY_CHANGED", "Security settings changed. Please contact support.")
register(
  "LOGIN_MFA_ENROLLMENT_REQUIRED",
  "This account requires an enrolled authenticator. Please contact support.",
)
register("MAX_SUB_ACCOUNTS_REACHED", "A main account can have at most 10 sub-accounts.")
register(
  "WITHDRAWAL_SECURITY_HOLD",
  "Withdrawals are temporarily restricted for 24 hours after a security change.",
)

const validationMessages: Record<string, string> = {
  "leveragePpm exceeds instrument max leverage":
    messages["LEVERAGE_EXCEEDS_INSTRUMENT_LIMIT"] ?? "",
  "leveragePpm must be at least 1x": "Please enter leverage within the allowed range.",
  "current password is invalid": "Incorrect current password.",
  "invalid totp code": "Incorrect Google Authenticator code.",
  "invalid email verification code": "Incorrect email verification code.",
  "withdrawal security scene cannot be disabled":
    "Withdrawal security verification is required and cannot be disabled.",
}

export interface AccountFrozenInfo {
  readonly reason: string | null
  readonly frozenUntil: string | null
}

export function extractAccountFrozen(payload: unknown): AccountFrozenInfo | null {
  if (!record(payload) || payload["code"] !== "ACCOUNT_FROZEN") return null
  const reason =
    typeof payload["reason"] === "string" && payload["reason"].trim()
      ? payload["reason"].trim()
      : null
  const frozenUntil =
    typeof payload["frozenUntil"] === "string" && payload["frozenUntil"].trim()
      ? payload["frozenUntil"].trim()
      : null
  return { reason, frozenUntil }
}

export function formatFrozenUntil(iso: string | null): string {
  if (!iso) return t("Permanent")
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

export function formatAccountFrozenMessage(info: AccountFrozenInfo): string {
  const parts = [t("Account suspended")]
  if (info.reason) parts.push(`${t("Reason")}: ${info.reason}`)
  parts.push(`${t("Until")}: ${formatFrozenUntil(info.frozenUntil)}`)
  return parts.join(" · ")
}

export function apiErrorMessage(payload: unknown, status: number, mutating = false): string {
  const frozen = extractAccountFrozen(payload)
  if (frozen) return formatAccountFrozenMessage(frozen)
  const row = record(payload) ? payload : {}
  const retryAfterRaw = row["retryAfterSeconds"]
  const retryAfterSeconds =
    typeof retryAfterRaw === "number" && Number.isFinite(retryAfterRaw) && retryAfterRaw > 0
      ? Math.ceil(retryAfterRaw)
      : null
  if (row["group"] === "TRADING_COOLDOWN") {
    return retryAfterSeconds
      ? t(
          "Trading is temporarily in cooldown due to frequent requests. Please wait {p0}s and try again.",
        ).replace("{p0}", String(retryAfterSeconds))
      : t("Trading is temporarily in cooldown due to frequent requests. Please try again later.")
  }
  if (row["code"] === "RATE_LIMITED" && retryAfterSeconds) {
    return t("Too many requests. Please wait {p0}s and try again.").replace(
      "{p0}",
      String(retryAfterSeconds),
    )
  }
  const fields = [
    row["code"],
    row["errorCode"],
    row["resultCode"],
    row["detail"],
    row["message"],
    row["error"],
    row["errorMessage"],
  ]
  for (const value of fields) {
    if (typeof value !== "string") continue
    if (/product is not enabled|product line .* not (enabled|available)/i.test(value)) {
      return t("This product line is not enabled yet.")
    }
    if (/withdrawals are temporarily restricted until/i.test(value)) {
      return t("Withdrawals are temporarily restricted for 24 hours after a security change.")
    }
    for (const token of value.match(/\b[A-Z][A-Z_]{2,}\b/g) ?? []) {
      if (messages[token]) return t(messages[token])
    }
    if (validationMessages[value]) return t(validationMessages[value])
  }
  // Only explicitly translated product messages are allowed through, never an arbitrary stack/SQL/HTTP body.
  for (const value of fields) {
    if (
      typeof value === "string" &&
      Object.hasOwn(translations, value) &&
      !/Aeron|Valkey|Lua|API |HTTP|SQL|Kafka|Redis|Exception/i.test(value)
    )
      return t(value)
  }
  if (status === 401) return t("Your session has expired. Please sign in again.")
  if (status === 403) return t("You do not have permission to perform this action.")
  if (status === 429) return t("Too many requests. Please wait a moment and try again.")
  if (status === 408 || status === 504)
    return t(
      "The result is not yet confirmed. Check your orders or settings before submitting again.",
    )
  if (status >= 500)
    return mutating
      ? t("The result is not yet confirmed. Check your orders or settings before submitting again.")
      : t("The service is temporarily unavailable. Please try again shortly.")
  if (status === 404) return t("The requested resource is unavailable.")
  return t(
    "The request could not be completed. Refresh your account and check the requested settings.",
  )
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
