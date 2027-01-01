import { Inbox } from "lucide-react"
import { useEffect, useState } from "react"
import type { ApiFundingPayment, ApiFundingRate } from "../../api/types"
import { Panel, StateView } from "../../components/ui/Primitives"
import { t, useLocale } from "../../i18n"
import { signedUnitsToDecimal } from "../../lib/units"

export function formatFundingRate(
  value: Pick<ApiFundingRate, "fundingRatePpm"> | Pick<ApiFundingPayment, "fundingRatePpm"> | null,
): string {
  const raw = value?.fundingRatePpm
  const ppm = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN
  return Number.isFinite(ppm) ? `${ppm >= 0 ? "+" : ""}${(ppm / 10_000).toFixed(4)}%` : "—"
}

function formatFundingAmount(
  value: ApiFundingPayment,
  assetScales: Readonly<Record<string, string>>,
): string {
  const asset = value.asset
  const scale = asset ? assetScales[asset] : undefined
  if (!asset || !scale) return `${String(value.amountUnits)} units`
  try {
    return `${signedUnitsToDecimal(value.amountUnits, scale)} ${asset}`
  } catch {
    return `${String(value.amountUnits)} units`
  }
}

function formatCompactTime(raw?: string | null): string {
  if (!raw) return "—"
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return raw
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function fundingToneClass(raw: string | number | null | undefined): string {
  const num = Number(raw)
  if (!Number.isFinite(num) || num === 0) return ""
  return num > 0 ? " positive" : " negative"
}

function formatFundingStatus(
  raw: string | null | undefined,
  isZh: boolean,
): {
  label: string
  tone: "settled" | "estimated" | "muted"
} {
  const code = (raw ?? "").trim().toUpperCase()
  if (code === "FINAL" || code === "SETTLED" || code === "COMPLETED") {
    return { label: isZh ? "已结算" : "Settled", tone: "settled" }
  }
  if (code === "ESTIMATED" || code === "PREVIEW" || code === "INDICATIVE") {
    return { label: isZh ? "预估中" : "Estimated", tone: "estimated" }
  }
  if (code === "PENDING") {
    return { label: isZh ? "待结算" : "Pending", tone: "muted" }
  }
  return { label: raw || "—", tone: "muted" }
}

function formatPositionMode(
  marginMode: string | undefined,
  positionSide: string | undefined,
  isZh: boolean,
): string {
  const mode = (marginMode ?? "").toUpperCase()
  const side = (positionSide ?? "").toUpperCase()
  const modeText =
    mode === "ISOLATED"
      ? isZh
        ? "逐仓"
        : "Isolated"
      : mode === "CROSS"
        ? isZh
          ? "全仓"
          : "Cross"
        : ""
  const sideText =
    side === "LONG"
      ? isZh
        ? "多"
        : "Long"
      : side === "SHORT"
        ? isZh
          ? "空"
          : "Short"
        : side === "NET"
          ? isZh
            ? "单向"
            : "Net"
          : ""
  if (sideText && modeText) return `${sideText} · ${modeText}`
  return sideText || modeText || "—"
}

export function FundingPayments({
  symbol,
  rows,
  error,
  assetScales,
}: {
  readonly symbol: string
  readonly rows: readonly ApiFundingPayment[]
  readonly error: string
  readonly assetScales: Readonly<Record<string, string>>
}) {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")

  return (
    <Panel dense className="trade-orders-panel">
      {error ? (
        <StateView kind="error" message={error} />
      ) : (
        <div className="table-wrap compact-trading-scroll">
          <table className="data-table compact-trading-table">
            <thead>
              <tr>
                <th>{t("Symbol")}</th>
                <th>{isZh ? "方向 / 模式" : "Side / Mode"}</th>
                <th>{t("Asset")}</th>
                <th>{t("Rate")}</th>
                <th>{t("Amount")}</th>
                <th>{t("Created")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="table-empty-cell">
                    <div className="orders-empty-icon-box" aria-hidden="true">
                      <span className="orders-empty-icon-circle">
                        <Inbox size={20} />
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((row, index) => (
                  <tr key={String(row.paymentId) || String(index)}>
                    <td>
                      <b>{symbol}</b>
                    </td>
                    <td>{formatPositionMode(row.marginMode, row.positionSide, isZh)}</td>
                    <td>{row.asset || "—"}</td>
                    <td className={`mono${fundingToneClass(row.fundingRatePpm)}`}>
                      {formatFundingRate(row)}
                    </td>
                    <td className={`mono${fundingToneClass(row.amountUnits)}`}>
                      {formatFundingAmount(row, assetScales)}
                    </td>
                    <td className="mono">{formatCompactTime(row.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

export function FundingMarketHistory({
  rows,
  error,
}: {
  readonly rows: readonly ApiFundingRate[]
  readonly settlement?: Record<string, unknown> | null
  readonly error: string
}) {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")

  return (
    <Panel dense className="trade-orders-panel">
      {error ? <StateView kind="error" message={error} /> : null}
      <div className="table-wrap compact-trading-scroll">
        <table className="data-table compact-trading-table">
          <thead>
            <tr>
              <th>{t("Funding time")}</th>
              <th>{isZh ? "结算周期" : "Interval"}</th>
              <th>{t("Rate")}</th>
              <th>{t("Premium")}</th>
              <th>{isZh ? "基础利率" : "Interest rate"}</th>
              <th>{t("Status")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="table-empty-cell">
                  <div className="orders-empty-icon-box" aria-hidden="true">
                    <span className="orders-empty-icon-circle">
                      <Inbox size={20} />
                    </span>
                  </div>
                </td>
              </tr>
            ) : (
              rows.slice(0, 12).map((row, index) => {
                const status = formatFundingStatus(row.status, isZh)
                return (
                  <tr key={`${row.sequence}-${index}`}>
                    <td className="mono">{formatCompactTime(row.fundingTime)}</td>
                    <td className="mono">
                      {row.fundingIntervalHours != null ? `${row.fundingIntervalHours}h` : "8h"}
                    </td>
                    <td className={`mono${fundingToneClass(row.fundingRatePpm)}`}>
                      {formatFundingRate(row)}
                    </td>
                    <td className="mono">
                      {row.premiumRatePpm == null ? "—" : signedPpmText(row.premiumRatePpm)}
                    </td>
                    <td className="mono">
                      {row.interestRatePpm == null ? "—" : signedPpmText(row.interestRatePpm)}
                    </td>
                    <td>
                      <span className={`funding-status-pill tone-${status.tone}`}>
                        {status.label}
                      </span>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function signedPpmText(value: string | number): string {
  const ppm = Number(value)
  return Number.isFinite(ppm) ? `${ppm >= 0 ? "+" : ""}${(ppm / 10_000).toFixed(4)}%` : "—"
}

export function formatNextFundingTime(value: ApiFundingRate | null): string {
  return formatFundingCountdown(value?.fundingTime)
}

export function formatFundingCountdown(raw?: string | null): string {
  if (typeof raw !== "string" || !raw) return "—"
  const target = new Date(raw).getTime()
  if (Number.isNaN(target)) return "—"
  const diff = target - Date.now()
  if (diff <= 0) return "00:00:00"
  const hours = Math.floor(diff / 3600000)
  const minutes = Math.floor((diff % 3600000) / 60000)
  const seconds = Math.floor((diff % 60000) / 1000)
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}

export function FundingCountdown({ value }: { readonly value: ApiFundingRate | null }) {
  const [countdown, setCountdown] = useState(() => formatFundingCountdown(value?.fundingTime))

  useEffect(() => {
    setCountdown(formatFundingCountdown(value?.fundingTime))
    const timer = setInterval(() => {
      setCountdown(formatFundingCountdown(value?.fundingTime))
    }, 1000)
    return () => clearInterval(timer)
  }, [value?.fundingTime])

  return <span>{countdown}</span>
}
