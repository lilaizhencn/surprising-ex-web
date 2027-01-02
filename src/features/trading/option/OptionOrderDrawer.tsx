import { AlertTriangle, BookOpen, LineChart, ShieldCheck, X } from "lucide-react"
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react"
import type { OptionReference } from "../../../api/optionQuote"
import type { ApiBalance, ApiOrderBook, AuthSession } from "../../../api/types"
import { PriceChart } from "../../../components/trading/PriceChart"
import { DropdownSelect } from "../../../components/ui/DropdownSelect"
import { t } from "../../../i18n"
import { currentAccountUserId } from "../../../state/session"
import { type Candle, type Market, type OrderSide, PRODUCT_LINES } from "../../../types/domain"
import { OrderBook } from "../OrderBook"
import { prepareOrderSubmission, submitPreparedOrder } from "../orderSubmission"
import { balanceAmount, levelPrice, readError } from "../orderTicketHelpers"
import type { TradingOrderSettings } from "../TradingAccountControls"
import { isInPreExpiryCloseOnlyWindow } from "../tradingAvailability"
import { OptionPayoffChart } from "./OptionPayoffChart"
import { OptionTermTip } from "./OptionTermTip"
import {
  computeOptionOrderMetrics,
  formatCountdown,
  isInverseOption,
  strikeFromUnits,
} from "./optionChainModel"

export interface OptionTicketIntent {
  readonly instrumentId: string
  readonly side?: OrderSide
  readonly price?: string
  readonly nonce: number
}

export function OptionOrderDrawer({
  market,
  quote,
  spotPrice,
  book,
  candles,
  period,
  onPeriodChange,
  onLoadMoreCandles,
  assetScales,
  balances,
  positions,
  session,
  accountReady,
  productDisabled,
  orderSettings,
  intent,
  isDrawerMode,
  onCloseDrawer,
  onRefresh,
  onNotice,
  tourHighlighted,
}: {
  readonly market: Market | null
  readonly quote: OptionReference | null
  readonly spotPrice: number | null
  readonly book: ApiOrderBook | null
  readonly candles: readonly Candle[]
  readonly period: string
  readonly onPeriodChange: (p: string) => void
  readonly onLoadMoreCandles: () => void
  readonly assetScales: Readonly<Record<string, string>>
  readonly balances: readonly ApiBalance[]
  readonly positions: readonly Record<string, unknown>[]
  readonly session: AuthSession | null
  readonly accountReady: boolean
  readonly productDisabled: boolean
  readonly orderSettings: TradingOrderSettings
  readonly intent: OptionTicketIntent | null
  readonly isDrawerMode: boolean
  readonly onCloseDrawer?: () => void
  readonly onRefresh: () => void
  readonly onNotice: (message: string, failed?: boolean) => void
  readonly tourHighlighted?: boolean
}) {
  const [paneTab, setPaneTab] = useState<"order" | "book" | "chart">("order")
  const [side, setSide] = useState<OrderSide>("BUY")
  const [price, setPrice] = useState("")
  const [quantity, setQuantity] = useState("1")
  const [sliderPct, setSliderPct] = useState(0)
  const [tif, setTif] = useState<"GTC" | "IOC" | "FOK" | "GTX" | "GTD" | "DAY">("GTC")
  const [gtdExpiry, setGtdExpiry] = useState("")
  const [reduceOnly, setReduceOnly] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [now, setNow] = useState(Date.now)
  const [fatFingerInfo, setFatFingerInfo] = useState<{
    readonly inputPrice: number
    readonly markPrice: number
    readonly deviationPct: number
  } | null>(null)
  const confirmDialogRef = useRef<HTMLDialogElement | null>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  // Sync side/price when user clicks Bid/Ask/Row in T-Chain
  useEffect(() => {
    if (!intent || !market || intent.instrumentId !== market.instrumentId) return
    if (intent.side) setSide(intent.side)
    if (intent.price != null) setPrice(intent.price)
    setPaneTab("order")
  }, [intent, market])

  // Default price to mark price when switching contract without explicit price intent
  useEffect(() => {
    if (!market) return
    if (intent && intent.instrumentId === market.instrumentId && intent.price) return
    if (quote?.premiumPrice) {
      setPrice(quote.premiumPrice.toFixed(market.pricePrecision))
    } else {
      setPrice("")
    }
  }, [market?.instrumentId, quote?.premiumPrice])

  const closeOnlyWindow = market ? isInPreExpiryCloseOnlyWindow(market, now) : false
  useEffect(() => {
    if (closeOnlyWindow) setReduceOnly(true)
  }, [closeOnlyWindow])

  const strike = market
    ? strikeFromUnits(market.strikePriceUnits, assetScales[market.quoteAsset])
    : null
  const expiryMs = market ? Date.parse(market.expiryTime ?? "") : Number.NaN
  const daysRemaining = Number.isFinite(expiryMs) ? Math.max(0, (expiryMs - now) / 86_400_000) : 0
  const firstBid = book?.bids?.[0]
  const firstAsk = book?.asks?.[0]
  const bestBid = firstBid ? levelPrice(firstBid) : null
  const bestAsk = firstAsk ? levelPrice(firstAsk) : null
  const markPrice = quote?.premiumPrice ?? null
  const effectiveSpot = quote?.underlyingIndexPrice ?? spotPrice ?? strike
  const numericPrice = Number(price)
  const validPrice = Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice : markPrice
  const numericQty = Number(quantity)
  const validQty = Number.isFinite(numericQty) && numericQty > 0 ? numericQty : 0

  const inverse = isInverseOption(market)
  const settleAsset = market?.settleAsset ?? market?.quoteAsset ?? "USDT"
  const settleBalance = balances.find((b) => b.asset === settleAsset) ?? null
  const availableText = balanceAmount(settleBalance, assetScales, accountReady)
  const availableUsdt =
    availableText != null && Number.isFinite(Number(availableText)) ? Number(availableText) : null

  const metrics = useMemo(
    () =>
      computeOptionOrderMetrics({
        optionType: market?.optionType,
        side,
        strike,
        spot: effectiveSpot,
        price: validPrice,
        quantity: validQty > 0 ? validQty : 1,
        takerFeeRatePpm: market?.takerFeeRatePpm ?? 300,
        daysRemaining,
        inverse,
      }),
    [
      market?.optionType,
      market?.takerFeeRatePpm,
      side,
      strike,
      effectiveSpot,
      validPrice,
      validQty,
      daysRemaining,
      inverse,
    ],
  )

  const moneyness = useMemo(() => {
    if (!market?.optionType || strike == null || effectiveSpot == null) return null
    const rel = Math.abs(strike - effectiveSpot) / Math.max(1, effectiveSpot)
    if (rel <= 0.01) return "ATM"
    const itm = market.optionType === "CALL" ? strike < effectiveSpot : strike > effectiveSpot
    return itm ? "ITM" : "OTM"
  }, [market?.optionType, strike, effectiveSpot])

  const executeOrder = async () => {
    if (!market || !session) return
    setSubmitting(true)
    try {
      const prepared = prepareOrderSubmission(
        {
          current: market,
          productLine: PRODUCT_LINES.option,
          assetScales,
          referencePrice: validPrice,
        },
        {
          userId: currentAccountUserId(session),
          ready: accountReady,
          balance: settleBalance,
          positions,
          settings: orderSettings,
          leverageReady: true,
        },
        {
          side,
          orderType: "LIMIT",
          ticketAction: closeOnlyWindow || reduceOnly ? "CLOSE" : "OPEN",
          quantity,
          price,
          useBbo: false,
          bboPriceMode: "OPPONENT_1",
          spotTimeInForce: tif,
          ...(tif === "GTD" && gtdExpiry && Number.isFinite(Date.parse(gtdExpiry))
            ? { expireTimeEpochMs: Date.parse(gtdExpiry) }
            : {}),
          triggerPrice: "",
          triggerType: "STOP_LOSS",
          triggerPriceSource: "MARK",
          triggerExecutionType: "MARKET",
          protectionMode: "SINGLE",
          takeProfitTriggerPrice: "",
          takeProfitLimitPrice: "",
          takeProfitExecutionType: "MARKET",
        },
      )
      await submitPreparedOrder(prepared)
      onNotice(t("Option order submitted"))
      onRefresh()
    } catch (err) {
      onNotice(readError(err), true)
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!session) {
      window.location.assign("/login")
      return
    }
    if (!market || submitting || productDisabled) return
    // Fat-Finger Guard: warn if limit price deviates > 30% from Mark Price
    if (markPrice != null && markPrice > 0 && Number.isFinite(numericPrice) && numericPrice > 0) {
      const deviationPct = Math.abs(numericPrice - markPrice) / markPrice
      if (deviationPct > 0.3) {
        setFatFingerInfo({
          inputPrice: numericPrice,
          markPrice,
          deviationPct: deviationPct * 100,
        })
        confirmDialogRef.current?.showModal()
        return
      }
    }
    void executeOrder()
  }

  const applyPct = (pct: number) => {
    setSliderPct(pct)
    if (pct <= 0) return
    if (availableUsdt == null || availableUsdt <= 0 || validPrice == null || validPrice <= 0) return
    const unitCost =
      side === "BUY"
        ? validPrice * 1.125
        : (metrics.sellerMarginEstimate ?? validPrice * 10) / Math.max(1, validQty || 1)
    if (unitCost <= 0) return
    const maxQty = (availableUsdt * (pct / 100)) / unitCost
    const precision = market?.quantityPrecision ?? 2
    const factor = 10 ** precision
    const floored = Math.floor(maxQty * factor) / factor
    if (floored > 0) setQuantity(String(floored))
  }

  if (!market) {
    return (
      <aside className={`option-order-pane ${isDrawerMode ? "drawer" : ""}`}>
        <div className="option-order-empty">
          <strong>{t("Select an option contract")}</strong>
          <p className="muted">
            {t(
              "Click any Call or Put row in the T-Quote chain to inspect payoff and place orders.",
            )}
          </p>
        </div>
      </aside>
    )
  }

  const isCall = market.optionType === "CALL"
  const pricePrec = market.pricePrecision ?? (inverse ? 4 : 2)
  const moneyFmt = (val: number | null | undefined, digits = inverse ? 4 : 2) => {
    if (val == null || !Number.isFinite(val)) return "—"
    const formatted = val.toLocaleString(undefined, { maximumFractionDigits: digits })
    return inverse ? `${formatted} ${settleAsset}` : `$${formatted}`
  }

  return (
    <aside
      data-option-tour-target="ticket"
      className={`option-order-pane ${isDrawerMode ? "drawer" : ""} ${tourHighlighted ? "option-tour-highlight" : ""}`}
      aria-label={t("Option order panel")}
    >
      <header className="option-order-head">
        <div className="option-order-title-row">
          <strong className="mono">{market.symbol}</strong>
          <div className="option-order-badges">
            <span className={`option-badge ${isCall ? "call" : "put"}`}>
              {isCall ? t("Call") : t("Put")}
            </span>
            {moneyness ? (
              <span className={`option-badge moneyness-${moneyness.toLowerCase()}`}>
                {moneyness}
              </span>
            ) : null}
            {isDrawerMode && onCloseDrawer ? (
              <button
                type="button"
                className="option-drawer-close"
                aria-label={t("Close order drawer")}
                onClick={onCloseDrawer}
              >
                <X size={16} />
              </button>
            ) : null}
          </div>
        </div>
        <div className="option-order-meta mono">
          <span>
            {t("Mark")}: {moneyFmt(markPrice, pricePrec)}
          </span>
          <span>
            IV: {quote?.greeks ? `${(quote.greeks.impliedVolatility * 100).toFixed(1)}%` : "—"}
          </span>
          {Number.isFinite(expiryMs) ? <span>{formatCountdown(expiryMs, now)}</span> : null}
        </div>
      </header>

      <div className="option-pane-tabs" role="tablist" aria-label={t("Option ticket views")}>
        <button
          type="button"
          role="tab"
          aria-selected={paneTab === "order"}
          className={paneTab === "order" ? "active" : ""}
          onClick={() => setPaneTab("order")}
        >
          {t("Trade")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={paneTab === "book"}
          className={paneTab === "book" ? "active" : ""}
          onClick={() => setPaneTab("book")}
        >
          <BookOpen size={13} aria-hidden="true" /> {t("Order Book")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={paneTab === "chart"}
          className={paneTab === "chart" ? "active" : ""}
          onClick={() => setPaneTab("chart")}
        >
          <LineChart size={13} aria-hidden="true" /> {t("Chart")}
        </button>
      </div>

      {paneTab === "book" ? (
        <div className="option-mini-subpane">
          <OrderBook
            book={book}
            latestTrade={null}
            depth={10}
            precision={pricePrec}
            priceStep={
              Number(market.priceTickUnits ?? 1) / Number(assetScales[market.quoteAsset] ?? 1)
            }
            pricePrecision={pricePrec}
            quoteAsset={market.quoteAsset}
            baseAsset={market.baseAsset}
            dollar={market.quoteAsset === "USDT" || market.quoteAsset === "USD"}
            onDepthChange={() => {}}
            onPrecisionChange={() => {}}
            onPriceSelect={(p) => {
              setPrice(p)
              setPaneTab("order")
            }}
          />
        </div>
      ) : null}

      {paneTab === "chart" ? (
        <div className="option-mini-subpane">
          <div className="option-mini-chart-periods">
            {["5m", "15m", "1h", "4h", "1d"].map((p) => (
              <button
                key={p}
                type="button"
                className={period === p ? "active" : ""}
                onClick={() => onPeriodChange(p)}
              >
                {p}
              </button>
            ))}
          </div>
          <PriceChart
            key={`OPTION:${market.instrumentId}`}
            candles={candles}
            period={period}
            priceStep={
              Number(market.priceTickUnits ?? 0) / Number(assetScales[market.quoteAsset] ?? 1)
            }
            pricePrecision={pricePrec}
            volumeUnit={market.baseAsset}
            demo={false}
            unavailable={candles.length === 0}
            onLoadMoreHistory={onLoadMoreCandles}
          />
        </div>
      ) : null}

      {paneTab === "order" ? (
        <form className="option-order-form" onSubmit={handleSubmit}>
          <fieldset className="option-side-switch" aria-label={t("Order side")}>
            <button
              type="button"
              className={`option-side-btn buy ${side === "BUY" ? "active" : ""}`}
              onClick={() => setSide("BUY")}
            >
              {t("Buy")}
            </button>
            <button
              type="button"
              className={`option-side-btn sell ${side === "SELL" ? "active" : ""}`}
              onClick={() => setSide("SELL")}
            >
              {t("Sell")}
            </button>
          </fieldset>

          {closeOnlyWindow ? (
            <div className="option-risk-notice danger" role="status">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>
                {t("Pre-expiry close-only window (<10m): only reduce-only orders are accepted.")}
              </span>
            </div>
          ) : side === "BUY" ? (
            <div className="option-risk-notice safe">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>
                {t(
                  "Buyer pays premium only — max loss is capped at premium with zero liquidation.",
                )}
              </span>
            </div>
          ) : (
            <div className="option-risk-notice warn">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>
                {t(
                  "Seller collects premium and posts margin — sharp moves can trigger liquidation.",
                )}
              </span>
            </div>
          )}

          <label className="option-field">
            <span className="option-field-label">
              {t("Limit Price")} ({inverse ? settleAsset : market.quoteAsset})
            </span>
            <input
              type="text"
              inputMode="decimal"
              className="mono"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder={markPrice != null ? markPrice.toFixed(pricePrec) : "0.00"}
            />
            <div className="option-quick-prices">
              <button
                type="button"
                disabled={bestBid == null}
                onClick={() => bestBid != null && setPrice(bestBid.toFixed(pricePrec))}
              >
                {t("Bid 1")} {bestBid != null ? bestBid.toFixed(pricePrec) : "—"}
              </button>
              <button
                type="button"
                disabled={markPrice == null}
                onClick={() => markPrice != null && setPrice(markPrice.toFixed(pricePrec))}
              >
                {t("Mark")} {markPrice != null ? markPrice.toFixed(pricePrec) : "—"}
              </button>
              <button
                type="button"
                disabled={bestAsk == null}
                onClick={() => bestAsk != null && setPrice(bestAsk.toFixed(pricePrec))}
              >
                {t("Ask 1")} {bestAsk != null ? bestAsk.toFixed(pricePrec) : "—"}
              </button>
            </div>
          </label>

          <label className="option-field">
            <span className="option-field-label">
              {t("Quantity")} ({market.baseAsset})
            </span>
            <input
              type="text"
              inputMode="decimal"
              className="mono"
              value={quantity}
              onChange={(e) => {
                setQuantity(e.target.value)
                setSliderPct(0)
              }}
              placeholder="1"
            />
            <div className="option-slider-wrap">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={sliderPct}
                aria-label={t("Order size percentage")}
                className="option-qty-slider"
                style={{ "--slider-pct": `${sliderPct}%` } as CSSProperties}
                onChange={(e) => applyPct(Number(e.target.value))}
              />
              <div className="option-pct-bar">
                {[0, 25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className={sliderPct === pct && pct > 0 ? "active" : ""}
                    onClick={() => applyPct(pct)}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </label>

          <div className="option-advanced-row">
            <div className="option-tif-select">
              <span>TIF</span>
              <DropdownSelect
                value={tif}
                aria-label={t("Time in force")}
                minMenuWidth={140}
                onChange={(e) =>
                  setTif(e.target.value as "GTC" | "IOC" | "FOK" | "GTX" | "GTD" | "DAY")
                }
              >
                <option value="GTC">GTC</option>
                <option value="GTX">GTX (Post-Only)</option>
                <option value="IOC">IOC</option>
                <option value="FOK">FOK</option>
                <option value="GTD">GTD</option>
                <option value="DAY">DAY</option>
              </DropdownSelect>
            </div>
            <label className="option-checkbox">
              <input
                type="checkbox"
                checked={closeOnlyWindow || reduceOnly}
                disabled={closeOnlyWindow}
                onChange={(e) => setReduceOnly(e.target.checked)}
              />
              <span>{t("Reduce-Only")}</span>
            </label>
          </div>
          {tif === "GTD" ? (
            <label className="option-field">
              <span className="option-field-label">{t("Good Till Date (UTC)")}</span>
              <input
                type="datetime-local"
                className="mono"
                value={gtdExpiry}
                onChange={(e) => setGtdExpiry(e.target.value)}
              />
            </label>
          ) : null}

          <div className="option-cost-summary">
            <div>
              <span className="muted">{t("Available")}</span>
              <strong className="mono">
                {availableUsdt != null
                  ? `${availableUsdt.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${settleAsset}`
                  : "—"}
              </strong>
            </div>
            <div>
              <span className="muted">
                {side === "BUY" ? t("Est. Premium") : t("Est. Premium Credit")}
              </span>
              <strong className="mono">
                {metrics.premiumTotal != null
                  ? `${metrics.premiumTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${settleAsset}`
                  : "—"}
              </strong>
            </div>
            {side === "SELL" ? (
              <div>
                <span className="muted">
                  {t("Est. Seller Margin")}
                  <OptionTermTip
                    label={t("Seller Margin & Portfolio Margin")}
                    content={t(
                      "Short options require initial margin based on spot & OTM distance (short Put capped at strike). Hedged positions automatically benefit from Portfolio Margin.",
                    )}
                  />
                </span>
                <strong className="mono">
                  {metrics.sellerMarginEstimate != null
                    ? `${metrics.sellerMarginEstimate.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${settleAsset}`
                    : "—"}
                </strong>
              </div>
            ) : null}
            <div>
              <span className="muted">
                {t("Est. Fee")}
                <OptionTermTip
                  label={t("12.5% Option Fee Cap")}
                  content={t(
                    "Option trading and exercise fees never exceed 12.5% of the option premium or intrinsic value.",
                  )}
                />
              </span>
              <strong className="mono">
                {metrics.estimatedFee != null
                  ? `${metrics.estimatedFee.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${settleAsset}`
                  : "—"}
                {metrics.feeCapped125 ? (
                  <span className="option-cap-pill">{t("12.5% Cap")}</span>
                ) : null}
              </strong>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || productDisabled}
            className={`option-submit-btn ${side === "BUY" ? "buy" : "sell"}`}
          >
            {!session
              ? t("Log In / Sign Up")
              : submitting
                ? t("Submitting...")
                : `${side === "BUY" ? t("Buy") : t("Sell")} ${isCall ? t("Call") : t("Put")}`}
          </button>

          <section className="option-payoff-section" aria-label={t("Payoff Analysis")}>
            <div className="option-kpi-grid">
              <div>
                <small>{t("Max Profit")}</small>
                <strong className="mono positive">
                  {metrics.maxProfit === "UNLIMITED" ? t("Unlimited") : moneyFmt(metrics.maxProfit)}
                </strong>
              </div>
              <div>
                <small>{t("Max Loss")}</small>
                <strong className="mono negative">
                  {metrics.maxLoss === "UNLIMITED" ? t("Unlimited") : moneyFmt(metrics.maxLoss)}
                </strong>
              </div>
              <div>
                <small>{t("Breakeven")}</small>
                <strong className="mono">
                  {metrics.breakeven != null
                    ? `$${metrics.breakeven.toLocaleString(undefined, { maximumFractionDigits: pricePrec })}`
                    : "—"}
                </strong>
              </div>
              <div>
                <small>Delta / Theta</small>
                <strong className="mono">
                  {quote?.greeks
                    ? `${quote.greeks.forwardDelta.toFixed(3)} / ${quote.greeks.thetaPerDay.toFixed(2)}`
                    : "—"}
                </strong>
              </div>
            </div>

            {(market.optionType === "CALL" || market.optionType === "PUT") &&
            strike != null &&
            effectiveSpot != null &&
            validPrice != null &&
            validPrice > 0 ? (
              <OptionPayoffChart
                optionType={market.optionType}
                side={side}
                strike={strike}
                spot={effectiveSpot}
                price={validPrice}
                quantity={validQty > 0 ? validQty : 1}
                breakeven={metrics.breakeven}
                quoteAsset={inverse ? settleAsset : market.quoteAsset}
                pricePrecision={pricePrec}
                inverse={inverse}
              />
            ) : null}
          </section>
        </form>
      ) : null}

      {/* Native <dialog> Fat-Finger Protection Modal */}
      <dialog
        ref={confirmDialogRef}
        className="option-fat-finger-dialog"
        aria-labelledby="option-fat-finger-title"
        onClose={(e) => {
          const dialog = e.currentTarget
          const confirmed = dialog.returnValue === "confirm"
          dialog.returnValue = ""
          setFatFingerInfo(null)
          if (confirmed) void executeOrder()
        }}
      >
        <h1 id="option-fat-finger-title">{t("Confirm Unusual Option Price")}</h1>
        {fatFingerInfo ? (
          <p>
            {t("Your limit price")}{" "}
            <strong className="mono">{moneyFmt(fatFingerInfo.inputPrice, pricePrec)}</strong>{" "}
            {t("deviates by")}{" "}
            <strong className="mono negative">{fatFingerInfo.deviationPct.toFixed(1)}%</strong>{" "}
            {t("from the current Mark Price")}{" "}
            <strong className="mono">{moneyFmt(fatFingerInfo.markPrice, pricePrec)}</strong>.
          </p>
        ) : null}
        <form method="dialog" className="option-dialog-actions">
          <button type="submit" value="cancel" className="option-dialog-cancel">
            {t("Cancel")}
          </button>
          <button type="submit" value="confirm" className="option-dialog-confirm">
            {t("Submit Anyway")}
          </button>
        </form>
      </dialog>
    </aside>
  )
}
