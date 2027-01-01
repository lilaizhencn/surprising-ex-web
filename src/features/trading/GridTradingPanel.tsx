import {
  Copy,
  HelpCircle,
  LayoutGrid,
  ListTree,
  Pause,
  Play,
  RefreshCw,
  Square,
  Trash2,
} from "lucide-react"
import { useId, useMemo, useRef, useState } from "react"
import "./GridTradingPanel.css"
import {
  createGridStrategy,
  deleteGridStrategy,
  type GridStrategyRecord,
  pauseGridStrategy,
  resumeGridStrategy,
  stopGridStrategy,
} from "../../api/endpoints"
import type { AuthSession } from "../../api/types"
import { Button } from "../../components/ui/Primitives"
import { t, tf, useLocale } from "../../i18n"
import { decimalToStepUnits } from "../../lib/units"
import type { Market, ProductLine } from "../../types/domain"
import {
  formatGridStrategyPricing,
  GridStrategiesModal,
  type GridStrategyCloneValues,
  resolveGridStatus,
} from "./GridStrategiesModal"

const MAX_INLINE_CURRENT_CARDS = 2
const MAX_LIVE_PER_INSTRUMENT = 3

export function GridTradingPanel({
  current,
  markets,
  productLine: _productLine,
  session,
  assetScales,
  marketQuote,
  marketQuotes,
  strategies,
  loadingStrategies,
  onRefreshStrategies,
  onNotice,
}: {
  readonly current: Market | null
  readonly markets: readonly Market[]
  readonly productLine: ProductLine
  readonly session: AuthSession | null
  readonly assetScales: Readonly<Record<string, string>>
  readonly marketQuote: number | null
  readonly marketQuotes: Readonly<Record<string, number>>
  readonly strategies: readonly GridStrategyRecord[]
  readonly loadingStrategies: boolean
  readonly onRefreshStrategies: () => Promise<void>
  readonly onNotice: (message: string, failed?: boolean) => void
}) {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")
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
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [guideOpen, setGuideOpen] = useState(false)
  const [allModalOpen, setAllModalOpen] = useState(false)
  const [modalInitialExpandedId, setModalInitialExpandedId] = useState<number | null>(null)

  const quoteAsset = current?.quoteAsset ?? "USDT"
  const priceTickUnits = current?.priceTickUnits ?? "100"
  const quoteScale = current ? (assetScales[current.quoteAsset] ?? "2") : "2"

  const marketMap = useMemo(() => {
    const map = new Map<string, Market>()
    for (const m of markets) map.set(m.instrumentId, m)
    return map
  }, [markets])

  const currentStrategies = useMemo(() => {
    if (!current) return []
    return strategies.filter((s) => s.instrumentId === current.instrumentId)
  }, [strategies, current])

  const currentLiveCount = useMemo(
    () =>
      currentStrategies.filter((s) => {
        const st = resolveGridStatus(s.status)
        return st === "RUNNING" || st === "PAUSED"
      }).length,
    [currentStrategies],
  )

  const inlineStrategies = useMemo(
    () => currentStrategies.slice(0, MAX_INLINE_CURRENT_CARDS),
    [currentStrategies],
  )
  const hiddenCurrentCount = Math.max(0, currentStrategies.length - inlineStrategies.length)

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

  const applyClone = (values: GridStrategyCloneValues, _instrumentId: string) => {
    setLowerPrice(values.lowerPrice)
    setUpperPrice(values.upperPrice)
    setGridCount(values.gridCount)
    setTotalInvestment(values.totalInvestment)
    setIsArithmetic(values.isArithmetic)
    setTouched({})
    setSubmittedOnce(false)
    onNotice(isZh ? "已回填网格参数，可直接微调后启动" : "Grid parameters cloned to form")
  }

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
    if (currentLiveCount >= MAX_LIVE_PER_INSTRUMENT) {
      onNotice(
        isZh
          ? `当前合约最多同时运行 ${MAX_LIVE_PER_INSTRUMENT} 个网格策略，请先停止旧策略`
          : `At most ${MAX_LIVE_PER_INSTRUMENT} active/paused grid bots per contract`,
        true,
      )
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
      await onRefreshStrategies()
    } catch (err: unknown) {
      onNotice(err instanceof Error ? err.message : t("Failed to create grid strategy"), true)
    } finally {
      setSubmitting(false)
    }
  }

  const runInlineAction = async (key: string, fn: () => Promise<unknown>, successMsg: string) => {
    setBusyKey(key)
    try {
      await fn()
      onNotice(successMsg)
      await onRefreshStrategies()
    } catch (err: unknown) {
      onNotice(
        err instanceof Error ? err.message : isZh ? "操作失败，请重试" : "Action failed",
        true,
      )
    } finally {
      setBusyKey(null)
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
          <div className="grid-form-title-group">
            <h3 id={headingId}>{t("Grid trading bot")}</h3>
            <button
              type="button"
              className={`grid-help-toggle${guideOpen ? " is-open" : ""}`}
              aria-expanded={guideOpen}
              title={isZh ? "网格玩法说明" : "How grid bot works"}
              onClick={() => setGuideOpen((prev) => !prev)}
            >
              <HelpCircle size={13} aria-hidden="true" />
            </button>
          </div>
          <span className="badge-tech">{current?.symbol ?? "—"}</span>
        </div>

        {guideOpen ? (
          <div className="grid-help-popover">
            {isZh
              ? "低于市价自动挂买单、高于市价自动挂卖单；每笔成交后在相邻格自动补反向单循环套利。采用全仓单向模式，每合约最多同时运行 3 个策略。"
              : "Places buy orders below market and sell orders above market, auto-replenishing counter orders on each fill. Uses Cross + One-Way mode (max 3 live bots per contract)."}
          </div>
        ) : null}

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
                placeholder={marketQuote ? (marketQuote * 0.95).toFixed(2) : "46000"}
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
                placeholder={marketQuote ? (marketQuote * 1.05).toFixed(2) : "52000"}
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

        {preview ? (
          <div className="grid-preview-box">
            <div className="grid-preview-row">
              <span>{t("Gap per grid")}</span>
              <strong className="mono">{preview.stepText}</strong>
            </div>
            <div className="grid-preview-row">
              <span>{t("Estimated amount per grid")}</span>
              <strong className="mono">{preview.perGridText}</strong>
            </div>
          </div>
        ) : null}

        {!session ? (
          <a className="ticket-sign-in" href="/auth/login">
            {t("Log in to trade")}
          </a>
        ) : (
          <Button
            type="submit"
            tone="positive"
            loading={submitting}
            disabled={submitting || !current}
          >
            {!current ? t("Unavailable") : t("Create and start grid")}
          </Button>
        )}
      </form>

      <div className="grid-list-card">
        <div className="grid-list-header">
          <div className="grid-list-title-wrap">
            <h4>
              {isZh ? "当前合约网格" : "Contract bots"}{" "}
              <span className="grid-quota-badge mono">
                {currentLiveCount}/{MAX_LIVE_PER_INSTRUMENT}
              </span>
            </h4>
          </div>
          <div className="grid-list-header-actions">
            <button
              type="button"
              className="grid-view-all-btn"
              onClick={() => {
                setModalInitialExpandedId(null)
                setAllModalOpen(true)
              }}
            >
              <LayoutGrid size={12} aria-hidden="true" />
              <span>
                {isZh ? "查看全部" : "View all"} ({strategies.length})
              </span>
            </button>
            <button
              type="button"
              className="grid-icon-btn"
              title={t("Refresh")}
              aria-label={t("Refresh")}
              onClick={() => void onRefreshStrategies()}
              disabled={loadingStrategies}
            >
              <RefreshCw size={13} className={loadingStrategies ? "spin" : ""} aria-hidden="true" />
            </button>
          </div>
        </div>

        {inlineStrategies.length === 0 ? (
          <div className="empty-strategies">
            <p>
              {!current
                ? isZh
                  ? "当前产品线暂未开启或无可用合约"
                  : "This product line has no active contracts"
                : isZh
                  ? `当前 ${current.symbol} 暂无网格策略`
                  : `No grid bots on ${current.symbol} yet`}
            </p>
          </div>
        ) : (
          <div className="grid-strategy-cards">
            {inlineStrategies.map((st) => {
              const normStatus = resolveGridStatus(st.status)
              const fmt = formatGridStrategyPricing(st, marketMap, assetScales, quoteAsset)
              const currentTicks =
                marketQuote && fmt.market
                  ? Number(
                      decimalToStepUnits(String(marketQuote), fmt.priceTickUnits, fmt.quoteScale),
                    )
                  : 0
              return (
                <div key={st.strategyId} className="grid-strategy-item">
                  <div className="grid-strategy-top">
                    <div className="grid-strategy-title">
                      <span className="symbol-cell">{fmt.symbol}</span>
                      <span className="grid-mode-tag">
                        {st.isArithmetic ? t("Arithmetic") : t("Geometric")}
                      </span>
                    </div>
                    <span className={`status-pill status-${normStatus.toLowerCase()}`}>
                      {normStatus === "RUNNING"
                        ? t("Running")
                        : normStatus === "PAUSED"
                          ? isZh
                            ? "已暂停"
                            : "Paused"
                          : t("Stopped")}
                    </span>
                  </div>

                  <div className="grid-strategy-metrics">
                    <div>
                      <span>{t("Price range")}</span>
                      <strong className="mono">
                        {fmt.low} – {fmt.high}
                      </strong>
                    </div>
                    <div>
                      <span>{t("Grid count")}</span>
                      <strong className="mono">
                        {tf("{p0} grids", { p0: st.gridCount })} ·{" "}
                        {tf("{p0} fills", { p0: st.matchedTradeCount })}
                      </strong>
                    </div>
                  </div>

                  <div className="grid-strategy-actions">
                    <button
                      type="button"
                      className="grid-inline-btn"
                      title={isZh ? "查看档位明细" : "View levels"}
                      onClick={() => {
                        setModalInitialExpandedId(st.strategyId)
                        setAllModalOpen(true)
                      }}
                    >
                      <ListTree size={12} aria-hidden="true" />
                      <span>{isZh ? "明细" : "Levels"}</span>
                    </button>
                    <button
                      type="button"
                      className="grid-inline-btn"
                      title={isZh ? "复用参数" : "Clone"}
                      onClick={() =>
                        applyClone(
                          {
                            lowerPrice: fmt.low,
                            upperPrice: fmt.high,
                            gridCount: String(st.gridCount),
                            totalInvestment: fmt.invest,
                            isArithmetic: st.isArithmetic,
                          },
                          st.instrumentId,
                        )
                      }
                    >
                      <Copy size={11} aria-hidden="true" />
                    </button>
                    {normStatus === "RUNNING" ? (
                      <button
                        type="button"
                        className="grid-inline-btn is-warn"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runInlineAction(
                            `pause-${st.strategyId}`,
                            () => pauseGridStrategy(st.strategyId),
                            isZh ? "网格策略已暂停" : "Grid strategy paused",
                          )
                        }
                      >
                        <Pause size={11} aria-hidden="true" />
                        <span>{isZh ? "暂停" : "Pause"}</span>
                      </button>
                    ) : null}
                    {normStatus === "PAUSED" ? (
                      <button
                        type="button"
                        className="grid-inline-btn is-up"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runInlineAction(
                            `resume-${st.strategyId}`,
                            () => resumeGridStrategy(st.strategyId, currentTicks),
                            isZh ? "网格策略已恢复" : "Grid strategy resumed",
                          )
                        }
                      >
                        <Play size={11} aria-hidden="true" />
                        <span>{isZh ? "恢复" : "Resume"}</span>
                      </button>
                    ) : null}
                    {normStatus !== "STOPPED" ? (
                      <button
                        type="button"
                        className="grid-inline-btn is-danger"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runInlineAction(
                            `stop-${st.strategyId}`,
                            () => stopGridStrategy(st.strategyId),
                            t("Grid strategy stopped and open orders canceled"),
                          )
                        }
                      >
                        <Square size={10} aria-hidden="true" />
                        <span>{isZh ? "停止" : "Stop"}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="grid-inline-btn is-danger"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runInlineAction(
                            `del-${st.strategyId}`,
                            () => deleteGridStrategy(st.strategyId),
                            isZh ? "已删除策略记录" : "Strategy deleted",
                          )
                        }
                      >
                        <Trash2 size={11} aria-hidden="true" />
                        <span>{isZh ? "删除" : "Delete"}</span>
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
            {hiddenCurrentCount > 0 ? (
              <button
                type="button"
                className="grid-more-banner"
                onClick={() => {
                  setModalInitialExpandedId(null)
                  setAllModalOpen(true)
                }}
              >
                {isZh
                  ? `还有 ${hiddenCurrentCount} 个当前合约策略，点击查看全部`
                  : `+${hiddenCurrentCount} more on this contract — view all`}
              </button>
            ) : null}
          </div>
        )}
      </div>

      <GridStrategiesModal
        open={allModalOpen}
        initialExpandedId={modalInitialExpandedId}
        currentInstrumentId={current?.instrumentId ?? null}
        strategies={strategies}
        markets={markets}
        assetScales={assetScales}
        marketQuotes={marketQuotes}
        loading={loadingStrategies}
        onClose={() => setAllModalOpen(false)}
        onRefresh={onRefreshStrategies}
        onClone={applyClone}
        onNotice={onNotice}
      />
    </div>
  )
}
