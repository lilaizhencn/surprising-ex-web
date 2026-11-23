import { AlertCircle, CheckCircle2, ChevronDown, Info, Star, X } from "lucide-react"
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { ApiError } from "../../api/client"
import {
  loadAssetScales,
  loadFundingPayments,
  loadFundingRateHistory,
  loadFundingSettlement,
  loadMarket,
  loadMarkets,
} from "../../api/endpoints"
import { mapMarket } from "../../api/mappers"
import type {
  ApiBalance,
  ApiFundingPayment,
  ApiFundingRate,
  ApiOrder,
  ApiTriggerOrder,
} from "../../api/types"
import { BalanceSchema, OrderSchema, TriggerOrderSchema } from "../../api/types"
import { PriceChart } from "../../components/trading/PriceChart"
import { AssetIcon, Panel, Price, SearchField, StateView } from "../../components/ui/Primitives"
import { useRealtime } from "../../hooks/useRealtime"
import { marketListPrices } from "../../hooks/useRealtimeAssets"
import { t, tf } from "../../i18n"
import { config } from "../../lib/config"
import { demoMarkets } from "../../lib/demo"
import { formatCompactNumber, formatNumber, formatPercent, formatPrice } from "../../lib/format"
import { isPositiveDecimal, stepUnitsToDecimal, unitsToDecimal } from "../../lib/units"
import { toggleFavoriteMarket, useFavoriteMarkets } from "../../state/favoriteMarkets"
import {
  type PendingOrderCommand,
  pendingOrderChanged,
  readPendingCommand,
} from "../../state/pendingOrders"
import { currentAccountUserId, useSession } from "../../state/session"
import { type Market, PRODUCT_LINES, type ProductLine } from "../../types/domain"
import {
  FundingCountdown,
  FundingMarketHistory,
  FundingPayments,
  formatFundingRate,
} from "./FundingPanels"
import { GridTradingPanel } from "./GridTradingPanel"
import { IndexPriceDetails } from "./IndexPriceDetails"
import { marketPriceFromRecord } from "./marketData"
import { marketQuantitySpec } from "./marketQuantity"
import { OptionMarketPanel } from "./OptionMarketPanel"
import { ReferencePrice } from "./ReferencePrice"
import { TradeMarketPanel } from "./TradeMarketPanel"
import { TradingAccountControls, type TradingOrderSettings } from "./TradingAccountControls"
import { TradingAccountTables } from "./TradingAccountTables"
import { useDayStats } from "./useDayStats"
import { TradingOrderTicket } from "./TradingOrderTicket"
import type { LeverageSettings } from "./TradingTicketControls"
import { TriggerOrders } from "./TriggerOrders"
import { formatTradeQuantity, isDollarQuote, priceDisplayPrecision } from "./tradeFormatting"
import { useTradeMarketData } from "./useTradeMarketData"

const views = [
  {
    key: "spot",
    line: PRODUCT_LINES.spot,
    title: "Spot Trading",
  },
  {
    key: "usd-m-perpetuals",
    line: PRODUCT_LINES.usdMPerpetual,
    title: "USD-M Perpetual",
  },
  {
    key: "coin-m-perpetuals",
    line: PRODUCT_LINES.coinMPerpetual,
    title: "Coin-M Perpetual",
  },
  {
    key: "delivery-futures",
    line: PRODUCT_LINES.usdMDelivery,
    title: "Delivery Futures",
  },
  {
    key: "coin-m-delivery",
    line: PRODUCT_LINES.coinMDelivery,
    title: "Coin-M Delivery",
  },
  {
    key: "options",
    line: PRODUCT_LINES.option,
    title: "Options Trading",
  },
] as const

const productKeyAliases: Readonly<Record<string, string>> = {
  "usd-perpetual": "usd-m-perpetuals",
  "coin-perpetual": "coin-m-perpetuals",
}

const TradePriceChart = memo(PriceChart)

export function TradePage({ productKey }: { readonly productKey: string }) {
  const normalizedProductKey = productKeyAliases[productKey] ?? productKey
  const view = views.find((candidate) => candidate.key === normalizedProductKey) ?? views[0]
  const optionProduct = view.line === PRODUCT_LINES.option
  const deliveryProduct =
    view.line === PRODUCT_LINES.usdMDelivery || view.line === PRODUCT_LINES.coinMDelivery
  const fundingProduct =
    view.line === PRODUCT_LINES.usdMPerpetual || view.line === PRODUCT_LINES.coinMPerpetual
  const session = useSession()
  const [markets, setMarkets] = useState<readonly Market[]>([])
  const [selected, setSelected] = useState<string>("")
  const selectedMarketRef = useRef("")
  useEffect(() => {
    selectedMarketRef.current = selected
  }, [selected])
  const [pairSearch, setPairSearch] = useState("")
  const [pairTab, setPairTab] = useState<"all" | "favorites">("all")
  const [pairOpen, setPairOpen] = useState(false)
  const [contractInfoOpen, setContractInfoOpen] = useState(false)
  const pairPickerRef = useRef<HTMLDivElement>(null)
  const positionPairPopover = useCallback((element: HTMLDivElement | null) => {
    const anchor = pairPickerRef.current?.getBoundingClientRect()
    if (!element || !anchor) return
    element.style.left = `${Math.max(16, Math.min(anchor.left, window.innerWidth - element.offsetWidth - 16))}px`
    element.style.top = `${anchor.bottom + 12}px`
  }, [])
  const favorites = useFavoriteMarkets()
  const [leverageSetting, setLeverageSetting] = useState<LeverageSettings | null>(null)
  const [openOrders, setOpenOrders] = useState<readonly ApiOrder[]>([])
  const [triggerOrders, setTriggerOrders] = useState<readonly ApiTriggerOrder[]>([])
  const [balances, setBalances] = useState<readonly ApiBalance[]>([])
  const [assetScales, setAssetScales] = useState<Readonly<Record<string, string>>>({})
  const [positions, setPositions] = useState<readonly Record<string, unknown>[]>([])
  const [fundingPayments, setFundingPayments] = useState<readonly ApiFundingPayment[]>([])
  const [fundingPaymentsError, setFundingPaymentsError] = useState("")
  const [fundingHistory, setFundingHistory] = useState<readonly ApiFundingRate[]>([])
  const [fundingSettlement, setFundingSettlement] = useState<Record<string, unknown> | null>(null)
  const [fundingMarketError, setFundingMarketError] = useState("")
  const [marketsRequestFinished, setMarketsRequestFinished] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [period, setPeriod] = useState("15m")
  const [accountTab, setAccountTab] = useState<
    "positions" | "triggers" | "fundingMarket" | "fundingPayments" | "settings"
  >("positions")
  useEffect(() => {
    setAccountTab((tab) => {
      if (!fundingProduct && (tab === "fundingMarket" || tab === "fundingPayments")) {
        return "positions"
      }
      if (view.line === PRODUCT_LINES.spot && (tab === "triggers" || tab === "settings")) {
        return "positions"
      }
      return tab
    })
  }, [fundingProduct, view.line])
  const [orderSettings, setOrderSettings] = useState<TradingOrderSettings>({
    marginMode: "CROSS",
    positionMode: "ONE_WAY",
    positionSide: "NET",
  })
  const [pendingCommand, setPendingCommand] = useState<PendingOrderCommand | null>(() =>
    readPendingCommand(String(currentAccountUserId(session) ?? "")),
  )
  useEffect(() => {
    const update = () => setPendingCommand(readPendingCommand(String(currentAccountUserId(session) ?? "")))
    update()
    window.addEventListener("storage", update)
    window.addEventListener(pendingOrderChanged, update)
    return () => {
      window.removeEventListener("storage", update)
      window.removeEventListener(pendingOrderChanged, update)
    }
  }, [currentAccountUserId(session)])
  const pendingForUser =
    pendingCommand !== null && pendingCommand.userId === String(currentAccountUserId(session) ?? "")
  const [notice, setNotice] = useState<{ id: number; message: string; error: boolean } | null>(null)
  const notify = useCallback((message: string, error = false) => {
    setNotice((previous) => (message ? { id: (previous?.id ?? 0) + 1, message, error } : null))
  }, [])
  const clearNotice = useCallback(() => setNotice(null), [])
  const [selectedBookPrice, setSelectedBookPrice] = useState<{
    price: string
    instrumentId: string
    productLine: ProductLine
    userId: string
  } | null>(null)
  const [ticketMode, setTicketMode] = useState<"standard" | "grid">("standard")
  const [bookDepth, setBookDepth] = useState<10 | 20 | 50>(50)
  const demo = config.demoDataEnabled && !marketsRequestFinished
  const availableMarkets = markets.length > 0 ? markets : demo ? demoMarkets : []
  useEffect(() => {
    if (!pairOpen && !contractInfoOpen) return
    const closePopovers = () => {
      setPairOpen(false)
      setContractInfoOpen(false)
    }
    const closeOutside = (event: PointerEvent) => {
      if (!pairPickerRef.current?.contains(event.target as Node)) closePopovers()
    }
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePopovers()
    }
    window.addEventListener("resize", closePopovers)
    document.addEventListener("pointerdown", closeOutside)
    document.addEventListener("keydown", closeEscape)
    return () => {
      window.removeEventListener("resize", closePopovers)
      document.removeEventListener("pointerdown", closeOutside)
      document.removeEventListener("keydown", closeEscape)
    }
  }, [pairOpen, contractInfoOpen])
  const current = useMemo(() => {
    return (
      availableMarkets.find((market) => market.instrumentId === selected) ??
      availableMarkets[0] ??
      null
    )
  }, [availableMarkets, selected])
  const selectBookPrice = useCallback(
    (price: string) => {
      if (current && isPositiveDecimal(price))
        setSelectedBookPrice({
          price,
          instrumentId: current.instrumentId,
          productLine: view.line,
          userId: String(currentAccountUserId(session) ?? ""),
        })
    },
    [current?.instrumentId, view.line, currentAccountUserId(session)],
  )
  const realtime = useRealtime(
    session,
    current?.instrumentId ?? "",
    view.line,
    period,
    bookDepth,
    current?.instrumentId && period !== "1m"
      ? [
          {
            channel: "candles",
            instrumentId: current.instrumentId,
            productLine: view.line,
            period: "1m",
          },
        ]
      : [],
  )
  const dayStats = useDayStats(current?.instrumentId, view.line, realtime.events, realtime.state)
  const privateAccount = realtime.views[view.line]
  const [accountProjectionReady, setAccountProjectionReady] = useState(false)
  const accountReady = Boolean(session && accountProjectionReady && privateAccount?.ready())
  const {
    candles,
    recentTrades,
    book,
    marketQuotes,
    funding,
    markPrice,
    indexPrice,
    marketDataError,
  } = useTradeMarketData(
    current,
    markets,
    view.line,
    period,
    assetScales,
    realtime.events,
    setError,
  )
  const lastTradePrice = current
    ? marketPriceFromRecord(recentTrades[0] ?? {}, current, assetScales)
    : null
  const tabSymbol = current?.symbol ?? "—"
  const tabPrice = current ? (marketQuotes[current.instrumentId] ?? current.price) : null
  const tabTitle = `${formatPrice(tabPrice, priceDisplayPrecision(current, assetScales))} ${tabSymbol} · ${t(view.title)} | AETERN`
  useEffect(() => {
    const defaultTitle = document.title
    return () => {
      document.title = defaultTitle
    }
  }, [])
  useEffect(() => {
    if (document.title !== tabTitle) document.title = tabTitle
  }, [tabTitle])
  const handleLeverageChange = useCallback((setting: LeverageSettings | null) => {
    setLeverageSetting(setting)
    if (setting) setOrderSettings((previous) => ({ ...previous, marginMode: setting.marginMode }))
  }, [])
  const listPrices = marketListPrices(realtime.events, view.line)
  const displayedDayStats = useMemo(() => {
    if (!current) return null
    const close = marketQuotes[current.instrumentId] ?? dayStats?.close ?? current.price
    const initialClose = current.price
    const change = dayStats?.change ?? current.change24h
    const open =
      dayStats?.open ??
      (initialClose !== null && current.change24h !== null && current.change24h > -100
        ? initialClose / (1 + current.change24h / 100)
        : null)
    const baseHigh = dayStats?.high ?? current.high24h
    const baseLow = dayStats?.low ?? current.low24h
    return {
      open,
      close,
      high: close === null ? baseHigh : Math.max(baseHigh ?? close, close),
      low: close === null ? baseLow : Math.min(baseLow ?? close, close),
      volume: dayStats ? dayStats.volume : current.volume24h,
      quoteVolume: dayStats?.quoteVolume ?? current.quoteVolume24h,
      change: open && close ? ((close - open) / open) * 100 : change,
    }
  }, [current, dayStats, marketQuotes])
  const openInterestQuantity = useMemo(() => {
    if (!current || realtime.state !== "live") return ""
    const event = realtime.events.find(
      (row) =>
        row.channel === "openInterest" &&
        row["instrumentId"] === current.instrumentId &&
        row.productLine === view.line,
    )
    const data = event?.data as Record<string, unknown> | undefined
    if (data?.["status"] !== "READY") return ""
    try {
      const spec = marketQuantitySpec(current, assetScales)
      return stepUnitsToDecimal(String(data["openInterestSteps"]), spec.unitSize, spec.scale)
    } catch {
      return ""
    }
  }, [current, view.line, realtime.events, realtime.state, assetScales])

  useEffect(() => {
    setBalances([])
    setPositions([])
    setOpenOrders([])
    setTriggerOrders([])
  }, [currentAccountUserId(session), view.line])

  useEffect(() => {
    const account = privateAccount
    const clearAccount = () => {
      setAccountProjectionReady(false)
      setBalances([])
      setPositions([])
      setOpenOrders([])
      setTriggerOrders([])
    }
    if (!session || !account?.ready()) {
      clearAccount()
      return
    }
    if (account?.ready())
      setOrderSettings((previous) => ({
        ...previous,
        positionMode: account.positionMode === "HEDGE" ? "HEDGE" : "ONE_WAY",
        positionSide:
          account.positionMode === "HEDGE"
            ? previous.positionSide === "NET"
              ? "LONG"
              : previous.positionSide
            : "NET",
      }))
    const parsedBalances = account.rows("balance").map((row) => BalanceSchema.safeParse(row))
    const parsedOrders = account
      .rows("order")
      .filter((row) => row["status"] === "OPEN")
      .map((row) =>
        OrderSchema.safeParse({
          ...row,
          status: Number(row["executedQuantitySteps"]) > 0 ? "PARTIALLY_FILLED" : "ACCEPTED",
        }),
      )
    const parsedTriggers = account
      .rows("trigger")
      .filter(
        (row) =>
          ["PENDING", "TRIGGERING"].includes(String(row["status"])) &&
          row["instrumentId"] === current?.instrumentId,
      )
      .map((row) => TriggerOrderSchema.safeParse(row))
    if ([...parsedBalances, ...parsedOrders, ...parsedTriggers].some((result) => !result.success)) {
      clearAccount()
      setError(t("Invalid account update; waiting for a new snapshot"))
      return
    }
    setBalances(parsedBalances.flatMap((result) => (result.success ? [result.data] : [])))
    setPositions(account.rows("position").filter((row) => Number(row["signedQuantitySteps"]) !== 0))
    setOpenOrders(parsedOrders.flatMap((result) => (result.success ? [result.data] : [])))
    setTriggerOrders(parsedTriggers.flatMap((result) => (result.success ? [result.data] : [])))
    setAccountProjectionReady(true)
    // Expire the usable projection even when no public market tick causes a render.
    const timer = window.setTimeout(
      clearAccount,
      Math.max(0, account.receivedAt + 15_000 - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [current?.instrumentId, privateAccount, realtime.revision, session, view.line])

  const handleSettingsChange = useCallback((settings: TradingOrderSettings) => {
    setOrderSettings(settings)
  }, [])
  const toggleFavorite = useCallback(
    (instrumentId: string) => {
      const favoriteKey = `${view.line}:${instrumentId}`
      toggleFavoriteMarket(favoriteKey)
    },
    [view.line],
  )
  const selectPair = useCallback((instrumentId: string) => {
    setSelected(instrumentId)
    setPairOpen(false)
    const url = new URL(window.location.href)
    url.searchParams.set("instrumentId", instrumentId)
    window.history.replaceState(null, "", url)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setMarketsRequestFinished(false)
    setError(null)
    setMarkets([])
    setSelected("")
    selectedMarketRef.current = ""
    let pending = false
    let marketErrorMessage: string | null = null
    const refreshMarkets = async () => {
      if (pending) return
      pending = true
      try {
        const rows = await loadMarkets(view.line, controller.signal, true)
        if (controller.signal.aborted) return
        const routeRequested = new URLSearchParams(window.location.search).get("instrumentId")
        const requested = routeRequested ?? selectedMarketRef.current
        const productMarkets = rows
          .map(mapMarket)
          .filter((market) => market.productLine === view.line)
        if (
          (deliveryProduct || optionProduct) &&
          requested &&
          !productMarkets.some((market) => market.instrumentId === requested)
        ) {
          const historical = mapMarket(await loadMarket(requested, view.line))
          if (
            historical.productLine !== view.line ||
            historical.instrumentId !== requested ||
            historical.status !== "CLOSED"
          )
            throw new Error(t("Contract metadata is unavailable. Refresh to retry."))
          productMarkets.push(historical)
        }
        if (
          controller.signal.aborted ||
          routeRequested !== new URLSearchParams(window.location.search).get("instrumentId")
        )
          return
        setSelected((previous) =>
          productMarkets.some((market) => market.instrumentId === previous)
            ? previous
            : (productMarkets.find((market) => market.instrumentId === requested)?.instrumentId ??
              productMarkets[0]?.instrumentId ??
              ""),
        )
        setMarkets(productMarkets)
        setMarketsRequestFinished(true)
        if (marketErrorMessage) {
          const stale = marketErrorMessage
          marketErrorMessage = null
          setError((previous) => (previous === stale ? null : previous))
        }
      } catch (reason: unknown) {
        if (!controller.signal.aborted) {
          setMarketsRequestFinished(true)
          const message = tradeError("Market list", reason)
          marketErrorMessage = message
          setError(message)
        }
      } finally {
        pending = false
      }
    }
    void refreshMarkets()
    const timer = window.setInterval(() => void refreshMarkets(), 60_000)
    return () => {
      window.clearInterval(timer)
      controller.abort()
    }
  }, [view.line, deliveryProduct, optionProduct])
  useEffect(() => {
    let cancelled = false
    let retryTimer: number | undefined
    let scaleErrorMessage: string | null = null
    const fetchScales = () => {
      void loadAssetScales()
        .then((scales) => {
          if (cancelled) return
          setAssetScales(scales)
          if (scaleErrorMessage) {
            const stale = scaleErrorMessage
            scaleErrorMessage = null
            setError((previous) => (previous === stale ? null : previous))
          }
        })
        .catch((reason: unknown) => {
          if (cancelled) return
          const message = tradeError("Asset scales", reason)
          scaleErrorMessage = message
          setError(message)
          retryTimer = window.setTimeout(fetchScales, 2000)
        })
    }
    fetchScales()
    return () => {
      cancelled = true
      if (retryTimer !== undefined) window.clearTimeout(retryTimer)
    }
  }, [])

  useEffect(() => {
    setFundingHistory([])
    setFundingSettlement(null)
    setFundingMarketError("")
    if (!current || accountTab !== "fundingMarket" || !fundingProduct) return
    let cancelled = false
    void loadFundingRateHistory(current.instrumentId, view.line)
      .then((history) => {
        if (cancelled) return
        setFundingHistory(history)
        if (history.length === 0) {
          setFundingSettlement(null)
          return
        }
        void loadFundingSettlement(current.instrumentId, view.line)
          .then((settlement) => {
            if (!cancelled) setFundingSettlement(settlement)
          })
          .catch((reason: unknown) => {
            if (cancelled) return
            setFundingSettlement(null)
            if (!(reason instanceof ApiError && reason.status === 404))
              notify(tradeError("Funding market history", reason), true)
          })
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setFundingHistory([])
        setFundingSettlement(null)
        notify(tradeError("Funding market history", reason), true)
      })
    return () => {
      cancelled = true
    }
  }, [accountTab, current?.instrumentId, view.line, fundingProduct, notify])

  useEffect(() => {
    setFundingPayments([])
    setFundingPaymentsError("")
    if (!current || !session || accountTab !== "fundingPayments" || !fundingProduct) return
    let cancelled = false
    void loadFundingPayments(currentAccountUserId(session), current.instrumentId, view.line)
      .then((rows) => {
        if (!cancelled) setFundingPayments(rows)
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setFundingPayments([])
        notify(tradeError("Funding payments", reason), true)
      })
    return () => {
      cancelled = true
    }
  }, [
    accountTab,
    current?.instrumentId,
    currentAccountUserId(session),
    view.line,
    fundingProduct,
    notify,
  ])

  return (
    <div className="trade-page">
      {notice && (
        <TradeToast
          key={notice.id}
          message={notice.message}
          error={notice.error}
          onClose={clearNotice}
        />
      )}
      <TradePageErrorToast
        demo={demo}
        error={error}
        marketDataError={marketDataError}
        notify={notify}
      />
      <div className="trade-shell">
        <header className="trade-market-header">
          <div>
            <div className="trade-pair-picker" ref={pairPickerRef}>
              <h1>
                <button
                  type="button"
                  className="trade-pair-trigger"
                  aria-expanded={pairOpen}
                  aria-label={t("Select trading pair")}
                  onClick={() => setPairOpen((open) => !open)}
                >
                  {current ? <AssetIcon asset={current.baseAsset} /> : null}
                  <span>{current?.symbol ?? "—"}</span>
                  <ChevronDown size={17} />
                </button>
                <button
                  type="button"
                  className="trade-contract-info-trigger"
                  aria-label={t("Contract information")}
                  aria-expanded={contractInfoOpen}
                  onClick={() => setContractInfoOpen((open) => !open)}
                >
                  <Info size={17} />
                </button>
              </h1>
              {contractInfoOpen && current ? (
                <div
                  ref={positionPairPopover}
                  className="trade-contract-popover"
                  role="dialog"
                  aria-label={t("Contract information")}
                >
                  <strong>{current.symbol}</strong>
                  <dl>
                    <div>
                      <dt>{t("Product")}</dt>
                      <dd>{t(view.title)}</dd>
                    </div>
                    <div>
                      <dt>{t("Base / Quote")}</dt>
                      <dd>
                        {current.baseAsset} / {current.quoteAsset}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("Settlement")}</dt>
                      <dd>{current.settleAsset ?? current.quoteAsset}</dd>
                    </div>
                    <div>
                      <dt>{t("Price tick")}</dt>
                      <dd>
                        {current.priceTickUnits && assetScales[current.quoteAsset]
                          ? Number(current.priceTickUnits) / Number(assetScales[current.quoteAsset])
                          : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("Contract size")}</dt>
                      <dd>
                        {current.contractMultiplierPpm
                          ? current.contractMultiplierPpm / 1_000_000
                          : "—"}{" "}
                        {current.contractValueAsset ?? current.baseAsset}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("Max leverage")}</dt>
                      <dd>{current.maxLeverage ? `${current.maxLeverage}×` : "—"}</dd>
                    </div>
                  </dl>
                </div>
              ) : null}
              {pairOpen ? (
                <div className="trade-pair-popover" ref={positionPairPopover}>
                  <SearchField
                    value={pairSearch}
                    onChange={setPairSearch}
                    placeholder={t("Search pairs...")}
                  />
                  <div className="trade-tabs">
                    <button
                      type="button"
                      className={pairTab === "all" ? "active" : ""}
                      onClick={() => setPairTab("all")}
                    >
                      {" "}
                      {t("All")}{" "}
                    </button>
                    <button
                      type="button"
                      className={pairTab === "favorites" ? "active" : ""}
                      onClick={() => setPairTab("favorites")}
                    >
                      {" "}
                      {t("Favorites")}{" "}
                    </button>
                  </div>
                  <PairMarketList
                    markets={markets}
                    productLine={view.line}
                    listPrices={listPrices}
                    selectedSymbol={current?.instrumentId}
                    search={pairSearch}
                    favoritesOnly={pairTab === "favorites"}
                    favorites={favorites}
                    assetScales={assetScales}
                    onSelect={selectPair}
                    onFavorite={toggleFavorite}
                  />
                </div>
              ) : null}
            </div>
          </div>
          <div>
            <small>{t("Last Price")}</small>
            <strong className="positive mono">
              <Price
                value={
                  lastTradePrice ??
                  candles.at(-1)?.close ??
                  (current ? marketQuotes[current.instrumentId] : null) ??
                  current?.price ??
                  null
                }
                dollar={isDollarQuote(current?.quoteAsset)}
                pricePrecision={priceDisplayPrecision(current, assetScales)}
              />
            </strong>
          </div>
          <div>
            <small>{t("24h Change")}</small>
            <strong
              className={(displayedDayStats?.change ?? 0) >= 0 ? "positive mono" : "negative mono"}
            >
              {formatPercent(displayedDayStats?.change ?? null)}
            </strong>
          </div>
          <div className="trade-stat-extra">
            <small>{t("24h Open")}</small>
            <strong className="mono">
              <Price
                value={displayedDayStats?.open ?? null}
                dollar={isDollarQuote(current?.quoteAsset)}
                pricePrecision={priceDisplayPrecision(current, assetScales)}
              />
            </strong>
          </div>
          <div className="trade-stat-extra">
            <small>{t("24h High")}</small>
            <strong className="mono">
              <Price
                value={displayedDayStats?.high ?? null}
                dollar={isDollarQuote(current?.quoteAsset)}
                pricePrecision={priceDisplayPrecision(current, assetScales)}
              />
            </strong>
          </div>
          <div className="trade-stat-extra">
            <small>{t("24h Low")}</small>
            <strong className="mono">
              <Price
                value={displayedDayStats?.low ?? null}
                dollar={isDollarQuote(current?.quoteAsset)}
                pricePrecision={priceDisplayPrecision(current, assetScales)}
              />
            </strong>
          </div>
          <div className="trade-stat-extra">
            <small>{t("24h Close")}</small>
            <strong className="mono">
              <Price
                value={displayedDayStats?.close ?? null}
                dollar={isDollarQuote(current?.quoteAsset)}
                pricePrecision={priceDisplayPrecision(current, assetScales)}
              />
            </strong>
          </div>
          <div className="trade-stat-volume">
            <small>
              {t("24h Volume")} ({current?.baseAsset}
              {t(")")}
            </small>
            <strong className="mono" title={String(displayedDayStats?.volume ?? "")}>
              {formatTradeQuantity(displayedDayStats ? String(displayedDayStats.volume) : "")}
            </strong>
          </div>
          <div className="trade-stat-volume">
            <small>
              {t("24h Turnover")} ({current?.quoteAsset}
              {t(")")}
            </small>
            <strong
              className="mono"
              title={
                displayedDayStats?.quoteVolume == null
                  ? ""
                  : formatNumber(displayedDayStats.quoteVolume, 2)
              }
            >
              {formatCompactNumber(displayedDayStats?.quoteVolume)}
            </strong>
          </div>
          {view.line !== PRODUCT_LINES.spot && view.line !== PRODUCT_LINES.option ? (
            <>
              <div>
                <small>{t("Mark price")}</small>
                <strong className="mono">
                  <ReferencePrice
                    eventTime={markPrice?.["eventTime"]}
                    connected={realtime.state === "live"}
                  >
                    <Price
                      value={numberValue(markPrice, "markPrice")}
                      dollar={isDollarQuote(current?.quoteAsset)}
                      pricePrecision={priceDisplayPrecision(current, assetScales)}
                    />
                  </ReferencePrice>
                </strong>
              </div>
              <div>
                <div className="index-price-label">
                  <small>{t("Index price")}</small>
                  <IndexPriceDetails
                    index={indexPrice}
                    precision={priceDisplayPrecision(current, assetScales)}
                  />
                </div>
                <strong className="mono">
                  <ReferencePrice
                    eventTime={indexPrice?.["eventTime"]}
                    connected={realtime.state === "live"}
                  >
                    <Price
                      value={numberValue(indexPrice, "indexPrice")}
                      dollar={isDollarQuote(current?.quoteAsset)}
                      pricePrecision={priceDisplayPrecision(current, assetScales)}
                    />
                  </ReferencePrice>
                </strong>
              </div>
              <div>
                <small>{t("Open interest")}</small>
                <strong className="mono" title={openInterestQuantity}>
                  {formatTradeQuantity(openInterestQuantity)}
                </strong>
              </div>
              {fundingProduct && (
                <div className="funding-summary">
                  <small>{t("Funding / Next funding")}</small>
                  <strong className="mono">
                    <span className="positive">{formatFundingRate(funding)}</span> ·{" "}
                    <FundingCountdown value={funding} />
                  </strong>
                </div>
              )}
            </>
          ) : null}
        </header>
        <main className="trade-main">
          {view.line === PRODUCT_LINES.option ? (
            <>
              <OptionDetails market={current} scales={assetScales} />
              {current ? (
                <OptionMarketPanel
                  key={current.instrumentId}
                  market={current}
                  markets={markets}
                  scales={assetScales}
                  onSelect={selectPair}
                />
              ) : null}
            </>
          ) : null}
          {view.key === "delivery-futures" || view.key === "coin-m-delivery" ? (
            <DeliveryDetails market={current} scales={assetScales} />
          ) : null}
          <div className="trade-chart-toolbar">
            {["1m", "5m", "15m", "1h", "4h", "1d"].map((value) => (
              <button
                type="button"
                className={period === value ? "active" : ""}
                key={value}
                onClick={() => setPeriod(value)}
              >
                {value}
              </button>
            ))}
          </div>
          <TradePriceChart
            key={`${view.line}:${current?.instrumentId ?? ""}`}
            candles={candles}
            period={period}
            priceStep={
              Number(current?.priceTickUnits ?? 0) /
              Number(assetScales[current?.quoteAsset ?? ""] ?? 1)
            }
            pricePrecision={priceDisplayPrecision(current, assetScales)}
            volumeUnit={current?.baseAsset ?? ""}
            demo={demo}
            unavailable={!demo && candles.length === 0}
          />
          <div className="trade-account-shell">
            <div className="trade-account-tabs" role="tablist" aria-label={t("Account data")}>
              <button
                type="button"
                role="tab"
                aria-selected={accountTab === "positions"}
                className={accountTab === "positions" ? "active" : ""}
                onClick={() => setAccountTab("positions")}
              >
                {" "}
                {t("Positions & order state")}{" "}
              </button>
              {view.line !== PRODUCT_LINES.spot ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={accountTab === "triggers"}
                  className={accountTab === "triggers" ? "active" : ""}
                  onClick={() => setAccountTab("triggers")}
                >
                  {" "}
                  {t("TP & SL")}{" "}
                </button>
              ) : null}
              {fundingProduct ? (
                <>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={accountTab === "fundingMarket"}
                    className={accountTab === "fundingMarket" ? "active" : ""}
                    onClick={() => setAccountTab("fundingMarket")}
                  >
                    {" "}
                    {t("Funding market history")}{" "}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={accountTab === "fundingPayments"}
                    className={accountTab === "fundingPayments" ? "active" : ""}
                    onClick={() => setAccountTab("fundingPayments")}
                  >
                    {" "}
                    {t("Funding payment history")}{" "}
                  </button>
                </>
              ) : null}
              {view.line !== PRODUCT_LINES.spot ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={accountTab === "settings"}
                  className={accountTab === "settings" ? "active" : ""}
                  onClick={() => setAccountTab("settings")}
                >
                  {" "}
                  {t("Account settings & risk")}{" "}
                </button>
              ) : null}
            </div>
            <div className="trade-account-body" role="tabpanel">
              {accountTab === "settings" ? (
                <TradingAccountControls
                  marginMode={orderSettings.marginMode}
                  userId={currentAccountUserId(session)}
                  instrumentId={current?.instrumentId ?? ""}
                  symbol={current?.symbol ?? ""}
                  productLine={view.line}
                  positions={positions}
                  settleAsset={current?.settleAsset ?? current?.quoteAsset ?? "USDT"}
                  assetScale={
                    current ? assetScales[current.settleAsset ?? current.quoteAsset] : undefined
                  }
                  priceTickUnits={current?.priceTickUnits}
                  priceScale={current ? assetScales[current.quoteAsset] : undefined}
                  quantityStepUnits={
                    current?.productLine === PRODUCT_LINES.spot ? current.quantityStepUnits : "1"
                  }
                  quantityScale={
                    current?.productLine === PRODUCT_LINES.spot && current
                      ? assetScales[current.baseAsset]
                      : "1"
                  }
                  accountView={realtime.views[view.line]}
                  onRefresh={realtime.refresh}
                  onSettingsChange={handleSettingsChange}
                />
              ) : null}
              {accountTab === "positions" ? (
                <Panel dense className="trade-orders-panel">
                  <TradingAccountTables
                    market={current}
                    markets={markets}
                    productLine={view.line}
                    assetScales={assetScales}
                    positions={positions}
                    orders={openOrders}
                    triggers={triggerOrders}
                    account={realtime.views[view.line]}
                    leverageSetting={leverageSetting}
                    events={realtime.events}
                    loggedIn={!!session}
                    commandPending={pendingForUser}
                    userId={currentAccountUserId(session)}
                    onNotice={(message, failed) => {
                      notify(message, failed)
                    }}
                  />
                </Panel>
              ) : null}
              {accountTab === "triggers" && view.line !== PRODUCT_LINES.spot ? (
                <Panel dense className="trade-orders-panel">
                  <TriggerOrders
                    rows={triggerOrders}
                    pending={pendingForUser}
                    productLine={view.line}
                    userId={currentAccountUserId(session)}
                    market={current}
                    assetScales={assetScales}
                    onDone={(value) => {
                      notify(value)
                      realtime.refresh()
                    }}
                  />
                </Panel>
              ) : null}
              {fundingProduct ? (
                <>
                  {accountTab === "fundingMarket" ? (
                    <FundingMarketHistory
                      rows={fundingHistory}
                      settlement={fundingSettlement}
                      error={fundingMarketError}
                    />
                  ) : null}
                  {accountTab === "fundingPayments" ? (
                    <FundingPayments
                      symbol={current?.symbol ?? "—"}
                      rows={fundingPayments}
                      error={fundingPaymentsError}
                      assetScales={assetScales}
                    />
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        </main>
        <TradeMarketPanel
          current={current}
          productLine={view.line}
          assetScales={assetScales}
          book={book}
          recentTrades={recentTrades}
          bookDepth={bookDepth}
          onBookDepthChange={setBookDepth}
          onPriceSelect={selectBookPrice}
        />
        <div className="trade-order-pane-container">
          <div className="trade-pane-mode-tabs">
            <button
              type="button"
              className={ticketMode === "standard" ? "active" : ""}
              onClick={() => setTicketMode("standard")}
            >
              {t("Manual Trade")}
            </button>
            <button
              type="button"
              className={ticketMode === "grid" ? "active" : ""}
              onClick={() => setTicketMode("grid")}
            >
              {t("Grid Bot")}
            </button>
          </div>
          {ticketMode === "standard" ? (
            <TradingOrderTicket
              key={`${view.line}:${current?.instrumentId ?? ""}:${currentAccountUserId(session) ?? "guest"}`}
              current={current}
              productLine={view.line}
              session={session}
              accountReady={accountReady}
              assetScales={assetScales}
              marketQuote={current ? (marketQuotes[current.instrumentId] ?? current.price) : null}
              book={book}
              balances={balances}
              positions={positions}
              openOrders={openOrders}
              orderSettings={orderSettings}
              onSettingsChange={handleSettingsChange}
              leverageSetting={leverageSetting}
              onLeverageChange={handleLeverageChange}
              pendingCommand={pendingForUser ? pendingCommand : null}
              selectedBookPrice={selectedBookPrice}
              onRefresh={realtime.refresh}
              onNotice={notify}
            />
          ) : (
            <GridTradingPanel
              current={current}
              productLine={view.line}
              session={session}
              assetScales={assetScales}
              marketQuote={current ? (marketQuotes[current.instrumentId] ?? current.price) : null}
              onNotice={notify}
            />
          )}
        </div>
      </div>
      {demo ? (
        <div className="demo-banner trade-demo-banner">
          {" "}
          {t("Demo data: prices and charts are for local visual checks only.")}{" "}
        </div>
      ) : null}
    </div>
  )
}

function OptionDetails({
  market,
  scales,
}: {
  readonly market: Market | null
  readonly scales: Readonly<Record<string, string>>
}) {
  return (
    <Panel dense className="contract-details">
      <div className="panel-heading">
        <h2>{t("Option contract")}</h2>
        <a className="route-link" href="/assets/ledger?category=option-exercise&productLine=OPTION">
          {t("Option exercise cash ledger")}
        </a>
      </div>
      <div className="contract-detail-grid">
        <Detail
          label={t("Underlying")}
          value={market ? `${market.baseAsset} · ${market.underlyingInstrumentId ?? "—"}` : "—"}
        />
        <Detail label={t("Expiry")} value={formatDate(market?.expiryTime)} />
        <Detail
          label={t("Strike price")}
          value={
            market?.strikePriceUnits && scales[market.quoteAsset]
              ? `${unitsToDecimal(market.strikePriceUnits, scales[market.quoteAsset] ?? "")} ${market.quoteAsset}`
              : "—"
          }
        />
        <Detail label={t("Call / Put")} value={market?.optionType ?? "—"} />
        <Detail label={t("Exercise")} value={market?.optionExerciseStyle ?? "—"} />
        <Detail label={t("Settlement")} value={market?.settlementMethod ?? "—"} />
      </div>
    </Panel>
  )
}

function DeliveryDetails({
  market,
  scales,
}: {
  readonly market: Market | null
  readonly scales: Readonly<Record<string, string>>
}) {
  return (
    <Panel dense className="contract-details">
      <div className="panel-heading">
        <h2>{t("Delivery contract")}</h2>
        <a
          className="route-link"
          href={`/assets/ledger?category=delivery-ledger&productLine=${market?.productLine ?? PRODUCT_LINES.usdMDelivery}`}
        >
          {t("Delivery cash ledger")}
        </a>
      </div>
      <div className="contract-detail-grid">
        <Detail
          label={t("Contract value")}
          value={
            market?.productLine === PRODUCT_LINES.coinMDelivery
              ? market.notionalMultiplierUnits && scales[market.quoteAsset]
                ? `${unitsToDecimal(market.notionalMultiplierUnits, scales[market.quoteAsset] ?? "")} ${market.quoteAsset}`
                : "—"
              : (market?.contractValueAsset ?? "—")
          }
        />
        <Detail label={t("Expiry")} value={formatDate(market?.expiryTime)} />
        <Detail label={t("Delivery time")} value={formatDate(market?.deliveryTime)} />
        <Detail label={t("Settlement")} value={market?.settlementMethod ?? "—"} />
        <Detail label={t("Contract multiplier")} value={ppmValue(market?.contractMultiplierPpm)} />
        <Detail
          label={t("Maintenance margin")}
          value={ppmValue(market?.maintenanceMarginRatePpm)}
        />
      </div>
    </Panel>
  )
}

function Detail({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="contract-detail">
      <small>{label}</small>
      <strong className="mono">{value}</strong>
    </div>
  )
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString()
}

function ppmValue(value: number | undefined): string {
  return value === undefined ? "—" : `${(value / 10_000).toFixed(4)}%`
}

const PairMarketList = memo(function PairMarketList({
  markets,
  productLine,
  listPrices,
  selectedSymbol,
  search,
  favoritesOnly,
  favorites,
  assetScales,
  onSelect,
  onFavorite,
}: {
  readonly markets: readonly Market[]
  readonly productLine: ProductLine
  readonly listPrices: ReadonlyMap<string, number>
  readonly selectedSymbol: string | undefined
  readonly search: string
  readonly favoritesOnly: boolean
  readonly favorites: readonly string[]
  readonly assetScales: Readonly<Record<string, string>>
  readonly onSelect: (instrumentId: string) => void
  readonly onFavorite: (instrumentId: string) => void
}) {
  const visible = (market: Market) =>
    market.symbol.toLowerCase().includes(search.toLowerCase()) &&
    (!favoritesOnly || favorites.includes(`${productLine}:${market.instrumentId}`))
  return (
    <div className="trade-pair-list">
      {[...markets]
        .sort((a, b) =>
          a.instrumentId === selectedSymbol
            ? -1
            : b.instrumentId === selectedSymbol
              ? 1
              : a.symbol.localeCompare(b.symbol),
        )
        .map((market) => (
          <div
            key={market.instrumentId}
            style={{ display: visible(market) ? undefined : "none" }}
            className={`pair-row ${market.instrumentId === selectedSymbol ? "active" : ""}`}
          >
            <button
              type="button"
              className="pair-favorite"
              aria-label={tf("{p0} {p1} favorite", {
                p0: favorites.includes(`${productLine}:${market.instrumentId}`) ? "Remove" : "Add",
                p1: market.symbol,
              })}
              onClick={() => onFavorite(market.instrumentId)}
            >
              <Star
                size={15}
                fill={
                  favorites.includes(`${productLine}:${market.instrumentId}`)
                    ? "currentColor"
                    : "none"
                }
              />
            </button>
            <button
              type="button"
              className="pair-select"
              onClick={() => onSelect(market.instrumentId)}
            >
              <AssetIcon asset={market.baseAsset} />
              <span>{market.symbol}</span>
            </button>
            <PairMarketValues
              market={market}
              price={listPrices.get(market.instrumentId) ?? market.price}
              assetScales={assetScales}
            />
          </div>
        ))}
      {!markets.some(visible) && (
        <StateView
          kind="empty"
          message={favoritesOnly ? "No favorite pairs yet." : "No matching trading pairs."}
        />
      )}
    </div>
  )
})

function PairMarketValues({
  market,
  price,
  assetScales,
}: {
  readonly market: Market
  readonly price: number | null
  readonly assetScales: Readonly<Record<string, string>>
}) {
  const change = market.change24h
  return (
    <span className="pair-market-values">
      <strong className="mono">
        <Price
          value={price}
          dollar={isDollarQuote(market.quoteAsset)}
          pricePrecision={priceDisplayPrecision(market, assetScales)}
        />
      </strong>
      <small className={change === null ? "mono" : change >= 0 ? "positive mono" : "negative mono"}>
        {formatPercent(change)}
      </small>
    </span>
  )
}

function TradePageErrorToast({
  demo,
  error,
  marketDataError,
  notify,
}: {
  readonly demo: boolean
  readonly error: string | null
  readonly marketDataError: string | undefined
  readonly notify: (message: string, error?: boolean) => void
}) {
  const shown = useRef<{ message: string; at: number } | null>(null)
  const message = demo ? null : [error, marketDataError].filter(Boolean).join("\n")
  useEffect(() => {
    if (!message) return
    const now = Date.now()
    if (shown.current?.message === message && now - shown.current.at < 30_000) return
    shown.current = { message, at: now }
    notify(message, true)
  }, [message, notify])
  return null
}

function TradeToast({
  message,
  error,
  onClose,
}: {
  readonly message: string
  readonly error: boolean
  readonly onClose: () => void
}) {
  const toastRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = toastRef.current
    if (!node) return
    const announcing = node as HTMLDivElement & {
      ariaNotify?: (text: string, options?: { priority?: "important" | "none" }) => void
    }
    const announce = announcing.ariaNotify
    if (typeof announce === "function")
      announce.call(announcing, message, { priority: error ? "important" : "none" })
    if (!node.matches(":popover-open")) node.showPopover()
    let remaining = 3000
    let started = Date.now()
    let timer = window.setTimeout(onClose, remaining)
    const pause = () => {
      window.clearTimeout(timer)
      remaining -= Date.now() - started
    }
    const resume = (event: FocusEvent) => {
      if (node.contains(event.relatedTarget as Node | null)) return
      started = Date.now()
      timer = window.setTimeout(onClose, Math.max(remaining, 300))
    }
    node.addEventListener("focusin", pause)
    node.addEventListener("focusout", resume)
    return () => {
      window.clearTimeout(timer)
      node.removeEventListener("focusin", pause)
      node.removeEventListener("focusout", resume)
      if (node.matches(":popover-open")) node.hidePopover()
    }
  }, [error, message, onClose])
  const toast = (
    <div
      ref={toastRef}
      popover="manual"
      className={`trade-toast ${error ? "trade-toast-error" : "trade-toast-success"}`}
      role="region"
      aria-label={t("Notifications")}
    >
      {error ? (
        <AlertCircle className="trade-toast-icon" size={18} aria-hidden="true" />
      ) : (
        <CheckCircle2 className="trade-toast-icon" size={18} aria-hidden="true" />
      )}
      <span
        className="trade-toast-message"
        role={
          typeof HTMLElement !== "undefined" && "ariaNotify" in HTMLElement.prototype
            ? undefined
            : error
              ? "alert"
              : "status"
        }
      >
        {message}
      </span>
      <button type="button" className="trade-toast-close" onClick={onClose} aria-label={t("Close")}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  )
  return createPortal(toast, document.body)
}

function readError(reason: unknown): string {
  return reason instanceof Error
    ? reason.message
    : t("Trading service is unavailable. Please retry later.")
}

function tradeError(source: string, reason: unknown): string {
  return tf("{p0}: {p1}", { p0: t(source), p1: readError(reason) })
}
function numberValue(row: Record<string, unknown> | null, key: string): number | null {
  const value = row?.[key]
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}
