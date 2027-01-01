import {
  ArrowDownLeft,
  ArrowUpRight,
  ExternalLink,
  Gift,
  Inbox,
  RotateCcw,
  Search,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import {
  loadAccountLedgerPage,
  loadAssetScales,
  loadDepositHistory,
  loadFundingPaymentsPage,
  loadMarkets,
  loadMyTrades,
  loadOrderHistory,
  loadProductLedgerPage,
  loadTransferHistoryPage,
  loadWithdrawalHistory,
} from "../../api/endpoints"
import { mapMarket } from "../../api/mappers"
import { productLineLabels } from "../../components/layout/navigation"
import { DatePicker } from "../../components/ui/DatePicker"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { AssetIcon, Button, Field, Panel, StateView } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { currentAccountUserId, useSession } from "../../state/session"
import type { Market } from "../../types/domain"
import { PRODUCT_LINES, type ProductLine } from "../../types/domain"
import { OrderHistoryTable } from "../orders/OrderHistoryTable"
import { TradeFillTable } from "../orders/TradeFillTable"
import { units } from "../trading/TradingAccountTables"
import "./LedgerPage.css"

type Category =
  | "funding-ledger"
  | "product-ledger"
  | "delivery-ledger"
  | "option-exercise"
  | "transfer"
  | "deposit"
  | "withdrawal"
  | "external-transfer"
  | "funding-payment"
  | "order"
  | "trade"
type Row = Readonly<Record<string, unknown>> & {
  amount?: unknown
  amountUnits?: unknown
  balanceAfterUnits?: unknown
  createdAt?: unknown
  entryId?: unknown
  id?: unknown
  orderId?: unknown
  paymentId?: unknown
  quantitySteps?: unknown
  reason?: unknown
  referenceId?: unknown
  referenceType?: unknown
  status?: unknown
  transactionId?: unknown
  transferId?: unknown
  updatedAt?: unknown
  asset?: unknown
  currency?: unknown
  instrumentId?: unknown
}

export function LedgerPage() {
  const session = useSession()
  const requestVersion = useRef(0)
  const [initial] = useState(() => new URLSearchParams(window.location.search))
  const [category, setCategory] = useState<Category>(() =>
    ["trade", "order"].includes(initial.get("category") ?? "")
      ? (initial.get("category") as "trade" | "order")
      : initial.get("category") === "option-exercise"
        ? "option-exercise"
        : initial.get("category") === "delivery-ledger"
          ? "delivery-ledger"
          : "funding-ledger",
  )
  const [line, setLine] = useState<ProductLine>(() =>
    initial.get("category") === "option-exercise"
      ? PRODUCT_LINES.option
      : initial.get("category") === "delivery-ledger"
        ? initial.get("productLine") === PRODUCT_LINES.coinMDelivery
          ? PRODUCT_LINES.coinMDelivery
          : PRODUCT_LINES.usdMDelivery
        : PRODUCT_LINES.spot,
  )
  const settlementCash = category === "delivery-ledger" || category === "option-exercise"
  const [asset, setAsset] = useState("")
  const [instrumentId, setInstrumentId] = useState("")
  const [referenceType, setReferenceType] = useState("")
  const [status, setStatus] = useState("")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [activePreset, setActivePreset] = useState<"today" | "1" | "7" | "30" | "90" | "all" | "">(
    "all",
  )
  const queryScope = JSON.stringify([
    currentAccountUserId(session),
    session?.sessionKey,
    category,
    line,
    asset,
    referenceType,
    instrumentId,
    status,
    from,
    to,
  ])
  const [records, setRecords] = useState<{
    scope: string
    rows: readonly Row[]
    nextCursor: string | null
  }>({ scope: "", rows: [], nextCursor: null })
  const rows = records.scope === queryScope ? records.rows : []
  const nextCursor = records.scope === queryScope ? records.nextCursor : null
  const [assetScales, setAssetScales] = useState<Readonly<Record<string, string>>>({})
  const [markets, setMarkets] = useState<readonly Market[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [revision, setRevision] = useState(0)
  const [_referenceOptions, setReferenceOptions] = useState<readonly string[]>([])
  useEffect(() => {
    void loadAssetScales().then(setAssetScales, () => {})
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    void loadMarkets(line, controller.signal).then(
      (rows) => {
        if (!controller.signal.aborted) setMarkets(rows.map(mapMarket))
      },
      () => {
        if (!controller.signal.aborted) setMarkets([])
      },
    )
    return () => controller.abort()
  }, [line])
  const fetchPage = async (
    cursor?: string,
  ): Promise<{ rows: readonly Row[]; nextCursor: string | null }> => {
    if (category === "option-exercise") {
      const page = await loadProductLedgerPage(
        PRODUCT_LINES.option,
        asset,
        "OPTION_EXERCISE",
        cursor,
      )
      return { rows: page.entries, nextCursor: page.nextCursor }
    }
    if (category === "funding-ledger") {
      const page = await loadAccountLedgerPage(asset, referenceType, cursor)
      return { rows: page.entries, nextCursor: page.nextCursor }
    }
    if (category === "product-ledger" || category === "delivery-ledger") {
      const page = await loadProductLedgerPage(
        line,
        asset,
        category === "delivery-ledger" ? "DELIVERY_SETTLEMENT" : referenceType,
        cursor,
      )
      return { rows: page.entries, nextCursor: page.nextCursor }
    }
    if (category === "transfer") {
      const page = await loadTransferHistoryPage(line, asset, cursor)
      return { rows: page.transfers, nextCursor: page.nextCursor }
    }
    if (category === "funding-payment") {
      if (!session) return { rows: [], nextCursor: null }
      const page = await loadFundingPaymentsPage(
        currentAccountUserId(session),
        instrumentId.trim(),
        line,
        cursor,
      )
      return { rows: page.payments, nextCursor: page.nextCursor }
    }
    if (category === "trade" && session) {
      const page = await loadMyTrades(currentAccountUserId(session), instrumentId, line, {
        startTime: dateStart(from),
        endTime: dateEnd(to),
        cursor,
      })
      return { rows: page.trades, nextCursor: page.nextCursor }
    }
    if (category === "order") {
      const page = await loadOrderHistory(
        instrumentId,
        line,
        dateStart(from),
        dateEnd(to),
        cursor,
        status || undefined,
      )
      return { rows: page.orders, nextCursor: page.nextCursor }
    }
    if (cursor) return { rows: [], nextCursor: null }
    if (category === "external-transfer") {
      const [deposits, withdrawals] = await Promise.all([
        loadDepositHistory(asset),
        loadWithdrawalHistory(asset),
      ])
      const rows: Row[] = [
        ...deposits.map((row) => ({ ...row, referenceType: "DEPOSIT" })),
        ...withdrawals.map((row) => ({ ...row, referenceType: "WITHDRAWAL" })),
      ]
      rows.sort(
        (left, right) =>
          Date.parse(String(right.createdAt ?? "")) - Date.parse(String(left.createdAt ?? "")),
      )
      return { rows, nextCursor: null }
    }
    const result: readonly Row[] =
      category === "deposit" ? await loadDepositHistory(asset) : await loadWithdrawalHistory(asset)
    return { rows: result, nextCursor: null }
  }
  useEffect(() => {
    ++requestVersion.current
    if (!session) return
    let active = true
    setLoading(true)
    setError("")
    void fetchPage()
      .then(
        (page) => {
          if (active) {
            setRecords({ scope: queryScope, rows: page.rows, nextCursor: page.nextCursor })
          }
        },
        (reason: unknown) => {
          if (active) {
            setRecords({ scope: queryScope, rows: [], nextCursor: null })
            setError(
              reason instanceof Error
                ? reason.message
                : t("Request failed. Please try again later."),
            )
          }
        },
      )
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [queryScope, revision])
  const loadMore = () => {
    if (!nextCursor || loading) return
    const version = requestVersion.current
    setLoading(true)
    void fetchPage(nextCursor)
      .then(
        (page) => {
          if (version !== requestVersion.current) return
          setRecords((current) => {
            if (current.scope !== queryScope) return current
            const combined = [...current.rows, ...page.rows]
            const unique =
              category === "order"
                ? [...new Map(combined.map((row) => [String(row["orderId"]), row])).values()]
                : combined
            return { scope: queryScope, rows: unique, nextCursor: page.nextCursor }
          })
        },
        (reason: unknown) => {
          if (version === requestVersion.current)
            setError(
              reason instanceof Error
                ? reason.message
                : t("Request failed. Please try again later."),
            )
        },
      )
      .finally(() => {
        if (version === requestVersion.current) setLoading(false)
      })
  }
  const visible = rows.filter((row) => {
    const created = new Date(String(row.createdAt ?? row["eventTime"] ?? row.updatedAt ?? ""))
    if (from && (!Number.isFinite(created.getTime()) || created.getTime() < (dateStart(from) ?? 0)))
      return false
    if (to && (!Number.isFinite(created.getTime()) || created.getTime() > (dateEnd(to) ?? 0)))
      return false
    if (asset && String(row.asset ?? row.currency ?? "").toUpperCase() !== asset.toUpperCase())
      return false
    if (
      instrumentId &&
      !String(row.instrumentId ?? "").includes(instrumentId.trim()) &&
      category !== "funding-payment"
    )
      return false
    if (status && String(row.status ?? "").toUpperCase() !== status.toUpperCase()) return false
    if (
      referenceType &&
      String(row.referenceType ?? "").toUpperCase() !== referenceType.toUpperCase()
    )
      return false
    return true
  })
  const referenceTypes = [
    ...new Set([
      ...STANDARD_REFERENCE_TYPES,
      ...rows.map((row) => String(row.referenceType ?? "")).filter(Boolean),
    ]),
  ]
  const statuses =
    category === "order"
      ? ["FILLED", "CANCELED", "REJECTED"]
      : [
          ...new Set([
            ...(STANDARD_STATUSES[category] ?? []),
            ...rows.map((row) => String(row.status ?? "")).filter(Boolean),
          ]),
        ]
  const showReferenceType = ["funding-ledger", "product-ledger"].includes(category)
  const showStatus =
    ["transfer", "deposit", "withdrawal", "external-transfer", "order", "trade"].includes(
      category,
    ) && statuses.length > 0
  useEffect(() => {
    if (!showReferenceType) return
    setReferenceOptions((current) => [...new Set([...current, ...referenceTypes])])
  }, [showReferenceType, referenceTypes.join("|")])
  const applyPreset = (preset: "today" | "1" | "7" | "30" | "90" | "all") => {
    setActivePreset(preset)
    if (preset === "all") {
      setFrom("")
      setTo("")
      return
    }
    const today = todayDate()
    if (preset === "today") {
      setFrom(today)
      setTo(today)
      return
    }
    const days = Number(preset)
    const end = new Date()
    const start = new Date(end.getTime() - days * 86_400_000)
    setFrom(start.toISOString().slice(0, 10))
    setTo(today)
  }
  const resetFilters = () => {
    setAsset("")
    setInstrumentId("")
    setReferenceType("")
    setStatus("")
    setFrom("")
    setTo("")
    setActivePreset("all")
  }
  const showBalanceAfter =
    settlementCash || category === "funding-ledger" || category === "product-ledger"
  const columnCount =
    5 + (showStatus ? 1 : 0) + (settlementCash ? 1 : 0) + (showBalanceAfter ? 1 : 0)
  return (
    <div className="account-content ledger-page">
      <Panel className="ledger-filter-panel">
        <div className="ledger-filters-grid">
          <Field label={t("Record type")}>
            <DropdownSelect
              aria-label={t("Record type")}
              value={category}
              onChange={(event) => {
                const next = event.target.value as Category
                setCategory(next)
                if (next === "option-exercise") setLine(PRODUCT_LINES.option)
                if (
                  next === "delivery-ledger" &&
                  line !== PRODUCT_LINES.usdMDelivery &&
                  line !== PRODUCT_LINES.coinMDelivery
                )
                  setLine(PRODUCT_LINES.usdMDelivery)
                if (
                  next === "funding-payment" &&
                  line !== PRODUCT_LINES.usdMPerpetual &&
                  line !== PRODUCT_LINES.coinMPerpetual
                )
                  setLine(PRODUCT_LINES.usdMPerpetual)
                setReferenceType("")
                setAsset("")
                setStatus("")
                setInstrumentId("")
              }}
            >
              <option value="funding-ledger">{t("Funding account ledger")}</option>
              <option value="product-ledger">{t("Product account ledger")}</option>
              <option value="delivery-ledger">{t("Delivery cash ledger")}</option>
              <option value="option-exercise">{t("Option exercise cash ledger")}</option>
              <option value="transfer">{t("Internal transfers")}</option>
              <option value="deposit">{t("Deposits")}</option>
              <option value="withdrawal">{t("Withdrawals")}</option>
              <option value="external-transfer">{t("External transfers")}</option>
              <option value="funding-payment">{t("Funding payments")}</option>
              <option value="order">{t("Orders")}</option>
              <option value="trade">{t("Trades")}</option>
            </DropdownSelect>
          </Field>
          {!["funding-ledger", "deposit", "withdrawal", "external-transfer"].includes(category) ? (
            <Field label={t("Product line")}>
              <DropdownSelect
                aria-label={t("Product line")}
                value={line}
                onChange={(event) => setLine(event.target.value as ProductLine)}
              >
                {(Object.values(PRODUCT_LINES) as ProductLine[])
                  .filter((value) =>
                    category === "option-exercise"
                      ? value === PRODUCT_LINES.option
                      : category === "delivery-ledger"
                        ? value === PRODUCT_LINES.usdMDelivery ||
                          value === PRODUCT_LINES.coinMDelivery
                        : category === "funding-payment"
                          ? value === PRODUCT_LINES.usdMPerpetual ||
                            value === PRODUCT_LINES.coinMPerpetual
                          : true,
                  )
                  .map((value) => (
                    <option key={value} value={value}>
                      {t(productLineLabels[value])}
                    </option>
                  ))}
              </DropdownSelect>
            </Field>
          ) : null}
          {category !== "trade" && category !== "order" ? (
            <Field label={t("Asset")}>
              <DropdownSelect
                aria-label={t("Asset")}
                value={asset}
                onChange={(event) => setAsset(event.target.value)}
                searchable
                searchPlaceholder={t("Search by asset name")}
                noResultsLabel={t("No matches")}
                maxMenuWidth={280}
                renderOption={(option) => (
                  <span className="ledger-asset-option">
                    {option.value ? <AssetIcon asset={option.value} /> : null}
                    {option.label}
                  </span>
                )}
              >
                <option value="">{t("All assets")}</option>
                {Object.keys(assetScales)
                  .sort()
                  .map((value) => (
                    <option key={value} value={value} data-search={value}>
                      {value}
                    </option>
                  ))}
              </DropdownSelect>
            </Field>
          ) : null}
          {["order", "trade", "funding-payment"].includes(category) ? (
            <Field label={t("Trading pair")}>
              <DropdownSelect
                aria-label={t("Trading pair")}
                value={instrumentId}
                onChange={(event) => setInstrumentId(event.target.value)}
                searchable
                searchPlaceholder={t("Search trading pair")}
                noResultsLabel={t("No matches")}
              >
                <option value="">{t("All pairs")}</option>
                {markets.map((market) => (
                  <option
                    key={market.instrumentId}
                    value={market.instrumentId}
                    data-search={market.symbol}
                  >
                    {market.symbol} · {market.instrumentId}
                  </option>
                ))}
              </DropdownSelect>
            </Field>
          ) : null}
          {showReferenceType ? (
            <Field label={t("Reference type")}>
              <DropdownSelect
                aria-label={t("Reference type")}
                value={referenceType}
                onChange={(event) => setReferenceType(event.target.value)}
              >
                <option value="">{t("All types")}</option>
                {referenceTypes.map((value) => (
                  <option key={value} value={value}>
                    {t(referenceTypeLabel(value))}
                  </option>
                ))}
              </DropdownSelect>
            </Field>
          ) : null}
          {showStatus ? (
            <Field label={t("Status")}>
              <DropdownSelect
                aria-label={t("Status")}
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="">{t("All statuses")}</option>
                {statuses.map((value) => (
                  <option key={value} value={value}>
                    {t(statusLabel(value))}
                  </option>
                ))}
              </DropdownSelect>
            </Field>
          ) : null}
          <Field label={t("From")}>
            <DatePicker
              label={t("From")}
              value={from}
              onChange={(next) => {
                setFrom(next)
                setActivePreset("")
              }}
              min="2000-01-01"
              max={todayDate()}
            />
          </Field>
          <Field label={t("To")}>
            <DatePicker
              label={t("To")}
              value={to}
              onChange={(next) => {
                setTo(next)
                setActivePreset("")
              }}
              min="2000-01-01"
              max={todayDate()}
            />
          </Field>
        </div>
        <div className="ledger-time-bar">
          <fieldset className="ledger-time-presets" aria-label={t("Time range")}>
            {(
              [
                { id: "today", label: t("Today") },
                { id: "1", label: "24H" },
                { id: "7", label: "7D" },
                { id: "30", label: "30D" },
                { id: "90", label: "90D" },
                { id: "all", label: t("All") },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`ledger-preset-btn${activePreset === preset.id ? " active" : ""}`}
                onClick={() => applyPreset(preset.id)}
              >
                {preset.label}
              </button>
            ))}
          </fieldset>
          <div className="ledger-time-actions">
            <button type="button" className="ledger-reset-btn" onClick={resetFilters}>
              <RotateCcw size={13} aria-hidden="true" /> {t("Reset")}
            </button>
            <Button
              className="ledger-search-btn"
              loading={loading}
              onClick={() => setRevision((value) => value + 1)}
            >
              <Search size={14} aria-hidden="true" />
              {t("Search")}
            </Button>
          </div>
        </div>
      </Panel>
      {error ? (
        <Panel>
          <StateView kind="error" message={error} retry={() => setRevision((value) => value + 1)} />
        </Panel>
      ) : null}
      {category === "order" && visible.length > 0 ? (
        <OrderHistoryTable
          rows={visible}
          markets={Object.fromEntries(
            markets.map((market) => [`${market.productLine}:${market.instrumentId}`, market]),
          )}
          scales={assetScales}
          productLine={line}
        />
      ) : category === "trade" && visible.length > 0 ? (
        <TradeFillTable
          rows={visible}
          markets={Object.fromEntries(
            markets.map((market) => [`${market.productLine}:${market.instrumentId}`, market]),
          )}
          scales={assetScales}
        />
      ) : (
        <Panel
          className={`ledger-table-panel${loading && visible.length > 0 ? " is-refreshing" : ""}`}
        >
          <div className={settlementCash ? "table-wrap delivery-ledger-table" : "table-wrap"}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t("Time")}</th>
                  <th>{t("Direction / Type")}</th>
                  <th>{t("Asset")}</th>
                  <th>{t("Amount")}</th>
                  {showBalanceAfter ? <th>{t("Balance after")}</th> : null}
                  {showStatus ? <th>{t("Status")}</th> : null}
                  {settlementCash ? <th>{t("Instrument ID")}</th> : null}
                  <th>{t("Reference")}</th>
                </tr>
              </thead>
              <tbody>
                {loading && visible.length === 0 ? (
                  [0, 1, 2, 3, 4].map((idx) => (
                    <tr key={idx}>
                      {Array.from({ length: columnCount }, (_, c) => (
                        <td key={c}>
                          <span
                            className="ledger-skeleton-bar"
                            style={{ width: `${48 + ((idx * 17 + c * 19) % 42)}%` }}
                          />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : visible.length === 0 ? (
                  <tr>
                    <td colSpan={columnCount} className="ledger-empty-cell">
                      <span className="ledger-empty-icon-circle" aria-hidden="true">
                        <Inbox size={22} />
                      </span>
                    </td>
                  </tr>
                ) : (
                  visible.map((row, index) => {
                    const assetCode = String(row.asset ?? row.currency ?? "")
                    const formattedAmt =
                      row.amountUnits != null
                        ? units(row.amountUnits, assetCode, assetScales)
                        : String(row.amount ?? row.quantitySteps ?? "—")
                    const numericAmt = Number(formattedAmt.replace(/[^0-9.-]/g, ""))
                    const isOutflow =
                      numericAmt < 0 ||
                      String(row.referenceType ?? category)
                        .toUpperCase()
                        .includes("WITHDRAW") ||
                      String(row.referenceType ?? "")
                        .toUpperCase()
                        .includes("OUT")
                    const isInflow =
                      !isOutflow &&
                      (numericAmt > 0 ||
                        String(row.referenceType ?? category)
                          .toUpperCase()
                          .includes("DEPOSIT") ||
                        String(row.referenceType ?? "")
                          .toUpperCase()
                          .includes("IN"))
                    const signedDisplay =
                      formattedAmt === "—"
                        ? "—"
                        : isOutflow && !formattedAmt.startsWith("-")
                          ? `-${formattedAmt}`
                          : isInflow &&
                              !formattedAmt.startsWith("+") &&
                              !formattedAmt.startsWith("-")
                            ? `+${formattedAmt}`
                            : formattedAmt
                    const statusRaw = String(row.status ?? "").toUpperCase()
                    const statusTone = [
                      "COMPLETED",
                      "SUCCESS",
                      "CONFIRMED",
                      "FILLED",
                      "PAID",
                    ].includes(statusRaw)
                      ? "positive"
                      : ["PENDING", "PROCESSING", "TRIGGERING"].includes(statusRaw)
                        ? "warning"
                        : ["FAILED", "REJECTED"].includes(statusRaw)
                          ? "negative"
                          : "neutral"
                    return (
                      <tr
                        key={String(
                          row.entryId ??
                            row.transferId ??
                            row.paymentId ??
                            row.orderId ??
                            row.id ??
                            index,
                        )}
                      >
                        <td className="mono">{formatDate(row.createdAt ?? row.updatedAt)}</td>
                        <td>
                          {(() => {
                            const refRaw = String(row.referenceType ?? row.reason ?? category)
                            const isRebate = /AFFILIATE|COMMISSION|REBATE|REFERRAL|返佣|邀请/i.test(
                              refRaw,
                            )
                            return (
                              <span className="ledger-type-cell">
                                <span
                                  className={`ledger-dir-pill ${isInflow ? "inflow" : isOutflow ? "outflow" : "neutral"}`}
                                >
                                  {isInflow ? (
                                    <ArrowDownLeft size={12} aria-hidden="true" />
                                  ) : isOutflow ? (
                                    <ArrowUpRight size={12} aria-hidden="true" />
                                  ) : null}
                                  {t(referenceTypeLabel(refRaw))}
                                </span>
                                {isRebate ? (
                                  <a
                                    className="ledger-rebate-link"
                                    href="/affiliate"
                                    title={t("查看邀请返佣明细")}
                                  >
                                    <Gift size={12} aria-hidden="true" />
                                    <span>{t("返佣详情")}</span>
                                    <ExternalLink size={11} aria-hidden="true" />
                                  </a>
                                ) : null}
                              </span>
                            )
                          })()}
                        </td>
                        <td>
                          <span className="ledger-asset-cell">
                            {assetCode ? <AssetIcon asset={assetCode} /> : null}
                            <strong>{assetCode || "—"}</strong>
                          </span>
                        </td>
                        <td
                          className={`mono ${isInflow ? "ledger-amount-pos" : isOutflow ? "ledger-amount-neg" : ""}`}
                        >
                          {signedDisplay}
                        </td>
                        {showBalanceAfter ? (
                          <td className="mono">
                            {row.balanceAfterUnits != null
                              ? units(row.balanceAfterUnits, assetCode, assetScales)
                              : "—"}
                          </td>
                        ) : null}
                        {showStatus ? (
                          <td>
                            <span className={`ledger-status-pill ${statusTone}`}>
                              {t(statusLabel(statusRaw))}
                            </span>
                          </td>
                        ) : null}
                        {settlementCash ? (
                          <td className="mono">{String(row.instrumentId ?? "—")}</td>
                        ) : null}
                        <td className="mono">
                          {String(
                            row.referenceId ??
                              row.transactionId ??
                              row.instrumentId ??
                              row.orderId ??
                              "—",
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      {!loading && settlementCash && visible.length ? (
        <div className="delivery-ledger-cards">
          {visible.map((row) => (
            <Panel key={String(row.entryId)} className="delivery-ledger-record">
              <strong className="mono">
                {units(row.amountUnits, String(row.asset ?? ""), assetScales)}
              </strong>
              <span>
                {t(category === "option-exercise" ? "Option exercise" : "Delivery settlement")} ·{" "}
                {formatDate(row.createdAt)}
              </span>
              <span>
                {t("Instrument ID")}: {String(row.instrumentId ?? "—")}
              </span>
              <span>
                {t("Balance after")}:{" "}
                <span className="mono">
                  {units(row.balanceAfterUnits, String(row.asset ?? ""), assetScales)}
                </span>
              </span>
              <span className="delivery-ledger-reference mono">
                {t("Reference")}: {String(row.referenceId ?? "—")}
              </span>
            </Panel>
          ))}
        </div>
      ) : null}
      {nextCursor ? (
        <div className="ledger-load-more">
          <Button tone="outline" loading={loading} onClick={loadMore}>
            {t("Load more")}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function dateStart(value: string): number | undefined {
  return value ? new Date(`${value}T00:00:00`).getTime() : undefined
}
function dateEnd(value: string): number | undefined {
  return value ? new Date(`${value}T23:59:59.999`).getTime() : undefined
}
function todayDate(): string {
  const date = new Date()
  const offset = date.getTimezoneOffset()
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 10)
}
function referenceTypeLabel(value: string): string {
  if (value === "OPTION_EXERCISE") return "Option exercise"
  if (value === "DELIVERY_SETTLEMENT") return "Delivery settlement"
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}
function statusLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}
const STANDARD_REFERENCE_TYPES = [
  "DEPOSIT",
  "WITHDRAWAL",
  "TRANSFER_IN",
  "TRANSFER_OUT",
  "TRADE_FEE",
  "FUNDING_FEE",
  "REALIZED_PNL",
  "LIQUIDATION",
  "DELIVERY_SETTLEMENT",
  "OPTION_EXERCISE",
  "COMMISSION_PAYOUT",
] as const

const STANDARD_STATUSES: Partial<Record<Category, readonly string[]>> = {
  transfer: ["COMPLETED", "PENDING", "FAILED"],
  deposit: ["CONFIRMED", "PENDING", "FAILED"],
  withdrawal: ["COMPLETED", "PENDING", "FAILED", "CANCELED"],
  "external-transfer": ["COMPLETED", "CONFIRMED", "PENDING", "FAILED"],
  trade: ["FILLED"],
}

function formatDate(value: unknown): string {
  const date = new Date(String(value ?? ""))
  if (!Number.isFinite(date.getTime())) return "—"
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
