import { Check, Copy, ExternalLink, Inbox, RefreshCw } from "lucide-react"
import { useEffect, useState } from "react"
import { loadWithdrawalHistory } from "../../api/endpoints"
import type { FundingAsset } from "../../api/funding"
import { AssetIcon, Panel } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { resolveExplorerAddressUrl, resolveExplorerTxUrl } from "../../lib/blockExplorer"
import { useSession } from "../../state/session"

type Row = Readonly<Record<string, unknown>>

function formatDateTimeSec(value: unknown): string {
  const date = new Date(String(value ?? ""))
  if (!Number.isFinite(date.getTime())) return "—"
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function formatAmount(value: unknown): string {
  const raw = String(value ?? "").trim()
  if (!raw || raw === "null" || raw === "undefined") return "—"
  const dot = raw.indexOf(".")
  if (dot < 0) return raw
  const frac = raw.slice(dot + 1, dot + 9).replace(/0+$/, "")
  return frac ? `${raw.slice(0, dot)}.${frac}` : raw.slice(0, dot)
}

function shortHash(value: unknown): string {
  const text = String(value ?? "").trim()
  if (!text || text === "null" || text === "undefined") return "—"
  if (text.length <= 16) return text
  return `${text.slice(0, 8)}...${text.slice(-6)}`
}

function formatWithdrawalStatus(row: Row): {
  label: string
  tone: "positive" | "warning" | "negative" | "neutral"
} {
  const status = String(row["status"] ?? "").toUpperCase()
  const conf = typeof row["confirmations"] === "number" ? row["confirmations"] : null
  const req =
    typeof row["requiredConfirmations"] === "number"
      ? row["requiredConfirmations"]
      : typeof row["confirmationsRequired"] === "number"
        ? row["confirmationsRequired"]
        : null
  const confSuffix = conf !== null && req !== null && req > 0 ? ` (${conf}/${req})` : ""
  if (status === "COMPLETED" || status === "CONFIRMED" || status === "SUCCESS") {
    return { label: `${t("Completed")}${confSuffix}`, tone: "positive" }
  }
  if (status === "SUBMITTED" || status === "BROADCASTED" || status === "CONFIRMING") {
    return { label: `${t("Confirming")}${confSuffix}`, tone: "warning" }
  }
  if (
    status === "PROCESSING" ||
    status === "PENDING" ||
    status === "DEBITED" ||
    status === "PENDING_APPROVAL"
  ) {
    return { label: t("Processing"), tone: "warning" }
  }
  if (status === "REJECTED" || status === "FAILED" || status === "FAILED_PENDING") {
    return { label: t("Failed"), tone: "negative" }
  }
  if (status === "REFUNDED" || status === "REFUND_PENDING" || status === "CANCELED") {
    return { label: t("Refunded"), tone: "neutral" }
  }
  return { label: status || "—", tone: "neutral" }
}

export function WithdrawalHistory({
  asset,
  refreshVersion,
  onRefresh,
  busy,
  assets = [],
}: {
  readonly asset: string
  readonly refreshVersion: number
  readonly onRefresh: () => void
  readonly busy: boolean
  readonly assets?: readonly FundingAsset[]
}) {
  const session = useSession()
  const token = session?.sessionKey ?? ""
  const scope = `${token}:${asset}:${refreshVersion}`
  const [history, setHistory] = useState<{
    key: string
    value?: readonly Row[]
    error?: string
  } | null>(null)
  const [copiedId, setCopiedId] = useState("")
  const historyRows = history?.key === scope ? history.value : undefined
  const historyError = history?.key === scope ? history.error : ""
  const isLoading = Boolean(token && asset && !historyRows && !historyError)

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    setHistory({ key: scope })
    void loadWithdrawalHistory(asset || undefined, undefined, controller.signal).then(
      (rows) => {
        if (!controller.signal.aborted) setHistory({ key: scope, value: rows })
      },
      (error) => {
        if (!controller.signal.aborted)
          setHistory({
            key: scope,
            error:
              error instanceof Error
                ? error.message
                : t("Funding service unavailable. Please retry later."),
          })
      },
    )
    return () => controller.abort()
  }, [token, asset, scope])

  const copyValue = (id: string, value: string) => {
    void navigator.clipboard.writeText(value).then(() => {
      setCopiedId(id)
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? "" : prev)), 1600)
    })
  }

  return (
    <Panel className="funding-history-panel">
      <div className="withdraw-history-heading">
        <h2>{t("Withdrawal history")}</h2>
        <button
          type="button"
          className="funding-banner-retry"
          onClick={onRefresh}
          disabled={busy || isLoading}
        >
          <RefreshCw size={12} aria-hidden="true" />
          {t("Refresh")}
        </button>
      </div>
      {historyError ? (
        <div className="funding-friendly-banner" role="status">
          <span>{historyError}</span>
        </div>
      ) : null}
      <div className="table-wrap">
        <table className="data-table withdraw-history-table">
          <thead>
            <tr>
              <th>{t("Time")}</th>
              <th>{t("Asset")}</th>
              <th>{t("Network")}</th>
              <th>{t("Amount")}</th>
              <th>{t("Platform withdrawal fee")}</th>
              <th>{t("Status")}</th>
              <th>{t("Address / TxID")}</th>
            </tr>
          </thead>
          <tbody>
            {isLoading
              ? [0, 1, 2].map((idx) => (
                  <tr key={idx}>
                    <td colSpan={7}>
                      <span className="ledger-skeleton-bar" style={{ width: "76%" }} />
                    </td>
                  </tr>
                ))
              : historyRows && historyRows.length > 0
                ? historyRows.map((row, index) => {
                    const rowId = String(
                      row["gatewayWithdrawalId"] ?? row["withdrawalId"] ?? row["id"] ?? index,
                    )
                    const assetCode = String(row["asset"] ?? row["assetSymbol"] ?? asset)
                    const statusInfo = formatWithdrawalStatus(row)
                    const txHash = String(row["txHash"] ?? "").trim()
                    const toAddr = String(row["toAddress"] ?? "").trim()
                    const chainCode = String(row["chain"] ?? "").trim()
                    const displayRef = txHash || toAddr
                    const matchedTemplate = assets
                      .find((item) => item.asset.toUpperCase() === assetCode.toUpperCase())
                      ?.networks.find(
                        (net) => net.networkCode.toUpperCase() === chainCode.toUpperCase(),
                      )?.explorerTxUrlTemplate
                    const explorerUrl = txHash
                      ? resolveExplorerTxUrl(chainCode, txHash, matchedTemplate)
                      : resolveExplorerAddressUrl(chainCode, toAddr)
                    return (
                      <tr key={rowId}>
                        <td className="mono">{formatDateTimeSec(row["createdAt"])}</td>
                        <td>
                          <span className="ledger-asset-cell">
                            {assetCode ? <AssetIcon asset={assetCode} /> : null}
                            <strong>{assetCode || "—"}</strong>
                          </span>
                        </td>
                        <td>
                          <span className="withdraw-chain-pill">{chainCode || "—"}</span>
                        </td>
                        <td className="mono">
                          <strong>{formatAmount(row["amount"])}</strong> {assetCode}
                        </td>
                        <td className="mono">
                          {formatAmount(row["platformFee"])} {assetCode}
                        </td>
                        <td>
                          <span className={`withdraw-status-pill tone-${statusInfo.tone}`}>
                            {statusInfo.label}
                          </span>
                        </td>
                        <td className="mono">
                          {displayRef ? (
                            <span className="withdraw-hash-cell" title={displayRef}>
                              {explorerUrl ? (
                                <a
                                  href={explorerUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="withdraw-hash-link"
                                >
                                  <span>{shortHash(displayRef)}</span>
                                  <ExternalLink size={12} aria-hidden="true" />
                                </a>
                              ) : (
                                <span>{shortHash(displayRef)}</span>
                              )}
                              <button
                                type="button"
                                className="withdraw-hash-copy"
                                aria-label={t("Copy")}
                                onClick={() => copyValue(rowId, displayRef)}
                              >
                                {copiedId === rowId ? <Check size={12} /> : <Copy size={12} />}
                              </button>
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    )
                  })
                : null}
          </tbody>
        </table>
      </div>
      {!isLoading && (!historyRows || historyRows.length === 0) ? (
        <div className="funding-empty-centered" aria-hidden="true">
          <span className="funding-empty-icon-circle">
            <Inbox size={20} />
          </span>
        </div>
      ) : null}
    </Panel>
  )
}
