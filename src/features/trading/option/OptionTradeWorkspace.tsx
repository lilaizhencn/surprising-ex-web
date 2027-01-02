import {
  CandlestickChart,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Columns3,
  SlidersHorizontal,
} from "lucide-react"
import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  canQueryOptionReference,
  freshOptionReference,
  loadOptionReference,
  type OptionReference,
} from "../../../api/optionQuote"
import type {
  ApiBalance,
  ApiOrder,
  ApiOrderBook,
  ApiOrderBookLevel,
  ApiTriggerOrder,
  AuthSession,
} from "../../../api/types"
import { PriceChart } from "../../../components/trading/PriceChart"
import { AssetIcon, Panel } from "../../../components/ui/Primitives"
import { t, useLocale } from "../../../i18n"
import type { PrivateView, WsEnvelope } from "../../../realtime"
import { currentAccountUserId } from "../../../state/session"
import { type Candle, type Market, PRODUCT_LINES } from "../../../types/domain"
import { levelPrice } from "../orderTicketHelpers"
import { TradingAccountControls, type TradingOrderSettings } from "../TradingAccountControls"
import { TradingAccountTables } from "../TradingAccountTables"
import type { LeverageSettings } from "../TradingTicketControls"
import { TriggerOrders } from "../TriggerOrders"
import { OptionGreeksPanel } from "./OptionGreeksPanel"
import { OPTION_TOUR_STORAGE_KEY, OptionOnboardingTour } from "./OptionOnboardingTour"
import { OptionOrderDrawer, type OptionTicketIntent } from "./OptionOrderDrawer"
import { OptionTermTip } from "./OptionTermTip"
import {
  buildOptionChainRows,
  computeBreakeven,
  computeOptionOrderMetrics,
  formatCountdown,
  groupOptionExpiries,
  groupOptionUnderlyings,
  isInverseOption,
} from "./optionChainModel"
import "./OptionTradeWorkspace.css"

const MODE_STORAGE_KEY = "surprising.option.mode.v1"
const CHART_OPEN_STORAGE_KEY = "surprising.option.chart.v1.open"

type OptionViewMode = "easy" | "pro"
type OptionSettleMode = "linear" | "inverse"
type OptionSideFilter = "both" | "call" | "put"
type OptionAccountTab = "positions" | "greeks" | "triggers" | "settings"

const CHART_PERIODS = ["1m", "5m", "15m", "1h", "4h", "1d"] as const

function readInitialMode(): OptionViewMode {
  try {
    return window.localStorage.getItem(MODE_STORAGE_KEY) === "pro" ? "pro" : "easy"
  } catch {
    return "easy"
  }
}

function readInitialChartOpen(): boolean {
  try {
    return window.localStorage.getItem(CHART_OPEN_STORAGE_KEY) !== "0"
  } catch {
    return true
  }
}

function readShouldShowTour(): boolean {
  try {
    return window.localStorage.getItem(OPTION_TOUR_STORAGE_KEY) !== "1"
  } catch {
    return false
  }
}

function levelQty(level: ApiOrderBookLevel | undefined): number | null {
  if (!level) return null
  const raw = Array.isArray(level) ? level[1] : (level["quantity"] ?? level.quantitySteps)
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : null
}

function ChainCell({
  className,
  disabled,
  onSelect,
  children,
}: {
  readonly className: string
  readonly disabled: boolean
  readonly onSelect: () => void
  readonly children: ReactNode
}) {
  return (
    <td className={`${className} clickable mono`}>
      <button type="button" className="opt-cell-btn" disabled={disabled} onClick={onSelect}>
        {children}
      </button>
    </td>
  )
}

export function OptionTradeWorkspace({
  markets,
  current,
  onSelectPair,
  assetScales,
  marketQuotes,
  book,
  recentTrades,
  candles,
  period,
  onPeriodChange,
  onLoadMoreCandles,
  balances,
  positions,
  openOrders,
  triggerOrders,
  session,
  accountReady,
  productDisabled,
  accountView,
  realtimeEvents,
  orderSettings,
  onSettingsChange,
  leverageSetting,
  pendingForUser,
  onRefresh,
  onNotice,
}: {
  readonly markets: readonly Market[]
  readonly current: Market | null
  readonly onSelectPair: (instrumentId: string) => void
  readonly assetScales: Readonly<Record<string, string>>
  readonly marketQuotes: Readonly<Record<string, number>>
  readonly book: ApiOrderBook | null
  readonly recentTrades: readonly Record<string, unknown>[]
  readonly candles: readonly Candle[]
  readonly period: string
  readonly onPeriodChange: (p: string) => void
  readonly onLoadMoreCandles: () => void
  readonly balances: readonly ApiBalance[]
  readonly positions: readonly Record<string, unknown>[]
  readonly openOrders: readonly ApiOrder[]
  readonly triggerOrders: readonly ApiTriggerOrder[]
  readonly session: AuthSession | null
  readonly accountReady: boolean
  readonly productDisabled: boolean
  readonly accountView: PrivateView | undefined
  readonly realtimeEvents: readonly WsEnvelope[]
  readonly orderSettings: TradingOrderSettings
  readonly onSettingsChange: (settings: TradingOrderSettings) => void
  readonly leverageSetting: LeverageSettings | null
  readonly pendingForUser: boolean
  readonly onRefresh: () => void
  readonly onNotice: (message: string, failed?: boolean) => void
}) {
  useLocale()
  const [mode, setMode] = useState<OptionViewMode>(readInitialMode)
  const [settleMode, setSettleMode] = useState<OptionSettleMode>(() =>
    isInverseOption(current) ? "inverse" : "linear",
  )
  const [sideFilter, setSideFilter] = useState<OptionSideFilter>(() =>
    typeof window !== "undefined" && window.innerWidth < 672 ? "call" : "both",
  )
  const [proCols, setProCols] = useState({
    qty: true,
    mark: true,
    deltaGamma: true,
    vegaTheta: true,
  })
  const [aroundCount, setAroundCount] = useState<number | null>(null)
  const [strikeMinText, setStrikeMinText] = useState("")
  const [strikeMaxText, setStrikeMaxText] = useState("")
  const [showFilters, setShowFilters] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [chartOpen, setChartOpen] = useState<boolean>(readInitialChartOpen)
  const [accountTab, setAccountTab] = useState<OptionAccountTab>("positions")
  const [ticketIntent, setTicketIntent] = useState<OptionTicketIntent | null>(null)
  const [quotes, setQuotes] = useState<Record<string, OptionReference>>({})
  const [now, setNow] = useState(Date.now)
  const [tourStep, setTourStep] = useState<number | null>(() => (readShouldShowTour() ? 0 : null))

  const chainWrapRef = useRef<HTMLElement | null>(null)
  const atmRowRef = useRef<HTMLTableRowElement | null>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const switchMode = (next: OptionViewMode) => {
    setMode(next)
    if (next === "easy") setDrawerOpen(false)
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, next)
    } catch {
      // ignore storage errors
    }
  }

  const closeTour = () => {
    setTourStep(null)
    try {
      window.localStorage.setItem(OPTION_TOUR_STORAGE_KEY, "1")
    } catch {
      // ignore storage errors
    }
  }

  const allOptionMarkets = useMemo(
    () => markets.filter((m) => m.productLine === PRODUCT_LINES.option),
    [markets],
  )
  const optionMarkets = useMemo(
    () =>
      allOptionMarkets.filter((m) =>
        settleMode === "inverse" ? isInverseOption(m) : !isInverseOption(m),
      ),
    [allOptionMarkets, settleMode],
  )

  const underlyings = useMemo(
    () => groupOptionUnderlyings(optionMarkets, quotes, marketQuotes),
    [optionMarkets, quotes, marketQuotes],
  )

  const [selectedUnderlying, setSelectedUnderlying] = useState<string>(
    () => current?.baseAsset ?? underlyings[0]?.baseAsset ?? "BTC",
  )

  useEffect(() => {
    const firstUnderlying = underlyings[0]
    if (current?.baseAsset && current.baseAsset !== selectedUnderlying) {
      setSelectedUnderlying(current.baseAsset)
    } else if (firstUnderlying && !underlyings.some((u) => u.baseAsset === selectedUnderlying)) {
      setSelectedUnderlying(firstUnderlying.baseAsset)
    }
  }, [current?.baseAsset, underlyings, selectedUnderlying])

  const expiries = useMemo(
    () => groupOptionExpiries(optionMarkets, selectedUnderlying, now),
    [optionMarkets, selectedUnderlying, now],
  )

  const [selectedExpiry, setSelectedExpiry] = useState<string>("ALL")

  useEffect(() => {
    const firstExpiry = expiries[0]
    if (!firstExpiry) {
      setSelectedExpiry("ALL")
      return
    }
    if (selectedExpiry !== "ALL" && expiries.some((e) => e.expiryKey === selectedExpiry)) return
    const currentExpiryMs = current ? Date.parse(current.expiryTime ?? "") : Number.NaN
    if (
      current?.baseAsset === selectedUnderlying &&
      Number.isFinite(currentExpiryMs) &&
      expiries.some((e) => e.expiryKey === String(currentExpiryMs))
    ) {
      setSelectedExpiry(String(currentExpiryMs))
    } else {
      setSelectedExpiry(firstExpiry.expiryKey)
    }
  }, [expiries, selectedUnderlying, current?.baseAsset, current?.expiryTime, selectedExpiry])

  const visibleMarkets = useMemo(() => {
    return optionMarkets.filter((m) => {
      if (m.baseAsset !== selectedUnderlying) return false
      if (selectedExpiry === "ALL") return true
      return String(Date.parse(m.expiryTime ?? "")) === selectedExpiry
    })
  }, [optionMarkets, selectedUnderlying, selectedExpiry])

  useEffect(() => {
    if (visibleMarkets.length === 0) return
    let disposed = false
    const abort = new AbortController()
    let timer = 0
    const poll = async () => {
      const targets = visibleMarkets.filter((m) => canQueryOptionReference(m)).slice(0, 24)
      const results = await Promise.allSettled(
        targets.map((m) => loadOptionReference(m, abort.signal)),
      )
      if (disposed) return
      setQuotes((prev) => {
        const next = { ...prev }
        let changed = false
        results.forEach((res, idx) => {
          const m = targets[idx]
          if (res.status === "fulfilled" && m && freshOptionReference(res.value, m)) {
            next[m.instrumentId] = res.value
            changed = true
          }
        })
        return changed ? next : prev
      })
      timer = window.setTimeout(() => void poll(), 3000)
    }
    void poll()
    return () => {
      disposed = true
      abort.abort()
      window.clearTimeout(timer)
    }
  }, [visibleMarkets])

  const activeUnderlying = underlyings.find((u) => u.baseAsset === selectedUnderlying) ?? null
  const activeExpiry = expiries.find((e) => e.expiryKey === selectedExpiry) ?? null
  const spotPrice =
    activeUnderlying?.spotPrice ??
    (current ? (quotes[current.instrumentId]?.underlyingIndexPrice ?? null) : null)

  const strikeMin =
    strikeMinText.trim() !== "" && Number.isFinite(Number(strikeMinText))
      ? Number(strikeMinText)
      : null
  const strikeMax =
    strikeMaxText.trim() !== "" && Number.isFinite(Number(strikeMaxText))
      ? Number(strikeMaxText)
      : null

  const chainRows = useMemo(
    () =>
      buildOptionChainRows({
        markets: optionMarkets,
        quotes,
        scales: assetScales,
        baseAsset: selectedUnderlying,
        expiryKey: selectedExpiry,
        spotPrice,
        strikeMin,
        strikeMax,
        aroundCount,
      }),
    [
      optionMarkets,
      quotes,
      assetScales,
      selectedUnderlying,
      selectedExpiry,
      spotPrice,
      strikeMin,
      strikeMax,
      aroundCount,
    ],
  )

  useEffect(() => {
    const row = atmRowRef.current
    const wrap = chainWrapRef.current
    if (!row || !wrap) return
    const targetTop = row.offsetTop - wrap.clientHeight / 2 + row.clientHeight / 2
    wrap.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" })
  }, [selectedUnderlying, selectedExpiry, chainRows.length])

  const positionByInstrument = useMemo(() => {
    const map = new Map<string, number>()
    for (const pos of positions) {
      const id = String(pos["instrumentId"] ?? "")
      const raw = Number(pos["signedQuantity"] ?? pos["quantity"] ?? 0)
      if (id && Number.isFinite(raw) && raw !== 0) map.set(id, raw)
    }
    return map
  }, [positions])

  const selectOptionContract = useCallback(
    (market: Market, intentSide?: "BUY" | "SELL", intentPrice?: number | null) => {
      onSelectPair(market.instrumentId)
      const prec = market.pricePrecision ?? 2
      setTicketIntent({
        instrumentId: market.instrumentId,
        ...(intentSide ? { side: intentSide } : {}),
        ...(intentPrice != null && intentPrice > 0 ? { price: intentPrice.toFixed(prec) } : {}),
        nonce: Date.now(),
      })
      if (mode === "pro") setDrawerOpen(true)
    },
    [onSelectPair, mode],
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && drawerOpen) {
        setDrawerOpen(false)
        return
      }
      if (
        (e.key === "ArrowDown" || e.key === "ArrowUp") &&
        document.activeElement === chainWrapRef.current &&
        chainRows.length > 0
      ) {
        e.preventDefault()
        const curIdx = chainRows.findIndex(
          (r) =>
            r.call?.instrumentId === current?.instrumentId ||
            r.put?.instrumentId === current?.instrumentId,
        )
        const nextIdx =
          curIdx < 0
            ? 0
            : Math.max(0, Math.min(chainRows.length - 1, curIdx + (e.key === "ArrowDown" ? 1 : -1)))
        const nextRow = chainRows[nextIdx]
        const nextMarket =
          current?.optionType === "PUT"
            ? (nextRow?.put ?? nextRow?.call)
            : (nextRow?.call ?? nextRow?.put)
        if (nextMarket) selectOptionContract(nextMarket)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [drawerOpen, chainRows, current?.instrumentId, current?.optionType, selectOptionContract])

  const atmRow = chainRows.find((r) => r.isAtmRow) ?? chainRows[Math.floor(chainRows.length / 2)]
  const forwardPrice =
    atmRow?.callQuote?.sameExpiryForwardPrice ?? atmRow?.putQuote?.sameExpiryForwardPrice ?? null
  const atmIv =
    atmRow?.callQuote?.greeks?.impliedVolatility ??
    atmRow?.putQuote?.greeks?.impliedVolatility ??
    null

  const firstBidLvl = book?.bids?.[0]
  const firstAskLvl = book?.asks?.[0]
  const bestBidCurrent = firstBidLvl ? levelPrice(firstBidLvl) : null
  const bestAskCurrent = firstAskLvl ? levelPrice(firstAskLvl) : null
  const bestBidQtyCurrent = levelQty(firstBidLvl)
  const bestAskQtyCurrent = levelQty(firstAskLvl)

  const fmt = (val: number | null | undefined, digits = 2) =>
    val == null || !Number.isFinite(val)
      ? "—"
      : val.toLocaleString(undefined, { maximumFractionDigits: digits })

  const activeTourStepId =
    tourStep != null ? (["underlying", "chain", "ticket", "greeks"] as const)[tourStep] : null

  const callTrades = useMemo(
    () =>
      recentTrades.filter((tr) => {
        const instId = String(tr["instrumentId"] ?? "")
        const m = optionMarkets.find((x) => x.instrumentId === instId)
        return !m || m.optionType === "CALL"
      }),
    [recentTrades, optionMarkets],
  )
  const putTrades = useMemo(
    () =>
      recentTrades.filter((tr) => {
        const instId = String(tr["instrumentId"] ?? "")
        const m = optionMarkets.find((x) => x.instrumentId === instId)
        return m?.optionType === "PUT"
      }),
    [recentTrades, optionMarkets],
  )

  return (
    <div className={`option-workspace mode-${mode}`}>
      {tourStep != null ? (
        <OptionOnboardingTour stepIndex={tourStep} onStepChange={setTourStep} onClose={closeTour} />
      ) : null}

      <header
        data-option-tour-target="underlying"
        className={`option-top-bar ${activeTourStepId === "underlying" ? "option-tour-highlight" : ""}`}
      >
        <div className="option-top-left">
          <fieldset className="option-mode-switch" aria-label={t("Settlement mode")}>
            <button
              type="button"
              className={settleMode === "linear" ? "active" : ""}
              onClick={() => {
                setSettleMode("linear")
                const first = allOptionMarkets.find((m) => !isInverseOption(m))
                if (first) onSelectPair(first.instrumentId)
              }}
            >
              {t("USDT-M")}
            </button>
            <button
              type="button"
              className={settleMode === "inverse" ? "active" : ""}
              onClick={() => {
                setSettleMode("inverse")
                const first = allOptionMarkets.find((m) => isInverseOption(m))
                if (first) onSelectPair(first.instrumentId)
              }}
            >
              {t("Coin-M")}
            </button>
          </fieldset>
          <div
            className="option-underlying-tabs"
            role="tablist"
            aria-label={t("Option underlying")}
          >
            {underlyings.map((u) => (
              <button
                key={u.baseAsset}
                type="button"
                role="tab"
                aria-selected={u.baseAsset === selectedUnderlying}
                className={`option-underlying-btn ${u.baseAsset === selectedUnderlying ? "active" : ""}`}
                onClick={() => {
                  setSelectedUnderlying(u.baseAsset)
                  const first = optionMarkets.find((m) => m.baseAsset === u.baseAsset)
                  if (first) onSelectPair(first.instrumentId)
                }}
              >
                <AssetIcon asset={u.baseAsset} />
                <span className="option-underlying-name">
                  <strong>{u.baseAsset}</strong>
                  <small className="mono">
                    {u.spotPrice != null
                      ? `$${fmt(u.spotPrice, 2)}`
                      : `${u.count} ${t("contracts")}`}
                  </small>
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="option-top-right">
          <fieldset className="option-mode-switch" aria-label={t("Display mode")}>
            <button
              type="button"
              className={mode === "easy" ? "active" : ""}
              onClick={() => switchMode("easy")}
            >
              {t("Easy")}
            </button>
            <button
              type="button"
              className={mode === "pro" ? "active" : ""}
              onClick={() => switchMode("pro")}
            >
              {t("Pro")}
            </button>
          </fieldset>
          <button
            type="button"
            className="option-help-btn"
            aria-label={t("Open options guide")}
            title={t("Open options guide")}
            onClick={() => setTourStep(0)}
          >
            <CircleHelp size={15} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="option-expiry-bar">
        <div className="option-expiry-tabs" role="tablist" aria-label={t("Expiry dates")}>
          <button
            type="button"
            role="tab"
            aria-selected={selectedExpiry === "ALL"}
            className={selectedExpiry === "ALL" ? "active" : ""}
            onClick={() => setSelectedExpiry("ALL")}
          >
            {t("All")}
          </button>
          {expiries.map((exp) => (
            <button
              key={exp.expiryKey}
              type="button"
              role="tab"
              aria-selected={selectedExpiry === exp.expiryKey}
              className={`${selectedExpiry === exp.expiryKey ? "active" : ""} ${exp.closeOnly ? "close-only" : ""}`}
              onClick={() => setSelectedExpiry(exp.expiryKey)}
            >
              <span>{exp.label}</span>
              <em className="option-cycle-tag">{exp.cycleBadge}</em>
              {exp.closeOnly ? <em className="option-close-only-dot">{t("Close-Only")}</em> : null}
            </button>
          ))}
        </div>

        <div className="option-filter-controls">
          <fieldset className="option-side-filter" aria-label={t("Chain sides")}>
            {(
              [
                ["both", t("T-Quote")],
                ["call", t("Calls")],
                ["put", t("Puts")],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={sideFilter === val ? "active" : ""}
                onClick={() => setSideFilter(val)}
              >
                {label}
              </button>
            ))}
          </fieldset>
          <button
            type="button"
            className={`option-filter-toggle ${showFilters ? "active" : ""}`}
            aria-expanded={showFilters}
            onClick={() => setShowFilters((s) => !s)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>{t("Filters")}</span>
          </button>
          {mode === "pro" ? (
            <span className="option-col-settings-wrap">
              <button
                type="button"
                className="option-filter-toggle"
                popoverTarget="option-pro-columns-popover"
              >
                <Columns3 size={14} aria-hidden="true" />
                <span>{t("Columns")}</span>
              </button>
              <div id="option-pro-columns-popover" popover="auto" className="option-col-popover">
                <strong>{t("Visible Columns")}</strong>
                <label>
                  <input
                    type="checkbox"
                    checked={proCols.qty}
                    onChange={(e) => setProCols((c) => ({ ...c, qty: e.target.checked }))}
                  />
                  <span>{t("Bid / Ask Qty")}</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={proCols.mark}
                    onChange={(e) => setProCols((c) => ({ ...c, mark: e.target.checked }))}
                  />
                  <span>{t("Mark / IV")}</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={proCols.deltaGamma}
                    onChange={(e) => setProCols((c) => ({ ...c, deltaGamma: e.target.checked }))}
                  />
                  <span>Delta / Gamma</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={proCols.vegaTheta}
                    onChange={(e) => setProCols((c) => ({ ...c, vegaTheta: e.target.checked }))}
                  />
                  <span>Vega / Theta</span>
                </label>
              </div>
            </span>
          ) : null}
        </div>
      </div>

      {showFilters ? (
        <div className="option-filter-strip">
          <label>
            <span>{t("Strike Range")}</span>
            <input
              type="text"
              inputMode="decimal"
              className="mono"
              placeholder={t("Min")}
              value={strikeMinText}
              onChange={(e) => setStrikeMinText(e.target.value)}
            />
            <span>–</span>
            <input
              type="text"
              inputMode="decimal"
              className="mono"
              placeholder={t("Max")}
              value={strikeMaxText}
              onChange={(e) => setStrikeMaxText(e.target.value)}
            />
          </label>
          <div className="option-around-group">
            <span>{t("Around Spot")}</span>
            {(
              [
                [null, t("All")],
                [4, "±4"],
                [8, "±8"],
              ] as const
            ).map(([n, label]) => (
              <button
                key={label}
                type="button"
                className={aroundCount === n ? "active" : ""}
                onClick={() => setAroundCount(n)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="option-body-grid">
        <div className="option-left-column">
          <div className="option-chain-subbar">
            <span className="positive option-dir-label">↗ {t("Calls")}</span>
            <div className="option-chain-stats mono">
              <span>
                {t("Forward")}:{" "}
                <strong>{forwardPrice != null ? `$${fmt(forwardPrice, 2)}` : "—"}</strong>
              </span>
              <span>
                ATM IV: <strong>{atmIv != null ? `${(atmIv * 100).toFixed(2)}%` : "—"}</strong>
                <OptionTermTip
                  label={t("Implied Volatility (IV)")}
                  content={t(
                    "Market-implied annualized volatility derived from option prices. Higher IV means higher option premiums.",
                  )}
                />
              </span>
              {activeExpiry ? (
                <>
                  <strong className="option-expiry-center">{activeExpiry.label}</strong>
                  <span>
                    {t("Expires in")} <strong>{formatCountdown(activeExpiry.expiryMs, now)}</strong>
                  </span>
                </>
              ) : null}
            </div>
            <span className="negative option-dir-label">{t("Puts")} ↘</span>
          </div>

          {optionMarkets.length === 0 ? (
            <div className="option-empty-state">
              <strong>{t("No option contracts listed yet")}</strong>
              <p className="muted">
                {t(
                  "Option contracts for this environment are currently offline or not yet scheduled. Switch to Perpetuals or enable Option contracts to begin trading.",
                )}
              </p>
            </div>
          ) : (
            <section
              ref={chainWrapRef}
              aria-label={t("Option T-Quote Chain")}
              data-option-tour-target="chain"
              className={`option-chain-table-wrap ${activeTourStepId === "chain" ? "option-tour-highlight" : ""}`}
            >
              <table className="option-chain-table">
                <thead>
                  <tr>
                    {sideFilter !== "put" ? (
                      mode === "pro" ? (
                        <>
                          {proCols.qty ? <th>{t("Bid Qty")}</th> : null}
                          <th>{t("Bid / IV")}</th>
                          {proCols.mark ? <th>{t("Mark / IV")}</th> : null}
                          <th>{t("Ask / IV")}</th>
                          {proCols.qty ? <th>{t("Ask Qty")}</th> : null}
                          {proCols.deltaGamma ? <th>Delta / Gamma</th> : null}
                          {proCols.vegaTheta ? <th>Vega / Theta</th> : null}
                        </>
                      ) : (
                        <>
                          <th>Theta</th>
                          <th>Delta</th>
                          <th>{t("Sell BE / APR")}</th>
                          <th>{t("Buy Breakeven")}</th>
                          <th>{t("Bid / IV")}</th>
                          <th>{t("Ask / IV")}</th>
                        </>
                      )
                    ) : null}
                    <th className="option-strike-col">{t("Strike")}</th>
                    {sideFilter !== "call" ? (
                      mode === "pro" ? (
                        <>
                          {proCols.vegaTheta ? <th>Vega / Theta</th> : null}
                          {proCols.deltaGamma ? <th>Delta / Gamma</th> : null}
                          {proCols.qty ? <th>{t("Bid Qty")}</th> : null}
                          <th>{t("Bid / IV")}</th>
                          {proCols.mark ? <th>{t("Mark / IV")}</th> : null}
                          <th>{t("Ask / IV")}</th>
                          {proCols.qty ? <th>{t("Ask Qty")}</th> : null}
                        </>
                      ) : (
                        <>
                          <th>{t("Bid / IV")}</th>
                          <th>{t("Ask / IV")}</th>
                          <th>{t("Buy Breakeven")}</th>
                          <th>{t("Sell BE / APR")}</th>
                          <th>Delta</th>
                          <th>Theta</th>
                        </>
                      )
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {chainRows.map((row) => {
                    const callSelected =
                      row.call != null && row.call.instrumentId === current?.instrumentId
                    const putSelected =
                      row.put != null && row.put.instrumentId === current?.instrumentId
                    const callPrec = row.call?.pricePrecision ?? 2
                    const putPrec = row.put?.pricePrecision ?? 2
                    const callMark = row.callQuote?.premiumPrice ?? null
                    const putMark = row.putQuote?.premiumPrice ?? null
                    const callIv = row.callQuote?.greeks?.impliedVolatility ?? null
                    const putIv = row.putQuote?.greeks?.impliedVolatility ?? null
                    const callBid = callSelected ? bestBidCurrent : null
                    const callAsk = callSelected ? bestAskCurrent : null
                    const putBid = putSelected ? bestBidCurrent : null
                    const putAsk = putSelected ? bestAskCurrent : null
                    const callBe = computeBreakeven(
                      "CALL",
                      row.strike,
                      callAsk ?? callMark,
                      settleMode === "inverse",
                    )
                    const putBe = computeBreakeven(
                      "PUT",
                      row.strike,
                      putAsk ?? putMark,
                      settleMode === "inverse",
                    )
                    const rowDays = row.expiryMs > now ? (row.expiryMs - now) / 86_400_000 : 1
                    const callSellMetrics = computeOptionOrderMetrics({
                      optionType: "CALL",
                      side: "SELL",
                      strike: row.strike,
                      spot: spotPrice,
                      price: callBid ?? callMark,
                      quantity: 1,
                      takerFeeRatePpm: row.call?.takerFeeRatePpm ?? 300,
                      daysRemaining: rowDays,
                      inverse: settleMode === "inverse",
                    })
                    const putSellMetrics = computeOptionOrderMetrics({
                      optionType: "PUT",
                      side: "SELL",
                      strike: row.strike,
                      spot: spotPrice,
                      price: putBid ?? putMark,
                      quantity: 1,
                      takerFeeRatePpm: row.put?.takerFeeRatePpm ?? 300,
                      daysRemaining: rowDays,
                      inverse: settleMode === "inverse",
                    })
                    const callPos = row.call
                      ? (positionByInstrument.get(row.call.instrumentId) ?? 0)
                      : 0
                    const putPos = row.put
                      ? (positionByInstrument.get(row.put.instrumentId) ?? 0)
                      : 0
                    const callCls = `opt-call-cell ${row.callItm ? "itm-call" : ""} ${callSelected ? "selected" : ""}`
                    const putCls = `opt-put-cell ${row.putItm ? "itm-put" : ""} ${putSelected ? "selected" : ""}`
                    const proSideCols =
                      2 +
                      (proCols.qty ? 2 : 0) +
                      (proCols.mark ? 1 : 0) +
                      (proCols.deltaGamma ? 1 : 0) +
                      (proCols.vegaTheta ? 1 : 0)
                    const sideCols = mode === "pro" ? proSideCols : 6
                    const colCount =
                      1 +
                      (sideFilter !== "put" ? sideCols : 0) +
                      (sideFilter !== "call" ? sideCols : 0)

                    return (
                      <Fragment key={row.rowKey}>
                        {row.showExpiryHeaderBefore ? (
                          <tr className="option-expiry-group-row">
                            <td colSpan={colCount}>
                              <div className="option-expiry-group-bar mono">
                                <strong>{row.expiryLabel}</strong>
                                <span>
                                  {t("Expires in")} {formatCountdown(row.expiryMs, now)}
                                </span>
                              </div>
                            </td>
                          </tr>
                        ) : null}
                        {row.showSpotDividerBefore && spotPrice != null ? (
                          <tr className="option-spot-divider-row">
                            <td colSpan={colCount}>
                              <div className="option-spot-divider-line">
                                <span className="option-spot-pill mono">{fmt(spotPrice, 2)}</span>
                              </div>
                            </td>
                          </tr>
                        ) : null}
                        <tr
                          ref={row.isAtmRow ? atmRowRef : undefined}
                          className={row.isAtmRow ? "option-atm-row" : ""}
                        >
                          {sideFilter !== "put" ? (
                            mode === "pro" ? (
                              <>
                                {proCols.qty ? (
                                  <ChainCell
                                    className={callCls}
                                    disabled={!row.call}
                                    onSelect={() =>
                                      row.call &&
                                      selectOptionContract(row.call, "SELL", callBid ?? callMark)
                                    }
                                  >
                                    {callSelected && bestBidQtyCurrent != null
                                      ? fmt(bestBidQtyCurrent, 2)
                                      : "—"}
                                  </ChainCell>
                                ) : null}
                                <ChainCell
                                  className={callCls}
                                  disabled={!row.call}
                                  onSelect={() =>
                                    row.call &&
                                    selectOptionContract(row.call, "SELL", callBid ?? callMark)
                                  }
                                >
                                  <span className="positive">
                                    {callBid != null ? fmt(callBid, callPrec) : "—"}
                                  </span>
                                  <small className="muted">
                                    {callIv != null ? `${(callIv * 100).toFixed(1)}%` : "—"}
                                  </small>
                                </ChainCell>
                                {proCols.mark ? (
                                  <ChainCell
                                    className={callCls}
                                    disabled={!row.call}
                                    onSelect={() =>
                                      row.call &&
                                      selectOptionContract(row.call, undefined, callMark)
                                    }
                                  >
                                    <span>{callMark != null ? fmt(callMark, callPrec) : "—"}</span>
                                    <small className="muted">
                                      {callIv != null ? `${(callIv * 100).toFixed(1)}%` : "—"}
                                    </small>
                                  </ChainCell>
                                ) : null}
                                <ChainCell
                                  className={callCls}
                                  disabled={!row.call}
                                  onSelect={() =>
                                    row.call &&
                                    selectOptionContract(row.call, "BUY", callAsk ?? callMark)
                                  }
                                >
                                  <span className="negative">
                                    {callAsk != null ? fmt(callAsk, callPrec) : "—"}
                                  </span>
                                  <small className="muted">
                                    {callIv != null ? `${(callIv * 100).toFixed(1)}%` : "—"}
                                  </small>
                                </ChainCell>
                                {proCols.qty ? (
                                  <ChainCell
                                    className={callCls}
                                    disabled={!row.call}
                                    onSelect={() =>
                                      row.call &&
                                      selectOptionContract(row.call, "BUY", callAsk ?? callMark)
                                    }
                                  >
                                    {callSelected && bestAskQtyCurrent != null
                                      ? fmt(bestAskQtyCurrent, 2)
                                      : "—"}
                                  </ChainCell>
                                ) : null}
                                {proCols.deltaGamma ? (
                                  <ChainCell
                                    className={callCls}
                                    disabled={!row.call}
                                    onSelect={() =>
                                      row.call &&
                                      selectOptionContract(row.call, undefined, callMark)
                                    }
                                  >
                                    <span>{fmt(row.callQuote?.greeks?.forwardDelta, 4)}</span>
                                    <small className="muted">
                                      {fmt(row.callQuote?.greeks?.forwardGamma, 5)}
                                    </small>
                                  </ChainCell>
                                ) : null}
                                {proCols.vegaTheta ? (
                                  <ChainCell
                                    className={callCls}
                                    disabled={!row.call}
                                    onSelect={() =>
                                      row.call &&
                                      selectOptionContract(row.call, undefined, callMark)
                                    }
                                  >
                                    <span>{fmt(row.callQuote?.greeks?.vegaPerVolPoint, 2)}</span>
                                    <small className="muted">
                                      {fmt(row.callQuote?.greeks?.thetaPerDay, 2)}
                                    </small>
                                  </ChainCell>
                                ) : null}
                              </>
                            ) : (
                              <>
                                <ChainCell
                                  className={callCls}
                                  disabled={!row.call}
                                  onSelect={() =>
                                    row.call && selectOptionContract(row.call, undefined, callMark)
                                  }
                                >
                                  {fmt(row.callQuote?.greeks?.thetaPerDay, 2)}
                                </ChainCell>
                                <ChainCell
                                  className={callCls}
                                  disabled={!row.call}
                                  onSelect={() =>
                                    row.call && selectOptionContract(row.call, undefined, callMark)
                                  }
                                >
                                  {fmt(row.callQuote?.greeks?.forwardDelta, 4)}
                                </ChainCell>
                                <ChainCell
                                  className={callCls}
                                  disabled={!row.call}
                                  onSelect={() =>
                                    row.call &&
                                    selectOptionContract(row.call, "SELL", callBid ?? callMark)
                                  }
                                >
                                  <span>
                                    {callSellMetrics.breakeven != null
                                      ? fmt(callSellMetrics.breakeven, callPrec)
                                      : "—"}
                                  </span>
                                  <small className="positive">
                                    {callSellMetrics.annualYieldPct != null
                                      ? `${callSellMetrics.annualYieldPct.toFixed(1)}%`
                                      : "—"}
                                  </small>
                                </ChainCell>
                                <ChainCell
                                  className={callCls}
                                  disabled={!row.call}
                                  onSelect={() =>
                                    row.call &&
                                    selectOptionContract(row.call, "BUY", callAsk ?? callMark)
                                  }
                                >
                                  <span>{callBe != null ? fmt(callBe, callPrec) : "—"}</span>
                                  {callBe != null && spotPrice != null && spotPrice > 0 ? (
                                    <small className="muted">
                                      {((callBe - spotPrice) / spotPrice) * 100 >= 0 ? "+" : ""}
                                      {(((callBe - spotPrice) / spotPrice) * 100).toFixed(2)}%
                                    </small>
                                  ) : null}
                                </ChainCell>
                                <ChainCell
                                  className={callCls}
                                  disabled={!row.call}
                                  onSelect={() =>
                                    row.call &&
                                    selectOptionContract(row.call, "SELL", callBid ?? callMark)
                                  }
                                >
                                  <span className="positive">
                                    {callBid != null
                                      ? fmt(callBid, callPrec)
                                      : callMark != null
                                        ? fmt(callMark, callPrec)
                                        : "—"}
                                  </span>
                                  <small className="muted">
                                    {callIv != null ? `${(callIv * 100).toFixed(1)}%` : "—"}
                                  </small>
                                </ChainCell>
                                <ChainCell
                                  className={callCls}
                                  disabled={!row.call}
                                  onSelect={() =>
                                    row.call &&
                                    selectOptionContract(row.call, "BUY", callAsk ?? callMark)
                                  }
                                >
                                  <span className="negative">
                                    {callAsk != null
                                      ? fmt(callAsk, callPrec)
                                      : callMark != null
                                        ? fmt(callMark, callPrec)
                                        : "—"}
                                  </span>
                                  <small className="muted">
                                    {callIv != null ? `${(callIv * 100).toFixed(1)}%` : "—"}
                                  </small>
                                </ChainCell>
                              </>
                            )
                          ) : null}

                          <th scope="row" className="option-strike-col mono">
                            <div className="option-strike-inner">
                              {callPos !== 0 ? (
                                <span className={`opt-pos-dot ${callPos > 0 ? "long" : "short"}`}>
                                  {callPos > 0 ? `L${callPos}` : `S${Math.abs(callPos)}`}
                                </span>
                              ) : null}
                              <strong>{row.strike.toLocaleString()}</strong>
                              {putPos !== 0 ? (
                                <span className={`opt-pos-dot ${putPos > 0 ? "long" : "short"}`}>
                                  {putPos > 0 ? `L${putPos}` : `S${Math.abs(putPos)}`}
                                </span>
                              ) : null}
                            </div>
                          </th>

                          {sideFilter !== "call" ? (
                            mode === "pro" ? (
                              <>
                                {proCols.vegaTheta ? (
                                  <ChainCell
                                    className={putCls}
                                    disabled={!row.put}
                                    onSelect={() =>
                                      row.put && selectOptionContract(row.put, undefined, putMark)
                                    }
                                  >
                                    <span>{fmt(row.putQuote?.greeks?.vegaPerVolPoint, 2)}</span>
                                    <small className="muted">
                                      {fmt(row.putQuote?.greeks?.thetaPerDay, 2)}
                                    </small>
                                  </ChainCell>
                                ) : null}
                                {proCols.deltaGamma ? (
                                  <ChainCell
                                    className={putCls}
                                    disabled={!row.put}
                                    onSelect={() =>
                                      row.put && selectOptionContract(row.put, undefined, putMark)
                                    }
                                  >
                                    <span>{fmt(row.putQuote?.greeks?.forwardDelta, 4)}</span>
                                    <small className="muted">
                                      {fmt(row.putQuote?.greeks?.forwardGamma, 5)}
                                    </small>
                                  </ChainCell>
                                ) : null}
                                {proCols.qty ? (
                                  <ChainCell
                                    className={putCls}
                                    disabled={!row.put}
                                    onSelect={() =>
                                      row.put &&
                                      selectOptionContract(row.put, "SELL", putBid ?? putMark)
                                    }
                                  >
                                    {putSelected && bestBidQtyCurrent != null
                                      ? fmt(bestBidQtyCurrent, 2)
                                      : "—"}
                                  </ChainCell>
                                ) : null}
                                <ChainCell
                                  className={putCls}
                                  disabled={!row.put}
                                  onSelect={() =>
                                    row.put &&
                                    selectOptionContract(row.put, "SELL", putBid ?? putMark)
                                  }
                                >
                                  <span className="positive">
                                    {putBid != null ? fmt(putBid, putPrec) : "—"}
                                  </span>
                                  <small className="muted">
                                    {putIv != null ? `${(putIv * 100).toFixed(1)}%` : "—"}
                                  </small>
                                </ChainCell>
                                {proCols.mark ? (
                                  <ChainCell
                                    className={putCls}
                                    disabled={!row.put}
                                    onSelect={() =>
                                      row.put && selectOptionContract(row.put, undefined, putMark)
                                    }
                                  >
                                    <span>{putMark != null ? fmt(putMark, putPrec) : "—"}</span>
                                    <small className="muted">
                                      {putIv != null ? `${(putIv * 100).toFixed(1)}%` : "—"}
                                    </small>
                                  </ChainCell>
                                ) : null}
                                <ChainCell
                                  className={putCls}
                                  disabled={!row.put}
                                  onSelect={() =>
                                    row.put &&
                                    selectOptionContract(row.put, "BUY", putAsk ?? putMark)
                                  }
                                >
                                  <span className="negative">
                                    {putAsk != null ? fmt(putAsk, putPrec) : "—"}
                                  </span>
                                  <small className="muted">
                                    {putIv != null ? `${(putIv * 100).toFixed(1)}%` : "—"}
                                  </small>
                                </ChainCell>
                                {proCols.qty ? (
                                  <ChainCell
                                    className={putCls}
                                    disabled={!row.put}
                                    onSelect={() =>
                                      row.put &&
                                      selectOptionContract(row.put, "BUY", putAsk ?? putMark)
                                    }
                                  >
                                    {putSelected && bestAskQtyCurrent != null
                                      ? fmt(bestAskQtyCurrent, 2)
                                      : "—"}
                                  </ChainCell>
                                ) : null}
                              </>
                            ) : (
                              <>
                                <ChainCell
                                  className={putCls}
                                  disabled={!row.put}
                                  onSelect={() =>
                                    row.put &&
                                    selectOptionContract(row.put, "SELL", putBid ?? putMark)
                                  }
                                >
                                  <span className="positive">
                                    {putBid != null
                                      ? fmt(putBid, putPrec)
                                      : putMark != null
                                        ? fmt(putMark, putPrec)
                                        : "—"}
                                  </span>
                                  <small className="muted">
                                    {putIv != null ? `${(putIv * 100).toFixed(1)}%` : "—"}
                                  </small>
                                </ChainCell>
                                <ChainCell
                                  className={putCls}
                                  disabled={!row.put}
                                  onSelect={() =>
                                    row.put &&
                                    selectOptionContract(row.put, "BUY", putAsk ?? putMark)
                                  }
                                >
                                  <span className="negative">
                                    {putAsk != null
                                      ? fmt(putAsk, putPrec)
                                      : putMark != null
                                        ? fmt(putMark, putPrec)
                                        : "—"}
                                  </span>
                                  <small className="muted">
                                    {putIv != null ? `${(putIv * 100).toFixed(1)}%` : "—"}
                                  </small>
                                </ChainCell>
                                <ChainCell
                                  className={putCls}
                                  disabled={!row.put}
                                  onSelect={() =>
                                    row.put &&
                                    selectOptionContract(row.put, "BUY", putAsk ?? putMark)
                                  }
                                >
                                  <span>{putBe != null ? fmt(putBe, putPrec) : "—"}</span>
                                  {putBe != null && spotPrice != null && spotPrice > 0 ? (
                                    <small className="muted">
                                      {(((putBe - spotPrice) / spotPrice) * 100).toFixed(2)}%
                                    </small>
                                  ) : null}
                                </ChainCell>
                                <ChainCell
                                  className={putCls}
                                  disabled={!row.put}
                                  onSelect={() =>
                                    row.put &&
                                    selectOptionContract(row.put, "SELL", putBid ?? putMark)
                                  }
                                >
                                  <span>
                                    {putSellMetrics.breakeven != null
                                      ? fmt(putSellMetrics.breakeven, putPrec)
                                      : "—"}
                                  </span>
                                  <small className="positive">
                                    {putSellMetrics.annualYieldPct != null
                                      ? `${putSellMetrics.annualYieldPct.toFixed(1)}%`
                                      : "—"}
                                  </small>
                                </ChainCell>
                                <ChainCell
                                  className={putCls}
                                  disabled={!row.put}
                                  onSelect={() =>
                                    row.put && selectOptionContract(row.put, undefined, putMark)
                                  }
                                >
                                  {fmt(row.putQuote?.greeks?.forwardDelta, 4)}
                                </ChainCell>
                                <ChainCell
                                  className={putCls}
                                  disabled={!row.put}
                                  onSelect={() =>
                                    row.put && selectOptionContract(row.put, undefined, putMark)
                                  }
                                >
                                  {fmt(row.putQuote?.greeks?.thetaPerDay, 2)}
                                </ChainCell>
                              </>
                            )
                          ) : null}
                        </tr>
                      </Fragment>
                    )
                  })}
                  {spotPrice != null &&
                  chainRows.length > 0 &&
                  !chainRows.some((r) => r.showSpotDividerBefore) ? (
                    <tr className="option-spot-divider-row">
                      <td colSpan={20}>
                        <div className="option-spot-divider-line">
                          <span className="option-spot-pill mono">
                            {t("Spot")} {fmt(spotPrice, 2)}
                          </span>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </section>
          )}

          <section className="option-chart-panel" aria-label={t("Option K-Line Chart")}>
            <div className="option-chart-head">
              <div className="option-chart-title">
                <CandlestickChart size={15} aria-hidden="true" />
                <strong>{t("K-Line Chart")}</strong>
                {current ? (
                  <>
                    <span className="option-chart-symbol mono">{current.symbol}</span>
                    <span
                      className={`option-badge ${current.optionType === "CALL" ? "call" : "put"}`}
                    >
                      {current.optionType === "CALL" ? t("Call") : t("Put")}
                    </span>
                  </>
                ) : null}
              </div>
              <div className="option-chart-controls">
                {chartOpen ? (
                  <fieldset className="option-chart-periods" aria-label={t("Chart timeframe")}>
                    {CHART_PERIODS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        className={period === p ? "active" : ""}
                        onClick={() => onPeriodChange(p)}
                      >
                        {p}
                      </button>
                    ))}
                  </fieldset>
                ) : null}
                <button
                  type="button"
                  className="option-chart-toggle"
                  aria-expanded={chartOpen}
                  onClick={() => {
                    setChartOpen((prev) => {
                      const next = !prev
                      try {
                        window.localStorage.setItem(CHART_OPEN_STORAGE_KEY, next ? "1" : "0")
                      } catch {
                        // ignore storage errors
                      }
                      return next
                    })
                  }}
                >
                  {chartOpen ? (
                    <>
                      <span>{t("Collapse Chart")}</span>
                      <ChevronUp size={14} aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      <span>{t("Expand Chart")}</span>
                      <ChevronDown size={14} aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </div>
            {chartOpen ? (
              <div className="option-chart-body">
                {current ? (
                  <PriceChart
                    key={`OPTION-MAIN:${current.instrumentId}`}
                    candles={candles}
                    period={period}
                    priceStep={
                      Number(current.priceTickUnits ?? 0) /
                      Number(assetScales[current.quoteAsset] ?? 1)
                    }
                    pricePrecision={current.pricePrecision ?? (isInverseOption(current) ? 4 : 2)}
                    volumeUnit={current.baseAsset}
                    demo={false}
                    unavailable={candles.length === 0}
                    onLoadMoreHistory={onLoadMoreCandles}
                  />
                ) : (
                  <div className="option-chart-empty muted">
                    {t("Select an option contract above to view its K-Line chart.")}
                  </div>
                )}
              </div>
            ) : null}
          </section>

          <section
            data-option-tour-target="greeks"
            className={`option-account-shell ${activeTourStepId === "greeks" ? "option-tour-highlight" : ""}`}
          >
            <div
              className="trade-account-tabs"
              role="tablist"
              aria-label={t("Option account data")}
            >
              <button
                type="button"
                role="tab"
                aria-selected={accountTab === "positions"}
                className={accountTab === "positions" ? "active" : ""}
                onClick={() => setAccountTab("positions")}
              >
                {t("Positions & Orders")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={accountTab === "greeks"}
                className={accountTab === "greeks" ? "active" : ""}
                onClick={() => setAccountTab("greeks")}
              >
                {t("Greeks & Portfolio Margin")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={accountTab === "triggers"}
                className={accountTab === "triggers" ? "active" : ""}
                onClick={() => setAccountTab("triggers")}
              >
                {t("TP & SL")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={accountTab === "settings"}
                className={accountTab === "settings" ? "active" : ""}
                onClick={() => setAccountTab("settings")}
              >
                {t("Account Risk")}
              </button>
            </div>
            <div className="trade-account-body" role="tabpanel">
              {accountTab === "positions" ? (
                <Panel dense className="trade-orders-panel">
                  <TradingAccountTables
                    market={current}
                    markets={markets}
                    productLine={PRODUCT_LINES.option}
                    assetScales={assetScales}
                    positions={positions}
                    orders={openOrders}
                    triggers={triggerOrders}
                    account={accountView}
                    leverageSetting={leverageSetting}
                    events={realtimeEvents}
                    loggedIn={!!session}
                    commandPending={pendingForUser}
                    userId={currentAccountUserId(session)}
                    onNotice={onNotice}
                  />
                </Panel>
              ) : null}
              {accountTab === "greeks" ? (
                <OptionGreeksPanel
                  userId={currentAccountUserId(session)}
                  loggedIn={!!session}
                  positions={positions}
                />
              ) : null}
              {accountTab === "triggers" ? (
                <Panel dense className="trade-orders-panel">
                  <TriggerOrders
                    rows={triggerOrders}
                    pending={pendingForUser}
                    productLine={PRODUCT_LINES.option}
                    userId={currentAccountUserId(session)}
                    market={current}
                    assetScales={assetScales}
                    onDone={(value) => {
                      onNotice(value)
                      onRefresh()
                    }}
                  />
                </Panel>
              ) : null}
              {accountTab === "settings" ? (
                <TradingAccountControls
                  marginMode={orderSettings.marginMode}
                  userId={currentAccountUserId(session)}
                  instrumentId={current?.instrumentId ?? ""}
                  symbol={current?.symbol ?? ""}
                  productLine={PRODUCT_LINES.option}
                  positions={positions}
                  settleAsset={current?.settleAsset ?? current?.quoteAsset ?? "USDT"}
                  assetScale={
                    current ? assetScales[current.settleAsset ?? current.quoteAsset] : undefined
                  }
                  priceTickUnits={current?.priceTickUnits}
                  priceScale={current ? assetScales[current.quoteAsset] : undefined}
                  quantityStepUnits="1"
                  quantityScale="1"
                  accountView={accountView}
                  onRefresh={onRefresh}
                  onSettingsChange={onSettingsChange}
                />
              ) : null}
            </div>
          </section>

          {mode === "pro" ? (
            <section className="option-pro-trades" aria-label={t("Recent Option Trades")}>
              <div className="option-pro-trades-head">
                <strong>{t("Recent Trades")}</strong>
              </div>
              <div className="option-pro-trades-grid">
                <div>
                  <div className="option-pro-trades-sub positive">{t("European Call Options")}</div>
                  <table className="option-mini-trades-table mono">
                    <thead>
                      <tr>
                        <th>{t("Contract")}</th>
                        <th>{t("Price")}</th>
                        <th>{t("Qty")}</th>
                        <th>{t("Time")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {callTrades.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="muted">
                            {t("No recent Call trades")}
                          </td>
                        </tr>
                      ) : (
                        callTrades.slice(0, 8).map((tr, idx) => (
                          <tr key={String(tr["tradeId"] ?? idx)}>
                            <td>{String(tr["instrumentId"] ?? "—")}</td>
                            <td className="positive">${String(tr["price"] ?? "—")}</td>
                            <td>{String(tr["quantity"] ?? "—")}</td>
                            <td className="muted">
                              {tr["executedAt"]
                                ? new Date(String(tr["executedAt"])).toLocaleTimeString()
                                : "—"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <div>
                  <div className="option-pro-trades-sub negative">{t("European Put Options")}</div>
                  <table className="option-mini-trades-table mono">
                    <thead>
                      <tr>
                        <th>{t("Contract")}</th>
                        <th>{t("Price")}</th>
                        <th>{t("Qty")}</th>
                        <th>{t("Time")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {putTrades.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="muted">
                            {t("No recent Put trades")}
                          </td>
                        </tr>
                      ) : (
                        putTrades.slice(0, 8).map((tr, idx) => (
                          <tr key={String(tr["tradeId"] ?? idx)}>
                            <td>{String(tr["instrumentId"] ?? "—")}</td>
                            <td className="negative">${String(tr["price"] ?? "—")}</td>
                            <td>{String(tr["quantity"] ?? "—")}</td>
                            <td className="muted">
                              {tr["executedAt"]
                                ? new Date(String(tr["executedAt"])).toLocaleTimeString()
                                : "—"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          ) : null}
        </div>

        {mode === "easy" || drawerOpen ? (
          <OptionOrderDrawer
            market={current}
            quote={current ? (quotes[current.instrumentId] ?? null) : null}
            spotPrice={spotPrice}
            book={book}
            latestTrade={
              current
                ? (recentTrades.find(
                    (tr) => String(tr["instrumentId"] ?? "") === current.instrumentId,
                  ) ??
                  recentTrades[0] ??
                  null)
                : null
            }
            assetScales={assetScales}
            balances={balances}
            positions={positions}
            session={session}
            accountReady={accountReady}
            productDisabled={productDisabled}
            orderSettings={orderSettings}
            intent={ticketIntent}
            isDrawerMode={mode === "pro"}
            onCloseDrawer={() => setDrawerOpen(false)}
            onRefresh={onRefresh}
            onNotice={onNotice}
            tourHighlighted={activeTourStepId === "ticket"}
          />
        ) : null}
      </div>
    </div>
  )
}
