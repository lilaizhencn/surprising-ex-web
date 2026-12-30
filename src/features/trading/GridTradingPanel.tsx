import { useEffect, useId, useMemo, useRef, useState } from "react"
import "./GridTradingPanel.css"
import {
  createGridStrategy,
  type GridStrategyRecord,
  loadGridStrategies,
  stopGridStrategy,
} from "../../api/endpoints"
import type { AuthSession } from "../../api/types"
import { Button } from "../../components/ui/Primitives"
import { t, tf, useLocale } from "../../i18n"
import { decimalToStepUnits, stepUnitsToDecimal } from "../../lib/units"
import type { Market, ProductLine } from "../../types/domain"

export function GridTradingPanel({
  current,
  productLine: _productLine,
  session,
  assetScales,
  marketQuote,
  onNotice,
}: {
  readonly current: Market | null
  readonly productLine: ProductLine
  readonly session: AuthSession | null
  readonly assetScales: Readonly<Record<string, string>>
  readonly marketQuote: number | null
  readonly onNotice: (message: string, failed?: boolean) => void
}) {
  const locale = useLocale()
  const uid = useId()
  const headingId = `${uid}-heading`
  const lowerId = `${uid}-lower`
  const upperId = `${uid}-upper`
  const countId = `${uid}-count`
  const investId = `${uid}-invest`

  const lowerRef = useRef<HTMLInputElement>(null)
  const upperRef = useRef<HTMLInputElement>(null)
  const countRef = useRef<HTMLInputElement>(null)
  const investRef = useRef<HTMLInputElement>(null)

  const [lowerPrice, setLowerPrice] = useState("")
  const [upperPrice, setUpperPrice] = useState("")
  const [gridCount, setGridCount] = useState("10")
  const [isArithmetic, setIsArithmetic] = useState(true)
  const [totalInvestment, setTotalInvestment] = useState("")
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [submittedOnce, setSubmittedOnce] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [strategies, setStrategies] = useState<readonly GridStrategyRecord[]>([])
  const [loadingList, setLoadingList] = useState(false)
  const [stoppingId, setStoppingId] = useState<number | null>(null)

  const quoteAsset = current?.quoteAsset ?? "USDT"
  const priceTickUnits = current?.priceTickUnits ?? "100"
  const quoteScale = current ? (assetScales[current.quoteAsset] ?? "2") : "2"

  const reloadStrategies = async () => {
    if (!session) return
    setLoadingList(true)
    try {
      const list = await loadGridStrategies()
      setStrategies(list)
    } catch (reason: unknown) {
      onNotice(
        tf("{p0}: {p1}", {
          p0: t("Grid trading bot"),
          p1:
            reason instanceof Error
              ? reason.message
              : t("The service is temporarily unavailable. Please try again shortly."),
        }),
        true,
      )
    } finally {
      setLoadingList(false)
    }
  }

  useEffect(() => {
    if (session) {
      void reloadStrategies()
    } else {
      setStrategies([])
    }
  }, [session?.user.userId])

  const validation = useMemo(() => {
    const low = Number(lowerPrice)
    const high = Number(upperPrice)
    const count = Number(gridCount)
    const invest = Number(totalInvestment)

    const lowerErr =
      lowerPrice.trim() === "" || !Number.isFinite(low) || low <= 0
        ? t("Enter a lower price greater than 0")
        : ""
    const upperErr =
      upperPrice.trim() === "" || !Number.isFinite(high) || high <= 0
        ? t("Enter an upper price greater than 0")
        : Number.isFinite(low) && low > 0 && high <= low
          ? t("The upper price must be greater than the lower price")
          : ""
    const countErr =
      !Number.isInteger(count) || count < 2 || count > 150
        ? t("Grid count must be an integer from 2 to 150")
        : ""
    const investErr =
      totalInvestment.trim() === "" || !Number.isFinite(invest) || invest <= 0
        ? t("Enter an investment greater than 0")
        : ""

    return { low, high, count, invest, lowerErr, upperErr, countErr, investErr }
  }, [lowerPrice, upperPrice, gridCount, totalInvestment, locale])

  const preview = useMemo(() => {
    const { low, high, count, invest, lowerErr, upperErr, countErr } = validation
    if (lowerErr || upperErr || countErr) return null
    const stepText = isArithmetic
      ? tf("{p0} {p1} per grid", { p0: ((high - low) / count).toFixed(2), p1: quoteAsset })
      : tf("{p0}% per grid", {
          p0: (((high / low) ** (1 / count) - 1) * 100).toFixed(2),
        })
    const perGridText =
      Number.isFinite(invest) && invest > 0
        ? tf("{p0} {p1} per grid", { p0: (invest / count).toFixed(2), p1: quoteAsset })
        : "—"
    return { stepText, perGridText }
  }, [validation, isArithmetic, quoteAsset, locale])

  const showError = (field: string, msg: string) => (submittedOnce || touched[field]) && msg !== ""

  const handleCreate = async () => {
    setSubmittedOnce(true)
    if (!session) {
      onNotice(t("Login required to create grid strategy"), true)
      return
    }
    if (!current) {
      onNotice(t("Select a market first"), true)
      return
    }
    if (validation.lowerErr) {
      onNotice(validation.lowerErr, true)
      lowerRef.current?.focus()
      return
    }
    if (validation.upperErr) {
      onNotice(validation.upperErr, true)
      upperRef.current?.focus()
      return
    }
    if (validation.countErr) {
      onNotice(validation.countErr, true)
      countRef.current?.focus()
      return
    }
    if (validation.investErr) {
      onNotice(validation.investErr, true)
      investRef.current?.focus()
      return
    }

    setSubmitting(true)
    try {
      const lowerPriceTicks = decimalToStepUnits(lowerPrice, priceTickUnits, quoteScale)
      const upperPriceTicks = decimalToStepUnits(upperPrice, priceTickUnits, quoteScale)
      const totalInvestmentUnits = decimalToStepUnits(totalInvestment, "1", quoteScale)
      const currentTicks = marketQuote
        ? Number(decimalToStepUnits(String(marketQuote), priceTickUnits, quoteScale))
        : 0

      await createGridStrategy(
        {
          instrumentId: current.instrumentId,
          productLine: current.productLine,
          lowerPriceTicks,
          upperPriceTicks,
          gridCount: validation.count,
          totalInvestmentUnits,
          isArithmetic,
        },
        currentTicks,
      )

      onNotice(t("Grid strategy created and started"))
      setLowerPrice("")
      setUpperPrice("")
      setTotalInvestment("")
      setTouched({})
      setSubmittedOnce(false)
      await reloadStrategies()
    } catch (err: unknown) {
      onNotice(err instanceof Error ? err.message : t("Failed to create grid strategy"), true)
    } finally {
      setSubmitting(false)
    }
  }

  const handleStop = async (strategyId: number) => {
    setStoppingId(strategyId)
    try {
      await stopGridStrategy(strategyId)
      onNotice(t("Grid strategy stopped and open orders canceled"))
      await reloadStrategies()
    } catch (err: unknown) {
      onNotice(err instanceof Error ? err.message : t("Failed to stop grid strategy"), true)
    } finally {
      setStoppingId(null)
    }
  }

  return (
    <div className="grid-bot-panel">
      <form
        className="grid-form-card"
        aria-labelledby={headingId}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void handleCreate()
        }}
      >
        <div className="grid-form-header">
          <h3 id={headingId}>{t("Grid trading bot")}</h3>
          <span className="badge-tech">{current?.symbol ?? "BTC-USDT"}</span>
        </div>

        <fieldset className="grid-mode-selector" aria-label={t("Grid price mode")}>
          <button
            type="button"
            className={isArithmetic ? "active" : ""}
            aria-pressed={isArithmetic}
            title={t("Arithmetic grid (fixed price gap)")}
            onClick={() => setIsArithmetic(true)}
          >
            {t("Arithmetic grid")}
          </button>
          <button
            type="button"
            className={!isArithmetic ? "active" : ""}
            aria-pressed={!isArithmetic}
            title={t("Geometric grid (fixed percentage)")}
            onClick={() => setIsArithmetic(false)}
          >
            {t("Geometric grid")}
          </button>
        </fieldset>

        <div className="grid-inputs-row">
          <div className="grid-field">
            <label htmlFor={lowerId}>{t("Lower range price")}</label>
            <div
              className={`number-input ${showError("lower", validation.lowerErr) ? "has-error" : ""}`}
            >
              <input
                ref={lowerRef}
                id={lowerId}
                name="lowerPrice"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={lowerPrice}
                onChange={(e) => setLowerPrice(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, lower: true }))}
                placeholder={marketQuote ? (marketQuote * 0.9).toFixed(2) : "55000"}
                aria-invalid={showError("lower", validation.lowerErr) || undefined}
                aria-describedby={
                  showError("lower", validation.lowerErr) ? `${lowerId}-err` : undefined
                }
              />
              <span className="unit">{quoteAsset}</span>
            </div>
            <span
              id={`${lowerId}-err`}
              className="grid-field-error"
              role="status"
              title={showError("lower", validation.lowerErr) ? validation.lowerErr : undefined}
            >
              {showError("lower", validation.lowerErr) ? validation.lowerErr : "\u00A0"}
            </span>
          </div>

          <div className="grid-field">
            <label htmlFor={upperId}>{t("Upper range price")}</label>
            <div
              className={`number-input ${showError("upper", validation.upperErr) ? "has-error" : ""}`}
            >
              <input
                ref={upperRef}
                id={upperId}
                name="upperPrice"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={upperPrice}
                onChange={(e) => setUpperPrice(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, upper: true }))}
                placeholder={marketQuote ? (marketQuote * 1.1).toFixed(2) : "68000"}
                aria-invalid={showError("upper", validation.upperErr) || undefined}
                aria-describedby={
                  showError("upper", validation.upperErr) ? `${upperId}-err` : undefined
                }
              />
              <span className="unit">{quoteAsset}</span>
            </div>
            <span
              id={`${upperId}-err`}
              className="grid-field-error"
              role="status"
              title={showError("upper", validation.upperErr) ? validation.upperErr : undefined}
            >
              {showError("upper", validation.upperErr) ? validation.upperErr : "\u00A0"}
            </span>
          </div>

          <div className="grid-field">
            <label htmlFor={countId}>{t("Grid count (2-150)")}</label>
            <div
              className={`number-input ${showError("count", validation.countErr) ? "has-error" : ""}`}
            >
              <input
                ref={countRef}
                id={countId}
                name="gridCount"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={gridCount}
                onChange={(e) => setGridCount(e.target.value.replace(/[^\d]/g, ""))}
                onBlur={() => setTouched((prev) => ({ ...prev, count: true }))}
                placeholder="10"
                aria-invalid={showError("count", validation.countErr) || undefined}
                aria-describedby={
                  showError("count", validation.countErr) ? `${countId}-err` : undefined
                }
              />
              <span className="unit">{t("grids")}</span>
            </div>
            <span
              id={`${countId}-err`}
              className="grid-field-error"
              role="status"
              title={showError("count", validation.countErr) ? validation.countErr : undefined}
            >
              {showError("count", validation.countErr) ? validation.countErr : "\u00A0"}
            </span>
          </div>

          <div className="grid-field">
            <label htmlFor={investId}>{t("Total investment")}</label>
            <div
              className={`number-input ${showError("invest", validation.investErr) ? "has-error" : ""}`}
            >
              <input
                ref={investRef}
                id={investId}
                name="totalInvestment"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={totalInvestment}
                onChange={(e) => setTotalInvestment(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, invest: true }))}
                placeholder="1000.00"
                aria-invalid={showError("invest", validation.investErr) || undefined}
                aria-describedby={
                  showError("invest", validation.investErr) ? `${investId}-err` : undefined
                }
              />
              <span className="unit">{quoteAsset}</span>
            </div>
            <span
              id={`${investId}-err`}
              className="grid-field-error"
              role="status"
              title={showError("invest", validation.investErr) ? validation.investErr : undefined}
            >
              {showError("invest", validation.investErr) ? validation.investErr : "\u00A0"}
            </span>
          </div>
        </div>

        {preview && (
          <div className="grid-preview-box">
            <div className="grid-preview-row">
              <span>{t("Gap per grid")}</span>
              <strong>{preview.stepText}</strong>
            </div>
            <div className="grid-preview-row">
              <span>{t("Estimated amount per grid")}</span>
              <strong>{preview.perGridText}</strong>
            </div>
          </div>
        )}

        {!session ? (
          <a className="ticket-sign-in" href="/auth/login">
            {t("Log in to trade")}
          </a>
        ) : (
          <Button type="submit" tone="positive" loading={submitting} disabled={submitting}>
            {t("Create and start grid")}
          </Button>
        )}
      </form>

      <div className="grid-list-card">
        <div className="grid-list-header">
          <h4>{tf("Running strategies ({p0})", { p0: strategies.length })}</h4>
          <button
            type="button"
            className="refresh-btn"
            onClick={() => void reloadStrategies()}
            disabled={loadingList}
          >
            {loadingList ? t("Refreshing...") : t("Refresh")}
          </button>
        </div>

        {strategies.length === 0 ? (
          <div className="empty-strategies">
            <p>
              {t(
                "No grid strategies yet. Set the parameters above to buy low and sell high automatically.",
              )}
            </p>
          </div>
        ) : (
          <div className="grid-strategy-cards">
            {strategies.map((st) => {
              const isRunning = st.status === "ACTIVE" || st.status === "RUNNING"
              const low = stepUnitsToDecimal(st.lowerPriceTicks, priceTickUnits, quoteScale)
              const high = stepUnitsToDecimal(st.upperPriceTicks, priceTickUnits, quoteScale)
              const invest = stepUnitsToDecimal(st.totalInvestmentUnits, "1", quoteScale)
              return (
                <div key={st.strategyId} className="grid-strategy-item">
                  <div className="grid-strategy-top">
                    <div className="grid-strategy-title">
                      <span className="symbol-cell">{st.instrumentId}</span>
                      <span className="grid-mode-tag">
                        {st.isArithmetic ? t("Arithmetic") : t("Geometric")}
                      </span>
                    </div>
                    <span
                      className={`status-pill ${isRunning ? "status-running" : "status-stopped"}`}
                    >
                      {isRunning ? t("Running") : t("Stopped")}
                    </span>
                  </div>
                  <div className="grid-strategy-metrics">
                    <div>
                      <span>{t("Price range")}</span>
                      <strong>
                        {low} - {high}
                      </strong>
                    </div>
                    <div>
                      <span>{t("Grid count")}</span>
                      <strong>{tf("{p0} grids", { p0: st.gridCount })}</strong>
                    </div>
                    <div>
                      <span>{t("Invested")}</span>
                      <strong>
                        {invest} {quoteAsset}
                      </strong>
                    </div>
                    <div>
                      <span>{t("Filled")}</span>
                      <strong className="profit-cell">
                        {tf("{p0} fills", { p0: st.matchedTradeCount })}
                      </strong>
                    </div>
                  </div>
                  {isRunning && (
                    <div className="grid-strategy-actions">
                      <button
                        type="button"
                        className="stop-btn"
                        disabled={stoppingId === st.strategyId}
                        onClick={() => void handleStop(st.strategyId)}
                      >
                        {stoppingId === st.strategyId ? t("Stopping...") : t("Stop and cancel")}
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <section
        className="grid-guide-card"
        aria-label={t("How grid trading works and how to use it")}
      >
        <div className="grid-guide-header">
          <h4>{t("How grid trading works")}</h4>
        </div>
        <p className="grid-guide-summary">
          {t(
            "A grid bot places orders across a price range and earns the gap when the market moves back and forth.",
          )}
        </p>
        <ul className="grid-guide-list">
          <li>
            <strong>{t("Automatic orders:")}</strong>{" "}
            {t(
              "After it starts, buy orders sit below the market and sell orders sit above it. A filled buy places a sell one grid higher, and a filled sell places a buy one grid lower.",
            )}
          </li>
          <li>
            <strong>{t("Arithmetic vs geometric:")}</strong>{" "}
            {t(
              "An arithmetic grid keeps a fixed price gap and suits a narrow range. A geometric grid keeps a fixed percentage and suits a wider range.",
            )}
          </li>
          <li>
            <strong>{t("Steps:")}</strong>{" "}
            {t(
              "Enter the lower price, upper price, and grid count from 2 to 150. Then enter the investment and create the strategy. Fills appear under running strategies, and you can stop and cancel orders at any time.",
            )}
          </li>
          <li>
            <strong>{t("Risk:")}</strong>{" "}
            {t(
              "If price leaves the range, the bot stops opening new arbitrage orders. Keep enough available balance or margin, and choose a range you can hold.",
            )}
          </li>
        </ul>
      </section>
    </div>
  )
}
