import { Check, Copy, Download } from "lucide-react"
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
import { Button, Field, Panel, StateView } from "../../components/ui/Primitives"
import { t, useLocale } from "../../i18n"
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
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{
    key: string
    address?: FundingAddress
    error?: string
  } | null>(null)
  const [qr, setQr] = useState({ key: "", url: "" })
  const [qrError, setQrError] = useState("")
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
  return (
    <div className="container section funding-page">
      <div className="page-heading">
        <h1>{t("Deposit Crypto")}</h1>
      </div>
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
        <div className="stack">
          <Panel>
            <div className="deposit-panel-title">
              <span className="deposit-step">1</span>
              <h2>{t("Select asset & network")}</h2>
            </div>
            {catalogError ? (
              <div role="alert">
                <p>{catalogError}</p>
                <Button onClick={() => setReload((value) => value + 1)}>{t("Retry")}</Button>
              </div>
            ) : catalog?.token !== token ? (
              <p role="status">{t("Loading assets…")}</p>
            ) : !assets.length ? (
              <p role="status">{t("No deposit assets are currently available.")}</p>
            ) : (
              <div className="stack">
                {!asset && selection.asset ? (
                  <p role="status">
                    {t("This asset is not enabled for deposits. Select an available asset.")}
                  </p>
                ) : null}
                <div className="grid-2">
                  <Field label={t("Asset")}>
                    <FundingAssetSelect
                      assets={assets}
                      value={assetCode}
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
            )}
          </Panel>
          {asset && network ? (
            <Panel>
              <div className="deposit-panel-title">
                <span className="deposit-step">2</span>
                <h2>{t("Deposit details")}</h2>
                {network.isDefault ? (
                  <span className="funding-tag funding-tag-default">
                    {isZh ? "推荐网络" : "Recommended"}
                  </span>
                ) : null}
                {network.maintenanceMode ? (
                  <span className="funding-tag funding-tag-warn">
                    {isZh ? "暂停维护中" : "Under Maintenance"}
                  </span>
                ) : null}
              </div>
              {network.maintenanceMode ? (
                <div role="alert" className="funding-callout funding-callout-warn">
                  <strong>{isZh ? "网络维护通知：" : "Network Maintenance: "}</strong>
                  {isZh
                    ? `${network.displayName} (${network.networkCode}) 当前处于维护挂起状态，充值入口已临时关闭，请切换其他可用网络。`
                    : `${network.displayName} (${network.networkCode}) is currently under maintenance. Please select another network.`}
                </div>
              ) : addressError ? (
                <div role="alert">
                  <p>{addressError}</p>
                  <Button onClick={() => setRetry((value) => value + 1)}>{t("Retry")}</Button>
                </div>
              ) : !address ? (
                <p role="status">{t("Loading deposit address…")}</p>
              ) : (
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
                          <Download size={16} />
                          {t("Download QR code")}
                        </a>
                      </>
                    ) : (
                      <p role="status">{qrError || t("Generating QR code…")}</p>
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
                        {copiedField === "address" ? <Check size={18} /> : <Copy size={18} />}
                      </Button>
                    </div>
                    {address.memo ? (
                      <>
                        <strong>{t("Memo/Tag (required)")}</strong>
                        <div className="deposit-copy">
                          <code>{address.memo}</code>
                          <Button
                            tone="ghost"
                            aria-label={t("Copy memo/tag")}
                            onClick={() => void copy(address.memo, "memo")}
                          >
                            {copiedField === "memo" ? <Check size={18} /> : <Copy size={18} />}
                          </Button>
                        </div>
                        <p>
                          {t("Include this memo/tag with your transfer to receive the deposit.")}
                        </p>
                      </>
                    ) : null}
                    <p>
                      {t("Only send")} {assetCode} · {network.displayName} ({networkCode}
                      {t(")")}
                    </p>
                    <div className="deposit-facts">
                      <div>
                        <span>{t("Minimum deposit")}</span>
                        <strong>
                          {network.minDeposit} {assetCode}
                        </strong>
                      </div>
                      <div>
                        <span>{t("Required confirmations")}</span>
                        <strong>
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
                      {!network.nativeAsset && network.contractAddress ? (
                        <div>
                          <span>{isZh ? "合约尾号" : "Contract"}</span>
                          <strong title={network.contractAddress}>
                            {network.contractAddress.length > 10
                              ? `...${network.contractAddress.slice(-6)}`
                              : network.contractAddress}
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
              )}
            </Panel>
          ) : null}
          <Panel>
            <h2>{t("Deposit history")}</h2>
            {!assetCode || !networkCode ? (
              <p>{t("Choose an asset and network to view deposit records.")}</p>
            ) : history?.key !== key ? (
              <p role="status">{t("Loading records")}</p>
            ) : history.error ? (
              <div role="alert">
                <p>{history.error}</p>
                <Button onClick={() => setHistoryRevision((value) => value + 1)}>
                  {t("Retry deposit records")}
                </Button>
              </div>
            ) : history?.key === key && history.rows.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("Asset")}</th>
                      <th>{t("Amount")}</th>
                      <th>{t("Status")}</th>
                      <th>{t("Created")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.rows.map((row, index) => (
                      <tr key={String(row.id ?? index)}>
                        <td>{String(row.assetSymbol ?? row.asset ?? assetCode)}</td>
                        <td>{String(row.amount ?? "")}</td>
                        <td>{String(row.status ?? "")}</td>
                        <td>{String(row.createdAt ?? "")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>{t("No deposit records yet.")}</p>
            )}
          </Panel>
        </div>
      )}
    </div>
  )
}
function readError(reason: unknown) {
  return reason instanceof Error
    ? reason.message
    : t("Funding service unavailable. Please retry later.")
}
