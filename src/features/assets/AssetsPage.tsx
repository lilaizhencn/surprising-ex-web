import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  EyeOff,
  Inbox,
  Plus,
  Send,
  Shuffle,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { loadAssetScales } from "../../api/endpoints"
import { productLineLabels } from "../../components/layout/navigation"
import { AssetIcon, Panel, SearchField, StateView } from "../../components/ui/Primitives"
import { useRealtimeAssets } from "../../hooks/useRealtimeAssets"
import { t } from "../../i18n"
import { config } from "../../lib/config"
import { demoBalances } from "../../lib/demo"
import { readStoredValue } from "../../lib/storage"
import { formatFiatValue, useDisplayCurrency } from "../../state/currency"
import { currentAccountUserId, operatingAccountCapabilities, useSession } from "../../state/session"
import { type Balance, PRODUCT_LINES } from "../../types/domain"
import { TradeToast } from "../trading/TradePageOverlays"
import {
  aggregateAssets,
  allocationGradient,
  allocationSegments,
  assetAmount,
  productAccountKey,
  productAccounts,
} from "./assetPortfolio"
import "./AssetsPage.css"

const privacyKey = "surprising-ex.assets-hidden"
const STABLE_ASSETS = new Set(["USDT", "USDC", "USD", "BUSD", "DAI", "FDUSD"])

function truncateDisplayDecimal(raw: string, asset: string): string {
  if (!raw || raw === "—" || raw === "••••••") return raw
  const dot = raw.indexOf(".")
  if (dot < 0) return raw
  const maxDecimals = STABLE_ASSETS.has(asset.toUpperCase()) ? 4 : 8
  const intPart = raw.slice(0, dot)
  const fracPart = raw.slice(dot + 1, dot + 1 + maxDecimals).replace(/0+$/, "")
  if (!fracPart) return intPart === "-0" ? "0" : intPart
  return `${intPart}.${fracPart}`
}

export function AssetsPage({ account }: { readonly account: string | null }) {
  const [metadataError, setMetadataError] = useState<string | null>(null)
  const [hidden] = useState(() => readStoredValue(privacyKey) === "true")
  const [query, setQuery] = useState("")
  const [hideZero, setHideZero] = useState(false)
  const [assetScales, setAssetScales] = useState<Readonly<Record<string, string>>>({})
  const session = useSession()
  const displayCurrency = useDisplayCurrency()
  const capabilities = operatingAccountCapabilities(session)
  const realtime = useRealtimeAssets(session, assetScales)
  const scopeId = `${currentAccountUserId(session) ?? "guest"}:${account ?? "overview"}`
  const lastStableRef = useRef<{
    scope: string
    total: number | null
    allocation: ReturnType<typeof allocationSegments>
    positiveCount: number
    balances: readonly Balance[]
    estimatedByAsset: Map<string, number>
    loaded: boolean
  }>({
    scope: scopeId,
    total: null,
    allocation: [],
    positiveCount: 0,
    balances: [],
    estimatedByAsset: new Map(),
    loaded: false,
  })
  if (lastStableRef.current.scope !== scopeId) {
    lastStableRef.current = {
      scope: scopeId,
      total: null,
      allocation: [],
      positiveCount: 0,
      balances: [],
      estimatedByAsset: new Map(),
      loaded: false,
    }
  }
  const overview = !account || account === "overview"
  const isC2cScope = account === "c2c"
  const selectedLine = isC2cScope
    ? PRODUCT_LINES.spot
    : Object.values(PRODUCT_LINES).find((line) => productAccountKey(line) === account)
  const demo = config.demoDataEnabled && !session
  const products = demo ? [PRODUCT_LINES.spot] : realtime.products
  const readyProducts = demo ? [PRODUCT_LINES.spot] : realtime.readyProducts
  const scopeProducts = selectedLine
    ? products.filter((line) => line === selectedLine)
    : overview
      ? products
      : []
  const allReady =
    scopeProducts.length > 0 && scopeProducts.every((line) => readyProducts.includes(line))
  const scopeUnavailable = Boolean(
    !overview && (!selectedLine || (products.length > 0 && !products.includes(selectedLine))),
  )
  const allRows = session
    ? realtime.balances
    : demo
      ? demoBalances.map((row) => ({ ...row, accountType: "SPOT" }))
      : []
  const rows = allRows.filter((row) =>
    scopeProducts.some(
      (line) => productAccounts[line] === row.accountType && readyProducts.includes(line),
    ),
  )
  const rawBalances = aggregateAssets(rows)
  for (const row of rawBalances) {
    if (row.estimatedUsd !== null && Number.isFinite(row.estimatedUsd)) {
      lastStableRef.current.estimatedByAsset.set(row.asset, row.estimatedUsd)
    }
  }
  const stabilizedRawBalances: readonly Balance[] = rawBalances.map((row) => {
    if (row.estimatedUsd !== null && Number.isFinite(row.estimatedUsd)) return row
    const cached = lastStableRef.current.estimatedByAsset.get(row.asset)
    return cached !== undefined ? { ...row, estimatedUsd: cached } : row
  })
  if (allReady) {
    lastStableRef.current.loaded = true
    lastStableRef.current.balances = stabilizedRawBalances
  } else if (stabilizedRawBalances.length > 0 && lastStableRef.current.balances.length === 0) {
    lastStableRef.current.balances = stabilizedRawBalances
  }
  const balances =
    allReady || !lastStableRef.current.loaded
      ? stabilizedRawBalances
      : lastStableRef.current.balances
  const error = metadataError ?? realtime.error
  const valuedBalances = balances.filter((row) => row.estimatedUsd !== null)
  const rawTotal =
    allReady && !metadataError && balances.every((row) => row.estimatedUsd !== null)
      ? balances.reduce((sum, row) => sum + (row.estimatedUsd ?? 0), 0)
      : allReady && !metadataError && valuedBalances.length > 0
        ? valuedBalances.reduce((sum, row) => sum + (row.estimatedUsd ?? 0), 0)
        : null
  const rawAllocation =
    allReady && !metadataError && valuedBalances.length > 0
      ? allocationSegments(valuedBalances)
      : []
  const rawPositiveCount = valuedBalances.filter((row) => (row.estimatedUsd ?? 0) > 0).length
  if (rawTotal !== null) {
    lastStableRef.current.total = rawTotal
  }
  if (rawAllocation.length > 0) {
    lastStableRef.current.allocation = rawAllocation
    lastStableRef.current.positiveCount = rawPositiveCount
  } else if (allReady && balances.every((row) => row.estimatedUsd !== null)) {
    lastStableRef.current.allocation = []
    lastStableRef.current.positiveCount = 0
  }
  const total =
    rawTotal ??
    (lastStableRef.current.total !== null
      ? lastStableRef.current.total
      : scopeUnavailable
        ? 0
        : null)
  const allocation =
    rawAllocation.length > 0
      ? rawAllocation
      : lastStableRef.current.loaded
        ? lastStableRef.current.allocation
        : []
  const positiveAssetCount =
    rawAllocation.length > 0 ? rawPositiveCount : lastStableRef.current.positiveCount
  const transientValuationError =
    error === t("Valuation prices are unavailable or expired.") ||
    error === t("FX quote has expired")
  // Only show skeleton before initial data has ever loaded for this scope;
  // never flash back to skeleton during background refreshes or transient valuation hiccups.
  const layoutPending =
    !demo &&
    !lastStableRef.current.loaded &&
    !scopeUnavailable &&
    !metadataError &&
    !allReady &&
    (!error || transientValuationError)
  const [stableValuationWarning, setStableValuationWarning] = useState<string | null>(null)
  useEffect(() => {
    if (!transientValuationError || !error || layoutPending) {
      setStableValuationWarning(null)
      return
    }
    const timer = window.setTimeout(() => {
      setStableValuationWarning(error)
    }, 4000)
    return () => window.clearTimeout(timer)
  }, [transientValuationError, error, layoutPending])
  const alertError =
    error &&
    !transientValuationError &&
    error !== t("The service returned an unexpected response. Please refresh and try again.")
      ? error
      : null
  const [dismissedToast, setDismissedToast] = useState<{ message: string; at: number } | null>(null)
  const visibleToast =
    alertError &&
    (!dismissedToast ||
      dismissedToast.message !== alertError ||
      Date.now() - dismissedToast.at >= 30_000)
      ? alertError
      : null
  const dismissToast = useCallback(() => {
    if (visibleToast) setDismissedToast({ message: visibleToast, at: Date.now() })
  }, [visibleToast])
  const filtered = balances.filter(
    (row) =>
      row.asset.toLowerCase().includes(query.trim().toLowerCase()) &&
      (!hideZero || row.available !== 0 || row.locked !== 0 || row.estimatedUsd !== 0),
  )

  useEffect(() => {
    if (!session) return
    const controller = new AbortController()
    void loadAssetScales(controller.signal).then(
      (scales) => {
        if (!controller.signal.aborted) {
          setAssetScales(scales)
          setMetadataError(null)
        }
      },
      (reason) => {
        if (!controller.signal.aborted)
          setMetadataError(
            reason instanceof Error ? reason.message : t("Asset service unavailable"),
          )
      },
    )
    return () => controller.abort()
  }, [session])

  const formatFiat = (value: number | null, compact = false) => {
    if (hidden) return "••••••"
    if (metadataError) return formatFiatValue(0, displayCurrency, { compact })
    if (value === null || !Number.isFinite(value))
      return formatFiatValue(0, displayCurrency, { compact })
    return formatFiatValue(value, displayCurrency, { compact })
  }

  const exactAmount = (balance: Balance, kind: "available" | "locked" | "total") =>
    hidden ? "••••••" : metadataError ? "—" : assetAmount(balance, kind)
  const amount = (balance: Balance, kind: "available" | "locked" | "total") =>
    truncateDisplayDecimal(exactAmount(balance, kind), balance.asset)
  const fiatCell = (value: number | null) =>
    hidden ? "••••••" : value === null ? formatFiatValue(0, displayCurrency) : formatFiat(value)
  const isDerivativeScope = Boolean(
    !isC2cScope && selectedLine && selectedLine !== PRODUCT_LINES.spot,
  )
  const actions = (asset?: string) => {
    const queryString = asset ? `?asset=${encodeURIComponent(asset)}` : ""
    const joiner = queryString ? "&" : "?"
    if (isC2cScope) {
      return (
        <>
          <a className="asset-action-primary" href="/c2c">
            <Plus size={14} aria-hidden="true" />
            {t("C2C Trade")}
          </a>
          {capabilities.canTransfer ? (
            <a
              className="asset-action-secondary"
              href={`/assets/transfer${queryString}${joiner}from=SPOT`}
            >
              <Shuffle size={14} aria-hidden="true" />
              {t("Transfer")}
            </a>
          ) : null}
          <a className="asset-action-secondary" href="/c2c?tab=orders">
            <ArrowRight size={14} aria-hidden="true" />
            {t("C2C Orders")}
          </a>
        </>
      )
    }
    if (isDerivativeScope && selectedLine) {
      const accountCode = productAccounts[selectedLine]
      return (
        <>
          {capabilities.canTransfer ? (
            <>
              <a
                className="asset-action-primary"
                href={`/assets/transfer${queryString}${joiner}to=${accountCode}`}
              >
                <ArrowDownToLine size={14} aria-hidden="true" />
                {t("Transfer In")}
              </a>
              <a
                className="asset-action-secondary"
                href={`/assets/transfer${queryString}${joiner}from=${accountCode}`}
              >
                <ArrowUpFromLine size={14} aria-hidden="true" />
                {t("Transfer Out")}
              </a>
            </>
          ) : null}
        </>
      )
    }
    const transferQuery = selectedLine
      ? `${queryString || "?"}${queryString ? "&" : ""}from=${productAccounts[selectedLine]}`
      : queryString
    return (
      <>
        {capabilities.canDeposit ? (
          <a className="asset-action-primary" href={`/assets/deposit${queryString}`}>
            <Plus size={14} aria-hidden="true" />
            {t("Deposit")}
          </a>
        ) : null}
        {capabilities.canWithdraw ? (
          <a className="asset-action-secondary" href={`/assets/withdraw${queryString}`}>
            <Send size={14} aria-hidden="true" />
            {t("Withdraw")}
          </a>
        ) : null}
        {capabilities.canTransfer ? (
          <a className="asset-action-secondary" href={`/assets/transfer${transferQuery}`}>
            <Shuffle size={14} aria-hidden="true" />
            {t("Transfer")}
          </a>
        ) : null}
      </>
    )
  }

  return (
    <div className="account-content assets-page">
      <div className="page-heading">
        <div>
          <h1>
            {overview
              ? t("Overview")
              : isC2cScope
                ? `${t("C2C")} ${t("Assets")}`
                : selectedLine
                  ? `${t(productLineLabels[selectedLine])} ${t("Assets")}`
                  : t("Assets")}
          </h1>
        </div>
      </div>
      {demo ? (
        <div className="demo-banner">
          {t("Demo data: balances are for local visual checks only.")}
        </div>
      ) : null}
      {!overview && !selectedLine ? (
        <Panel>
          <StateView kind="error" message="Unknown asset account. Choose an account to continue." />
        </Panel>
      ) : (
        <>
          {visibleToast ? <TradeToast message={visibleToast} error onClose={dismissToast} /> : null}
          <div className="asset-overview-grid">
            <Panel className="balance-hero">
              <div className="eyebrow">{t("Estimated equity")}</div>
              <div
                className={`balance-number mono${layoutPending || total !== null || hidden ? "" : " is-fallback"}`}
              >
                <span
                  className="balance-number-value"
                  title={
                    !hidden && total !== null ? formatFiatValue(total, displayCurrency) : undefined
                  }
                >
                  {hidden ? (
                    <span role="img" aria-label={t("Balances hidden")}>
                      ••••••
                    </span>
                  ) : total !== null ? (
                    formatFiatValue(total, displayCurrency, { compact: true })
                  ) : layoutPending ? (
                    <span className="asset-value-skeleton" aria-hidden="true" />
                  ) : (
                    formatFiatValue(0, displayCurrency)
                  )}
                </span>
              </div>
              <p className="assets-valuation-note">
                {stableValuationWarning ??
                  t("USD estimates include unrealized PnL for derivatives.")}
              </p>
              {!capabilities.canTransfer && !capabilities.canDeposit ? (
                <div className="assets-permission-banner" role="status">
                  {capabilities.isFrozen
                    ? t("This sub-account is frozen. Fund operations are disabled.")
                    : t("This sub-account is read-only. Fund operations are disabled.")}
                </div>
              ) : (
                <div className="balance-actions">{actions()}</div>
              )}
            </Panel>
            <Panel className="distribution">
              <h2>{t("Asset distribution")}</h2>
              {hidden ? (
                <div className="assets-private-state" role="status">
                  <EyeOff size={25} aria-hidden="true" />
                  <p>{t("Balances and allocation are hidden.")}</p>
                </div>
              ) : allocation.length > 0 ? (
                <div className="asset-distribution-content">
                  <div
                    className="donut"
                    style={{ background: allocationGradient(allocation) }}
                    role="img"
                    aria-label={t("Asset distribution")}
                  >
                    <span>
                      <strong>{positiveAssetCount}</strong>
                      <small>{t("Assets")}</small>
                    </span>
                  </div>
                  <div className="distribution-rows">
                    {allocation.map((segment) => (
                      <div className="distribution-row" key={segment.asset}>
                        <span className="distribution-asset">
                          <i className="dot" style={{ background: segment.color }} />
                          {t(segment.asset)}
                        </span>
                        <span className="distribution-value">
                          <strong>{segment.percent.toFixed(1)}%</strong>
                          <small className="mono">
                            {formatFiatValue(segment.value, displayCurrency, { compact: true })}
                          </small>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : layoutPending ? (
                <div
                  className="asset-distribution-skeleton"
                  role="status"
                  aria-label={t("Loading balances")}
                >
                  <span />
                  <span />
                  <span />
                </div>
              ) : (
                <div className="assets-empty-icon-box" aria-hidden="true">
                  <span className="assets-empty-icon-circle">
                    <Inbox size={22} />
                  </span>
                </div>
              )}
            </Panel>
          </div>
          {overview ? (
            <section className="assets-section" aria-labelledby="assets-products-heading">
              <div className="assets-section-heading">
                <h2 id="assets-products-heading">{t("Assets by product line")}</h2>
                <a className="route-link assets-ledger-link" href="/assets/ledger">
                  {t("View ledger")}
                  <ArrowRight size={15} aria-hidden="true" />
                </a>
              </div>
              <div className="asset-product-grid">
                {Object.values(PRODUCT_LINES).map((line) => {
                  const ready = readyProducts.includes(line)
                  const lineRows = allRows.filter(
                    (row) => row.accountType === productAccounts[line],
                  )
                  const valuedLineRows = lineRows.filter((row) => row.estimatedUsd !== null)
                  const value =
                    ready && !metadataError && valuedLineRows.length > 0
                      ? valuedLineRows.reduce((sum, row) => sum + (row.estimatedUsd ?? 0), 0)
                      : ready && !metadataError && lineRows.length === 0
                        ? 0
                        : null
                  return (
                    <a
                      className="asset-product-card"
                      href={`/assets?account=${productAccountKey(line)}`}
                      key={line}
                    >
                      <span>{t(productLineLabels[line])}</span>
                      <strong
                        className="mono"
                        title={
                          !hidden && ready && value !== null
                            ? formatFiatValue(value, displayCurrency)
                            : undefined
                        }
                      >
                        {hidden
                          ? "••••••"
                          : ready && value !== null
                            ? formatFiatValue(value, displayCurrency, { compact: true })
                            : formatFiatValue(0, displayCurrency)}
                      </strong>
                      <small>
                        {t(
                          ready
                            ? "Account data synced"
                            : products.includes(line)
                              ? "Syncing"
                              : products.length
                                ? "Not enabled"
                                : "Loading",
                        )}
                      </small>
                    </a>
                  )
                })}
              </div>
            </section>
          ) : null}
          <section
            className="assets-section assets-balance-section"
            aria-labelledby="assets-balances-heading"
            aria-busy={layoutPending || undefined}
          >
            <div className="assets-section-heading assets-balance-heading">
              <h2 id="assets-balances-heading">{t("Currency asset details")}</h2>
              <div className="assets-balance-filters">
                <SearchField value={query} onChange={setQuery} placeholder={t("Search assets")} />
                <label className="assets-zero-filter">
                  <input
                    type="checkbox"
                    checked={hideZero}
                    onChange={(event) => setHideZero(event.target.checked)}
                  />
                  {t("Hide zero balances")}
                </label>
              </div>
            </div>
            <section
              className="table-wrap assets-desktop-balances"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrollability for horizontally overflowing data tables
              tabIndex={0}
              aria-labelledby="assets-balances-heading"
            >
              <table className="data-table asset-account-table">
                <thead>
                  <tr>
                    <th scope="col">{t("Asset")}</th>
                    <th scope="col">{t("Total balance")}</th>
                    <th scope="col">{t("Available")}</th>
                    <th scope="col">{t("Frozen")}</th>
                    <th scope="col">
                      {t("Estimated value")} ({displayCurrency.code})
                    </th>
                    <th scope="col">{t("Action")}</th>
                  </tr>
                </thead>
                <tbody>
                  {layoutPending ? (
                    [0, 1, 2, 3].map((row) => (
                      <tr key={row}>
                        <td colSpan={6}>
                          <span className="asset-table-skeleton" />
                        </td>
                      </tr>
                    ))
                  ) : filtered.length === 0 ? (
                    <tr>
                      <td colSpan={6}>
                        <div className="assets-empty-icon-box">
                          <span className="assets-empty-icon-circle" aria-hidden="true">
                            <Inbox size={22} />
                          </span>
                          {query || hideZero ? (
                            <button
                              type="button"
                              className="button button-outline assets-reset-btn"
                              onClick={() => {
                                setQuery("")
                                setHideZero(false)
                              }}
                            >
                              {t("Reset filters")}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filtered.map((balance) => (
                      <tr key={balance.asset}>
                        <td>
                          <span className="market-name">
                            <AssetIcon asset={balance.asset} />
                            <strong>{balance.asset}</strong>
                          </span>
                        </td>
                        <td
                          className="mono"
                          title={hidden ? undefined : exactAmount(balance, "total")}
                        >
                          {amount(balance, "total")}
                        </td>
                        <td
                          className="mono"
                          title={hidden ? undefined : exactAmount(balance, "available")}
                        >
                          {amount(balance, "available")}
                        </td>
                        <td
                          className="mono"
                          title={hidden ? undefined : exactAmount(balance, "locked")}
                        >
                          {amount(balance, "locked")}
                        </td>
                        <td
                          className="mono"
                          title={
                            !hidden && balance.estimatedUsd !== null
                              ? formatFiatValue(balance.estimatedUsd, displayCurrency)
                              : undefined
                          }
                        >
                          {fiatCell(balance.estimatedUsd)}
                        </td>
                        <td>
                          <div className="asset-row-actions">{actions(balance.asset)}</div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>
            {layoutPending || filtered.length > 0 ? (
              <ul className="assets-mobile-balances">
                {layoutPending
                  ? [0, 1, 2, 3].map((row) => (
                      <li className="asset-balance-card asset-balance-skeleton-card" key={row}>
                        <span className="asset-table-skeleton" />
                        <span className="asset-table-skeleton" />
                        <span className="asset-table-skeleton" />
                      </li>
                    ))
                  : filtered.map((balance) => (
                      <li className="asset-balance-card" key={balance.asset}>
                        <div className="asset-balance-card-heading">
                          <span className="market-name">
                            <AssetIcon asset={balance.asset} />
                            <strong>{balance.asset}</strong>
                          </span>
                          <span className="mono">{fiatCell(balance.estimatedUsd)}</span>
                        </div>
                        <dl>
                          {(["total", "available", "locked"] as const).map((kind) => (
                            <div
                              key={kind}
                              data-wide={amount(balance, kind).length >= 16 || undefined}
                            >
                              <dt>
                                {t(
                                  kind === "total"
                                    ? "Total balance"
                                    : kind === "available"
                                      ? "Available"
                                      : "Frozen",
                                )}
                              </dt>
                              <dd className="mono">{amount(balance, kind)}</dd>
                            </div>
                          ))}
                        </dl>
                        <div className="asset-row-actions">{actions(balance.asset)}</div>
                      </li>
                    ))}
              </ul>
            ) : (
              <div className="assets-mobile-balances">
                <Panel>
                  <div className="assets-empty-icon-box">
                    <span className="assets-empty-icon-circle" aria-hidden="true">
                      <Inbox size={22} />
                    </span>
                    {query || hideZero ? (
                      <button
                        type="button"
                        className="button button-outline assets-reset-btn"
                        onClick={() => {
                          setQuery("")
                          setHideZero(false)
                        }}
                      >
                        {t("Reset filters")}
                      </button>
                    ) : null}
                  </div>
                </Panel>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
