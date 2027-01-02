import { ArrowRight, Globe2, QrCode, ShieldCheck, Sparkles, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { loadMarkets } from "../../api/endpoints"
import { mapMarket } from "../../api/mappers"
import { AeternMark } from "../../components/layout/AeternMark"
import { MarketSkeleton } from "../../components/market/MarketSkeleton"
import { AssetIcon, Panel, Price, Sparkline, StateView } from "../../components/ui/Primitives"
import { navigateInApplication } from "../../hooks/useBrowserNavigation"
import { useMarketQuotes } from "../../hooks/useRealtimeAssets"
import { t } from "../../i18n"
import { config } from "../../lib/config"
import { demoMarkets, demoTrend } from "../../lib/demo"
import { formatPercent } from "../../lib/format"
import { type Market, PRODUCT_LINES } from "../../types/domain"
import "./HomePage.css"

const PHONE_SKELETON_SLOTS = [0, 1, 2] as const

export function HomePage() {
  const [loaded, setLoaded] = useState(false)
  const [markets, setMarkets] = useState<readonly Market[]>([])
  const [emailInput, setEmailInput] = useState("")
  const [showQrModal, setShowQrModal] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    let pending = false
    const refresh = async () => {
      if (pending) return
      pending = true
      try {
        const rows = await loadMarkets(PRODUCT_LINES.usdMPerpetual, controller.signal, true, true)
        if (controller.signal.aborted) return
        const mapped = rows
          .map(mapMarket)
          .filter((market) => market.productLine === PRODUCT_LINES.usdMPerpetual)
        if (controller.signal.aborted) return
        setMarkets(mapped)
        setError(null)
      } catch (reason: unknown) {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : t("Market data unavailable"))
      } finally {
        if (!controller.signal.aborted) setLoaded(true)
        pending = false
      }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 60_000)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (!showQrModal) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowQrModal(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [showQrModal])

  const source =
    markets.length > 0
      ? markets
      : config.demoDataEnabled
        ? demoMarkets.map((market) => ({
            ...market,
            productLine: PRODUCT_LINES.usdMPerpetual,
            settleAsset: market.quoteAsset,
            maxLeverage: 125,
          }))
        : []

  const featured = source
    .slice()
    .sort((left, right) => (right.quoteVolume24h ?? 0) - (left.quoteVolume24h ?? 0))
    .slice(0, 3)

  const displayed = useMarketQuotes(featured)

  // Live animated portfolio valuation inside the iPhone showcase
  const baseEquity = 86220.7
  const [targetEquity, setTargetEquity] = useState(89642.5)
  const [shownEquity, setShownEquity] = useState(89642.5)
  const [tickTone, setTickTone] = useState<"up" | "down" | "idle">("idle")
  const shownEquityRef = useRef(89642.5)

  useEffect(() => {
    const step = () => {
      setTargetEquity((prev) => {
        const wave = (Math.random() - 0.46) * 145
        const next = Math.max(87800, Math.min(92800, Number((prev + wave).toFixed(2))))
        setTickTone(next >= prev ? "up" : "down")
        return next
      })
    }
    const timer = window.setInterval(step, 2400)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const from = shownEquityRef.current
    const to = targetEquity
    if (Math.abs(to - from) < 0.01) return
    const duration = 620
    const started = performance.now()
    let raf = 0
    const frame = (now: number) => {
      const progress = Math.min(1, (now - started) / duration)
      const eased = 1 - (1 - progress) ** 3
      const current = from + (to - from) * eased
      shownEquityRef.current = current
      setShownEquity(current)
      if (progress < 1) {
        raf = requestAnimationFrame(frame)
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [targetEquity])

  useEffect(() => {
    if (tickTone === "idle") return
    const clear = window.setTimeout(() => setTickTone("idle"), 700)
    return () => window.clearTimeout(clear)
  }, [tickTone])

  const equityDelta = shownEquity - baseEquity
  const equityPct = (equityDelta / baseEquity) * 100
  const formattedEquity = shownEquity.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  const formattedDelta = `${equityDelta >= 0 ? "+" : "-"}$${Math.abs(equityDelta).toLocaleString(
    "en-US",
    { minimumFractionDigits: 2, maximumFractionDigits: 2 },
  )}`
  const formattedPct = `${equityPct >= 0 ? "+" : ""}${equityPct.toFixed(2)}%`

  const handleRegisterWithEmail = () => {
    const email = emailInput.trim()
    navigateInApplication("/auth/register", false, email ? { registrationEmail: email } : null)
  }

  return (
    <div className="home-page">
      {/* Institutional Hero Section with Apple-Style iPhone Showcase */}
      <section className="okx-hero container">
        <div className="okx-hero-content">
          {/* Left Column: Headlines, Email Input, Action Buttons, Product Shortcuts, Trust Badges */}
          <div className="okx-hero-left">
            <div className="okx-badge-pill">
              <span className="okx-badge-dot" aria-hidden="true" />
              <span>{t("Open Financial Network")}</span>
            </div>

            <h1 className="okx-hero-title">{t("Build the future of global finance")}</h1>

            <p className="okx-hero-subtitle">
              {t(
                "A borderless financial ecosystem built on trust, clarity, and enduring liquidity — empowering every investor to participate in the digital economy.",
              )}
            </p>

            <div className="okx-hero-cta-box">
              <div className="okx-input-group">
                <input
                  type="email"
                  placeholder={t("Enter email address")}
                  value={emailInput}
                  onChange={(event) => setEmailInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.nativeEvent.isComposing &&
                      event.keyCode !== 229
                    )
                      handleRegisterWithEmail()
                  }}
                  aria-label={t("Enter email address")}
                />
                <button type="button" className="okx-btn-primary" onClick={handleRegisterWithEmail}>
                  {t("Sign up")}
                </button>
              </div>

              <div className="okx-cta-secondary">
                <button
                  type="button"
                  className="okx-btn-trade"
                  onClick={() => {
                    navigateInApplication("/trade/usd-perpetual")
                  }}
                >
                  <span>{t("Start Trading")}</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="okx-btn-download"
                  onClick={() => setShowQrModal(true)}
                >
                  <QrCode size={16} aria-hidden="true" />
                  <span>{t("Download app")}</span>
                </button>
              </div>
            </div>

            {/* Product Line Quick Entry */}
            <nav className="okx-product-strip" aria-label={t("Markets")}>
              <button
                type="button"
                className="okx-product-chip"
                onClick={() => navigateInApplication("/trade/spot")}
              >
                {t("Spot")}
              </button>
              <button
                type="button"
                className="okx-product-chip"
                onClick={() => navigateInApplication("/trade/usd-perpetual")}
              >
                {t("Perpetual")}
              </button>
              <button
                type="button"
                className="okx-product-chip"
                onClick={() => navigateInApplication("/trade/option")}
              >
                {t("Options")}
              </button>
            </nav>

            {/* Vision Pillars Row */}
            <div className="okx-trust-row">
              <div className="okx-trust-item">
                <div>
                  <strong className="mono">100%</strong>
                  <span>{t("Transparent Reserves")}</span>
                </div>
              </div>
              <div className="okx-trust-item">
                <div>
                  <strong className="mono">24/7</strong>
                  <span>{t("Global Liquidity")}</span>
                </div>
              </div>
              <div className="okx-trust-item">
                <div>
                  <strong className="mono">120+</strong>
                  <span>{t("Countries & Regions")}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Minimalist Apple iPhone Pro Device Showcase (Zero CLS) */}
          <div className="okx-hero-right">
            <div className="iphone-stage">
              <div className="iphone-chassis">
                {/* Titanium Side Hardware Keys */}
                <span className="iphone-key-action" aria-hidden="true" />
                <span className="iphone-key-vol-up" aria-hidden="true" />
                <span className="iphone-key-vol-down" aria-hidden="true" />
                <span className="iphone-key-power" aria-hidden="true" />

                {/* Inner Glass Bezel */}
                <div className="iphone-bezel">
                  {/* Dynamic Island */}
                  <div className="iphone-island" aria-hidden="true">
                    <span className="iphone-lens" />
                  </div>

                  {/* Clean Apple-Style OLED Screen */}
                  <div className="iphone-screen">
                    {/* Authentic iOS Status Bar */}
                    <div className="ios-status-bar">
                      <span className="ios-time mono">9:41</span>
                      <div className="ios-indicators" aria-hidden="true">
                        <svg
                          width="16"
                          height="10"
                          viewBox="0 0 16 10"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <rect x="0" y="6" width="2.5" height="4" rx="0.8" />
                          <rect x="4" y="4" width="2.5" height="6" rx="0.8" />
                          <rect x="8" y="2" width="2.5" height="8" rx="0.8" />
                          <rect x="12" y="0" width="2.5" height="10" rx="0.8" />
                        </svg>
                        <svg
                          width="22"
                          height="11"
                          viewBox="0 0 22 11"
                          fill="none"
                          aria-hidden="true"
                        >
                          <rect
                            x="0.75"
                            y="0.75"
                            width="18"
                            height="9.5"
                            rx="2.6"
                            stroke="currentColor"
                            strokeOpacity="0.45"
                            strokeWidth="1.2"
                          />
                          <rect
                            x="2.5"
                            y="2.5"
                            width="14.5"
                            height="6"
                            rx="1.2"
                            fill="currentColor"
                          />
                          <path
                            d="M20.2 3.8v3.4c.7-.3 1.1-.9 1.1-1.7s-.4-1.4-1.1-1.7z"
                            fill="currentColor"
                            fillOpacity="0.45"
                          />
                        </svg>
                      </div>
                    </div>

                    {/* Minimal Brand Top Row */}
                    <div className="ios-brand-bar">
                      <div className="ios-brand-left">
                        <AeternMark size={18} />
                        <span>AETERN</span>
                      </div>
                    </div>

                    {/* Hero Portfolio Balance (Live Dynamic Valuation) */}
                    <div className="ios-balance-hero">
                      <span className="ios-balance-label">{t("Est total value")}</span>
                      <strong
                        className={`ios-balance-amount mono${tickTone !== "idle" ? ` is-${tickTone}` : ""}`}
                      >
                        ${formattedEquity}
                      </strong>
                      <div className={`ios-balance-delta mono${equityDelta < 0 ? " is-neg" : ""}`}>
                        <span>{formattedDelta}</span>
                        <span className="ios-delta-chip">{formattedPct}</span>
                      </div>
                    </div>

                    {/* Clean Apple-Stocks Style Area Curve */}
                    <div className="ios-curve-wrap" aria-hidden="true">
                      <svg viewBox="0 0 240 68" preserveAspectRatio="none" aria-hidden="true">
                        <defs>
                          <linearGradient id="iosCurveFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--up-base)" stopOpacity="0.24" />
                            <stop offset="100%" stopColor="var(--up-base)" stopOpacity="0" />
                          </linearGradient>
                        </defs>
                        <path
                          d="M0,56 C24,52 38,44 64,46 C92,48 112,26 142,28 C168,30 192,16 240,8 L240,68 L0,68 Z"
                          fill="url(#iosCurveFill)"
                        />
                        <path
                          d="M0,56 C24,52 38,44 64,46 C92,48 112,26 142,28 C168,30 192,16 240,8"
                          fill="none"
                          stroke="var(--up-base)"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </div>

                    {/* Two Minimal Apple Capsule Actions */}
                    <div className="ios-actions">
                      <button
                        type="button"
                        className="ios-action-primary"
                        onClick={() => navigateInApplication("/assets")}
                      >
                        {t("Deposit")}
                      </button>
                      <button
                        type="button"
                        className="ios-action-secondary"
                        onClick={() => navigateInApplication("/trade/usd-perpetual")}
                      >
                        {t("Trade")}
                      </button>
                    </div>

                    {/* Clean 3-Row Fixed-Height Watchlist */}
                    <div className="ios-watchlist">
                      <div className="ios-watchlist-head">
                        <span>{t("Hot Markets")}</span>
                        <span>{t("24h Change")}</span>
                      </div>
                      <div className="ios-watchlist-rows">
                        {displayed.length > 0
                          ? displayed.map((item) => (
                              <div key={item.symbol} className="ios-market-row">
                                <div className="ios-m-asset">
                                  <AssetIcon asset={item.baseAsset} />
                                  <div>
                                    <strong>{item.baseAsset}</strong>
                                    <small>{item.quoteAsset}</small>
                                  </div>
                                </div>
                                <div className="ios-m-quote">
                                  <span className="ios-m-price mono">
                                    <Price
                                      value={item.price}
                                      prefix="$"
                                      pricePrecision={item.pricePrecision}
                                    />
                                  </span>
                                  <span
                                    className={`ios-m-change mono ${
                                      (item.change24h ?? 0) >= 0 ? "positive" : "negative"
                                    }`}
                                  >
                                    {formatPercent(item.change24h)}
                                  </span>
                                </div>
                              </div>
                            ))
                          : PHONE_SKELETON_SLOTS.map((slot) => (
                              <div key={slot} className="ios-market-row" aria-hidden="true">
                                <span className="ios-skel w-left" />
                                <span className="ios-skel w-right" />
                              </div>
                            ))}
                      </div>
                    </div>

                    {/* Minimal iOS Home Indicator */}
                    <div className="ios-home-indicator" aria-hidden="true" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Solid Opaque QR Code Download App Modal */}
      {showQrModal ? (
        <div className="okx-qr-modal-backdrop">
          <button
            type="button"
            className="okx-qr-backdrop-close"
            onClick={() => setShowQrModal(false)}
            aria-label={t("Close modal")}
          />
          <div
            className="okx-qr-modal"
            role="dialog"
            aria-modal="true"
            aria-label={t("Download app")}
          >
            <button
              type="button"
              className="okx-qr-close"
              onClick={() => setShowQrModal(false)}
              aria-label={t("Close")}
            >
              <X size={18} aria-hidden="true" />
            </button>
            <h3>{t("Download AETERN App")}</h3>
            <p>{t("Scan the QR code to carry global markets with you, wherever you are.")}</p>
            <div className="okx-qr-code-box">
              <svg
                width="160"
                height="160"
                viewBox="0 0 100 100"
                fill="#000000"
                aria-label="QR Code"
              >
                <path d="M0,0 h30 v30 h-30 z M6,6 h18 v18 h-18 z M10,10 h10 v10 h-10 z" />
                <path d="M70,0 h30 v30 h-30 z M76,6 h18 v18 h-18 z M80,10 h10 v10 h-10 z" />
                <path d="M0,70 h30 v30 h-30 z M6,76 h18 v18 h-18 z M10,80 h10 v10 h-10 z" />
                <rect x="38" y="6" width="6" height="6" />
                <rect x="52" y="6" width="8" height="6" />
                <rect x="42" y="16" width="16" height="6" />
                <rect x="36" y="26" width="8" height="6" />
                <rect x="48" y="26" width="14" height="6" />
                <rect x="6" y="38" width="8" height="6" />
                <rect x="18" y="38" width="10" height="6" />
                <rect x="34" y="38" width="6" height="6" />
                <rect x="44" y="36" width="12" height="12" />
                <rect x="60" y="38" width="10" height="6" />
                <rect x="74" y="38" width="8" height="6" />
                <rect x="88" y="38" width="6" height="6" />
                <rect x="10" y="48" width="16" height="6" />
                <rect x="30" y="48" width="8" height="6" />
                <rect x="64" y="48" width="12" height="6" />
                <rect x="80" y="48" width="14" height="6" />
                <rect x="6" y="58" width="12" height="6" />
                <rect x="22" y="58" width="8" height="6" />
                <rect x="34" y="54" width="8" height="12" />
                <rect x="48" y="54" width="14" height="6" />
                <rect x="68" y="58" width="6" height="6" />
                <rect x="78" y="58" width="16" height="6" />
                <rect x="38" y="70" width="8" height="6" />
                <rect x="50" y="70" width="12" height="6" />
                <rect x="66" y="70" width="10" height="6" />
                <rect x="80" y="70" width="8" height="6" />
                <rect x="36" y="80" width="14" height="6" />
                <rect x="54" y="80" width="8" height="6" />
                <rect x="66" y="80" width="14" height="6" />
                <rect x="84" y="80" width="10" height="6" />
                <rect x="40" y="90" width="10" height="6" />
                <rect x="54" y="90" width="12" height="6" />
                <rect x="70" y="90" width="8" height="6" />
                <rect x="82" y="90" width="12" height="6" />
              </svg>
            </div>
            <div className="okx-qr-platforms">
              <span className="okx-platform-tag">iOS TestFlight</span>
              <span className="okx-platform-tag">Android APK</span>
              <span className="okx-platform-tag">macOS / Windows</span>
            </div>
          </div>
        </div>
      ) : null}

      {config.demoDataEnabled && markets.length === 0 ? (
        <div className="container demo-banner">
          {t("Demo data: market data is disconnected; local visual checks only.")}
        </div>
      ) : null}

      {/* Second Section: Top Assets */}
      <section className="section container">
        <div className="section-title">
          <h2>{t("Top Assets")}</h2>
          <a className="route-link" href="/markets">
            {t("View all")}
          </a>
        </div>
        {error && !config.demoDataEnabled ? (
          <StateView kind="error" message={error} />
        ) : !loaded && displayed.length === 0 ? (
          <MarketSkeleton cards />
        ) : (
          <div className="grid-3">
            {displayed.map((market) => (
              <a
                className="panel asset-card home-asset-link"
                key={market.symbol}
                href="/trade/usd-perpetual"
              >
                <div className="asset-card-head">
                  <div className="market-name">
                    <AssetIcon asset={market.baseAsset} />
                    <div>
                      <strong>{market.baseAsset}</strong>
                      <span>{market.quoteAsset}</span>
                    </div>
                  </div>
                  <span
                    className={
                      market.change24h !== null && market.change24h >= 0
                        ? "positive mono"
                        : "negative mono"
                    }
                  >
                    {formatPercent(market.change24h)}
                  </span>
                </div>
                <Price value={market.price} prefix="$" pricePrecision={market.pricePrecision} />
                {market.priceSource === "mark" ? (
                  <small className="muted">{t("Mark price")}</small>
                ) : null}
                {market.trend && market.trend.length > 1 ? (
                  <Sparkline values={market.trend} positive={(market.change24h ?? 0) >= 0} />
                ) : markets.length === 0 && config.demoDataEnabled ? (
                  <Sparkline values={demoTrend} positive={(market.change24h ?? 0) >= 0} />
                ) : null}
              </a>
            ))}
          </div>
        )}
      </section>

      {/* Third Section: Platform Vision */}
      <section className="section container">
        <div className="section-title">
          <h2>{t("Our Vision")}</h2>
        </div>
        <div className="vision-grid">
          <Panel className="vision-card">
            <div className="vision-card-head">
              <span className="vision-index mono">01</span>
              <ShieldCheck size={20} className="vision-icon" aria-hidden="true" />
            </div>
            <h3>{t("Built on Trust")}</h3>
            <p>
              {t(
                "Financial freedom begins with certainty. Every asset is safeguarded with verifiable transparency so you can focus on long-term conviction.",
              )}
            </p>
          </Panel>
          <Panel className="vision-card">
            <div className="vision-card-head">
              <span className="vision-index mono">02</span>
              <Sparkles size={20} className="vision-icon" aria-hidden="true" />
            </div>
            <h3>{t("Designed for Clarity")}</h3>
            <p>
              {t(
                "Markets move fast, yet decisions should feel calm. We distill complex global markets into an intuitive experience built for every generation of investors.",
              )}
            </p>
          </Panel>
          <Panel className="vision-card">
            <div className="vision-card-head">
              <span className="vision-index mono">03</span>
              <Globe2 size={20} className="vision-icon" aria-hidden="true" />
            </div>
            <h3>{t("A Borderless Tomorrow")}</h3>
            <p>
              {t(
                "Capital and opportunity should know no boundaries. We are building an open financial network that connects global markets seamlessly, around the clock.",
              )}
            </p>
          </Panel>
        </div>
      </section>
    </div>
  )
}
