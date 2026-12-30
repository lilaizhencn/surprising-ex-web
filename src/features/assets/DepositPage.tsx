import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Inbox,
  QrCode,
  RefreshCw,
} from "lucide-react"
import QRCode from "qrcode"
import { useEffect, useState } from "react"
import { loadDepositHistory } from "../../api/endpoints"
import {
  type FundingAddress,
  type FundingAsset,
  getDepositAddress,
  loadFundingAssets,
} from "../../api/funding"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { AssetIcon, Button, Field, Panel, StateView } from "../../components/ui/Primitives"
import { t, useLocale } from "../../i18n"
import { resolveExplorerTxUrl } from "../../lib/blockExplorer"
import { operatingAccountCapabilities, useSession } from "../../state/session"
import { KycExpiredBlocker, useKycExpirationStatus } from "../compliance/KycExpirationGuard"
import { FundingAssetSelect } from "./FundingAssetSelect"
import "./WithdrawPage.css"
import "./DepositPage.css"

function pickDefaultNetwork(networks: readonly FundingAsset["networks"][number][]): string {
  if (!networks.length) return ""
  const preferred = networks.find((row) => row.isDefault && !row.maintenanceMode)
  if (preferred) return preferred.networkCode
  if (networks.length === 1) return networks[0]?.networkCode ?? ""
  return networks.find((row) => !row.maintenanceMode)?.networkCode ?? networks[0]?.networkCode ?? ""
}

export function DepositPage() {
  const locale = useLocale()
  const isZh = locale.startsWith("zh")
  const session = useSession()
  const capabilities = operatingAccountCapabilities(session)
  const kycState = useKycExpirationStatus(session)
  const [requestedAsset] = useState(
    () => new URLSearchParams(window.location.search).get("asset")?.toUpperCase() ?? "",
  )
  const [catalog, setCatalog] = useState<{ token: string; rows: readonly FundingAsset[] } | null>(
    null,
  )
  const [selection, setSelection] = useState({ asset: requestedAsset, network: "" })
  const [catalogError, setCatalogError] = useState("")
  const [reload, setReload] = useState(0)
  const [copiedTxId, setCopiedTxId] = useState("")
  const copyTxId = (id: string, value: string) => {
    void navigator.clipboard.writeText(value).then(() => {
      setCopiedTxId(id)
      window.setTimeout(() => setCopiedTxId((curr) => (curr === id ? "" : curr)), 1800)
    })
  }
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{
    key: string
    address?: FundingAddress
    error?: string
  } | null>(null)
  const [qr, setQr] = useState({ key: "", url: "" })
  const [_qrError, setQrError] = useState("")
  const [notice, setNotice] = useState("")
  const [copiedField, setCopiedField] = useState<"" | "address" | "memo">("")
  const [historyRevision, setHistoryRevision] = useState(0)
  const [history, setHistory] = useState<{
    key: string
    rows: readonly (Readonly<Record<string, unknown>> & {
      id?: unknown
      assetSymbol?: unknown
      asset?: unknown
      amount?: unknown
      status?: unknown
      createdAt?: unknown
    })[]
    error: string
  } | null>(null)
  const assets = catalog?.token === session?.sessionKey ? (catalog?.rows ?? []) : []
  const asset = selection.asset ? assets.find((row) => row.asset === selection.asset) : assets[0]
  const network = asset?.networks.find((row) => row.networkCode === selection.network)
  const assetCode = asset?.asset ?? ""
  const networkCode = network?.networkCode ?? ""
  const token = session?.sessionKey ?? ""
  const key = `${token}:${assetCode}:${networkCode}`
  const address = result?.key === key ? result.address : undefined
  const addressError = result?.key === key ? result.error : ""

  useEffect(() => {
    if (!token) return
    const abort = new AbortController()
    setCatalogError("")
    void loadFundingAssets("deposit", abort.signal).then(
      (rows) => {
        if (abort.signal.aborted) return
        setCatalog({ token, rows })
        setSelection((current) => {
          const code = current.asset || requestedAsset
          const selected = code ? rows.find((row) => row.asset === code) : rows[0]
          const selectedNetwork = selected?.networks.find(
            (row) => row.networkCode === current.network,
          )
          return {
            asset: selected?.asset ?? code,
            network:
              selectedNetwork?.networkCode ??
              (!current.network && selected ? pickDefaultNetwork(selected.networks) : ""),
          }
        })
      },
      (reason) => {
        if (!abort.signal.aborted) setCatalogError(readError(reason))
      },
    )
    return () => abort.abort()
  }, [token, reload, requestedAsset])

  useEffect(() => {
    setNotice("")
    setResult(null)
    setQr({ key: "", url: "" })
    setQrError("")
    if (!token || !assetCode || !networkCode || network?.maintenanceMode) return
    const abort = new AbortController()
    void getDepositAddress(assetCode, networkCode, abort.signal).then(
      (value) => {
        if (abort.signal.aborted) return
        if (value.asset !== assetCode || value.network !== networkCode) {
          setResult({ key, error: t("The address does not match the selected asset and network.") })
        } else setResult({ key, address: value })
      },
      (reason) => {
        if (!abort.signal.aborted) setResult({ key, error: readError(reason) })
      },
    )
    return () => abort.abort()
  }, [key, token, assetCode, networkCode, retry])

  useEffect(() => {
    if (!address) return
    let active = true
    void QRCode.toDataURL(address.address, {
      width: 360,
      margin: 4,
      errorCorrectionLevel: "M",
      color: { dark: "#000000", light: "#ffffff" },
    }).then(
      (url) => {
        if (active) setQr({ key, url })
      },
      (reason) => {
        if (active) setQrError(readError(reason))
      },
    )
    return () => {
      active = false
    }
  }, [address, key])

  useEffect(() => {
    if (!token || !assetCode || !networkCode) return
    const controller = new AbortController()
    setHistory(null)
    void loadDepositHistory(assetCode, networkCode, controller.signal).then(
      (rows) => {
        if (!controller.signal.aborted) setHistory({ key, rows, error: "" })
      },
      (reason) => {
        if (!controller.signal.aborted) setHistory({ key, rows: [], error: readError(reason) })
      },
    )
    return () => {
      controller.abort()
    }
  }, [key, token, assetCode, networkCode, historyRevision])

  const copy = async (value: string, field: "address" | "memo" = "address") => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedField(field)
      setNotice(t("Copied"))
      window.setTimeout(() => setCopiedField((prev) => (prev === field ? "" : prev)), 2000)
    } catch {
      setNotice(t("Copy failed. Please copy the address manually."))
    }
  }
  const catalogLoading = catalog?.token !== token && !catalogError
  const depositUnavailable = Boolean(catalogError || (!catalogLoading && assets.length === 0))
  return (
    <div className="container section funding-page deposit-page">
      {!session ? (
        <Panel>
          <a className="route-link" href="/auth/login">
            {t("Go to login")}
          </a>
        </Panel>
      ) : !capabilities.canDeposit ? (
        <Panel>
          <StateView
            kind="error"
            message={
              capabilities.isFrozen
                ? t("This sub-account is frozen. Fund operations are disabled.")
                : t("This sub-account is read-only. Fund operations are disabled.")
            }
          />
        </Panel>
      ) : kycState.expired ? (
        <KycExpiredBlocker action="deposit" expiresAt={kycState.expiresAt} />
      ) : (
        <div className="funding-workspace">
          {depositUnavailable ? (
            <div className="funding-friendly-banner" role="status">
              <AlertCircle size={16} aria-hidden="true" />
              <span>
                {catalogError
                  ? t("Deposit service is temporarily unavailable. Please try again later.")
                  : t("On-chain deposit channels are not enabled yet.")}
              </span>
              {catalogError ? (
                <button
                  type="button"
                  className="funding-banner-retry"
                  onClick={() => setReload((value) => value + 1)}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  {t("Retry")}
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="funding-two-col">
            <div className="stack">
              <Panel>
                <div className="deposit-panel-title">
                  <span className="deposit-step">1</span>
                  <h2>{t("Select asset & network")}</h2>
                </div>
                <div className="stack">
                  {!asset && selection.asset && assets.length > 0 ? (
                    <p role="status" className="funding-callout funding-callout-info">
                      {t("This asset is not enabled for deposits. Select an available asset.")}
                    </p>
                  ) : null}
                  <div className="grid-2">
                    <Field label={t("Asset")}>
                      <FundingAssetSelect
                        assets={assets}
                        value={assetCode}
                        disabled={depositUnavailable || catalogLoading}
                        onChange={(value) => {
                          const nextAsset = assets.find((row) => row.asset === value)
                          setSelection({
                            asset: value,
                            network: nextAsset ? pickDefaultNetwork(nextAsset.networks) : "",
                          })
                        }}
                      />
                    </Field>
                    <Field label={t("Network")}>
                      <DropdownSelect
                        aria-label={t("Network")}
                        value={networkCode}
                        disabled={depositUnavailable || catalogLoading || !asset}
                        onChange={(event) =>
                          setSelection({ asset: assetCode, network: event.target.value })
                        }
                      >
                        <option value="">{t("Select network")}</option>
                        {asset?.networks.map((row) => (
                          <option key={row.networkCode} value={row.networkCode}>
                            {`${row.displayName} (${row.networkCode})${row.tokenStandard && row.tokenStandard !== "NATIVE" ? ` · ${row.tokenStandard}` : ""}${row.isDefault ? (isZh ? " · 推荐" : " · Recommended") : ""}${row.maintenanceMode ? (isZh ? " · 维护中" : " · Maintenance") : ""}`}
                          </option>
                        ))}
                      </DropdownSelect>
                    </Field>
                  </div>
                </div>
              </Panel>
              <Panel>
                <div className="deposit-panel-title">
                  <span className="deposit-step">2</span>
                  <h2>{t("Deposit details")}</h2>
                  {network?.isDefault ? (
                    <span className="funding-tag funding-tag-default">
                      {isZh ? "推荐网络" : "Recommended"}
                    </span>
                  ) : null}
                  {network?.maintenanceMode ? (
                    <span className="funding-tag funding-tag-warn">
                      {isZh ? "暂停维护中" : "Under Maintenance"}
                    </span>
                  ) : null}
                </div>
                {network?.maintenanceMode ? (
                  <div role="alert" className="funding-callout funding-callout-warn">
                    <strong>{isZh ? "网络维护通知：" : "Network Maintenance: "}</strong>
                    {isZh
                      ? `${network.displayName} (${network.networkCode}) 当前处于维护挂起状态，充值入口已临时关闭，请切换其他可用网络。`
                      : `${network.displayName} (${network.networkCode}) is currently under maintenance. Please select another network.`}
                  </div>
                ) : addressError ? (
                  <div className="funding-friendly-banner" role="alert">
                    <AlertCircle size={16} aria-hidden="true" />
                    <span>{addressError}</span>
                    <button
                      type="button"
                      className="funding-banner-retry"
                      onClick={() => setRetry((value) => value + 1)}
                    >
                      <RefreshCw size={13} aria-hidden="true" />
                      {t("Retry")}
                    </button>
                  </div>
                ) : asset && network && address ? (
                  <div className="deposit-details">
                    <div className="deposit-qr-card">
                      {qr.key === key && qr.url ? (
                        <>
                          <div className="deposit-qr-frame">
                            <img
                              className="deposit-qr"
                              src={qr.url}
                              alt={t("Deposit address QR code")}
                            />
                          </div>
                          <a
                            className="button button-outline"
                            download={`${assetCode}-${networkCode}-deposit.png`}
                            href={qr.url}
                          >
                            <Download size={15} />
                            {t("Download QR code")}
                          </a>
                        </>
                      ) : (
                        <div className="deposit-qr-placeholder" aria-hidden="true">
                          <QrCode size={40} />
                        </div>
                      )}
                    </div>
                    <div className="deposit-info">
                      <span className="deposit-label">{t("Deposit address")}</span>
                      <div className="deposit-copy">
                        <code>{address.address}</code>
                        <Button
                          tone="ghost"
                          aria-label={t("Copy deposit address")}
                          onClick={() => void copy(address.address, "address")}
                        >
                          {copiedField === "address" ? <Check size={16} /> : <Copy size={16} />}
                        </Button>
                      </div>
                      {address.memo ? (
                        <>
                          <span className="deposit-label">{t("Memo/Tag (required)")}</span>
                          <div className="deposit-copy">
                            <code>{address.memo}</code>
                            <Button
                              tone="ghost"
                              aria-label={t("Copy memo/tag")}
                              onClick={() => void copy(address.memo, "memo")}
                            >
                              {copiedField === "memo" ? <Check size={16} /> : <Copy size={16} />}
                            </Button>
                          </div>
                        </>
                      ) : null}
                      <div className="deposit-facts">
                        <div>
                          <span>{t("Minimum deposit")}</span>
                          <strong className="mono">
                            {network.minDeposit} {assetCode}
                          </strong>
                        </div>
                        <div>
                          <span>{t("Required confirmations")}</span>
                          <strong className="mono">
                            {network.unlockConfirmations &&
                            network.unlockConfirmations > network.confirmations
                              ? `${network.confirmations} / ${network.unlockConfirmations}`
                              : network.confirmations}
                          </strong>
                        </div>
                        {network.estimatedArrivalMinutes && network.estimatedArrivalMinutes > 0 ? (
                          <div>
                            <span>{isZh ? "预计到账" : "Est. arrival"}</span>
                            <strong>
                              {isZh
                                ? `约 ${network.estimatedArrivalMinutes} 分钟`
                                : `~${network.estimatedArrivalMinutes} min`}
                            </strong>
                          </div>
                        ) : null}
                      </div>
                      {network.specialTips ? (
                        <p className="funding-callout funding-callout-info" role="note">
                          {network.specialTips}
                        </p>
                      ) : null}
                      {notice ? <p role="status">{notice}</p> : null}
                    </div>
                  </div>
                ) : (
                  <div className="deposit-details is-placeholder">
                    <div className="deposit-qr-card">
                      <div className="deposit-qr-placeholder" aria-hidden="true">
                        <QrCode size={40} />
                      </div>
                    </div>
                    <div className="deposit-info">
                      <span className="deposit-label">{t("Deposit address")}</span>
                      <div className="deposit-copy is-muted">
                        <code>
                          {catalogLoading || (asset && network && !address)
                            ? t("Loading deposit address…")
                            : "—"}
                        </code>
                      </div>
                      <div className="deposit-facts">
                        <div>
                          <span>{t("Minimum deposit")}</span>
                          <strong className="mono">—</strong>
                        </div>
                        <div>
                          <span>{t("Required confirmations")}</span>
                          <strong className="mono">—</strong>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </Panel>
            </div>
            <Panel className="funding-history-panel">
              <h2>{t("Deposit history")}</h2>
              {history?.error ? (
                <div className="funding-friendly-banner" role="alert">
                  <AlertCircle size={16} aria-hidden="true" />
                  <span>{history.error}</span>
                  <button
                    type="button"
                    className="funding-banner-retry"
                    onClick={() => setHistoryRevision((value) => value + 1)}
                  >
                    <RefreshCw size={13} aria-hidden="true" />
                    {t("Retry")}
                  </button>
                </div>
              ) : null}
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("Asset")}</th>
                      <th>{t("Network")}</th>
                      <th>{t("Amount")}</th>
                      <th>{t("Status")}</th>
                      <th>TxID</th>
                      <th>{t("Created")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assetCode && networkCode && history?.key !== key ? (
                      [0, 1, 2].map((idx) => (
                        <tr key={idx}>
                          <td colSpan={6}>
                            <span className="ledger-skeleton-bar" style={{ width: "70%" }} />
                          </td>
                        </tr>
                      ))
                    ) : history?.key === key && history.rows.length > 0 ? (
                      history.rows.map((row, index) => {
                        const rowAsset = String(row["assetSymbol"] ?? row["asset"] ?? assetCode)
                        const rowChain = String(row["chain"] ?? row["network"] ?? networkCode ?? "")
                        const txHash = String(
                          row["txHash"] ?? row["txId"] ?? row["hash"] ?? "",
                        ).trim()
                        const matchedTemplate = assets
                          .find((item) => item.asset.toUpperCase() === rowAsset.toUpperCase())
                          ?.networks.find(
                            (net) => net.networkCode.toUpperCase() === rowChain.toUpperCase(),
                          )?.explorerTxUrlTemplate
                        const explorerUrl = resolveExplorerTxUrl(rowChain, txHash, matchedTemplate)
                        const rowKey = String(row["id"] ?? txHash ?? index)
                        const copyTag = `deposit-tx-${rowKey}`
                        return (
                          <tr key={rowKey}>
                            <td>
                              <span className="ledger-asset-cell">
                                {rowAsset ? <AssetIcon asset={rowAsset} /> : null}
                                <strong>{rowAsset || "—"}</strong>
                              </span>
                            </td>
                            <td>
                              <span className="withdraw-chain-pill">{rowChain || "—"}</span>
                            </td>
                            <td className="mono">{String(row["amount"] ?? "—")}</td>
                            <td>{String(row["status"] ?? "—")}</td>
                            <td className="mono">
                              {txHash ? (
                                <span className="withdraw-hash-cell" title={txHash}>
                                  {explorerUrl ? (
                                    <a
                                      href={explorerUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="withdraw-hash-link"
                                    >
                                      <span>
                                        {txHash.length > 16
                                          ? `${txHash.slice(0, 8)}…${txHash.slice(-6)}`
                                          : txHash}
                                      </span>
                                      <ExternalLink size={12} aria-hidden="true" />
                                    </a>
                                  ) : (
                                    <span>
                                      {txHash.length > 16
                                        ? `${txHash.slice(0, 8)}…${txHash.slice(-6)}`
                                        : txHash}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    className="withdraw-hash-copy"
                                    aria-label={t("Copy")}
                                    onClick={() => copyTxId(copyTag, txHash)}
                                  >
                                    {copiedTxId === copyTag ? (
                                      <Check size={12} />
                                    ) : (
                                      <Copy size={12} />
                                    )}
                                  </button>
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="mono">{formatDepositTime(row["createdAt"])}</td>
                          </tr>
                        )
                      })
                    ) : (
                      <tr>
                        <td colSpan={6} className="funding-empty-cell">
                          <span className="funding-empty-icon-circle" aria-hidden="true">
                            <Inbox size={20} />
                          </span>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  )
}
function formatDepositTime(raw: unknown): string {
  if (!raw) return "—"
  const d = new Date(String(raw))
  if (Number.isNaN(d.getTime())) return String(raw)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
function readError(reason: unknown) {
  return reason instanceof Error
    ? reason.message
    : t("Funding service unavailable. Please retry later.")
}
