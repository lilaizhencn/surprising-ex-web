import {
  ChevronDown,
  ChevronUp,
  Copy,
  Pause,
  Play,
  RefreshCw,
  Search,
  Square,
  Trash2,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import "./GridStrategiesModal.css"
import {
  deleteGridStrategy,
  type GridLevelRecord,
  type GridStrategyRecord,
  loadGridStrategyDetail,
  pauseGridStrategy,
  resumeGridStrategy,
  stopGridStrategy,
} from "../../api/endpoints"
import { StandardDialog } from "../../components/ui/StandardDialog"
import { useLocale } from "../../i18n"
import { stepUnitsToDecimal } from "../../lib/units"
import type { Market } from "../../types/domain"

type StatusFilter = "ALL" | "RUNNING" | "PAUSED" | "STOPPED"

export interface GridStrategyCloneValues {
  readonly lowerPrice: string
  readonly upperPrice: string
  readonly gridCount: string
  readonly totalInvestment: string
  readonly isArithmetic: boolean
}

export function resolveGridStatus(status: string): "RUNNING" | "PAUSED" | "STOPPED" {
  const upper = status.toUpperCase()
  if (upper === "ACTIVE" || upper === "RUNNING") return "RUNNING"
  if (upper === "PAUSED") return "PAUSED"
  return "STOPPED"
}

export function formatGridStrategyPricing(
  strategy: GridStrategyRecord,
  marketMap: ReadonlyMap<string, Market>,
  assetScales: Readonly<Record<string, string>>,
  fallbackQuoteAsset: string,
) {
  const market = marketMap.get(strategy.instrumentId)
  const symbol = market?.symbol ?? strategy.instrumentId
  const quoteAsset = market?.quoteAsset ?? fallbackQuoteAsset
  const priceTickUnits = market?.priceTickUnits ?? "100"
  const quoteScale = assetScales[quoteAsset] ?? "2"
  return {
    market,
    symbol,
    quoteAsset,
    priceTickUnits,
    quoteScale,
    low: stepUnitsToDecimal(strategy.lowerPriceTicks, priceTickUnits, quoteScale),
    high: stepUnitsToDecimal(strategy.upperPriceTicks, priceTickUnits, quoteScale),
    invest: stepUnitsToDecimal(strategy.totalInvestmentUnits, "1", quoteScale),
  }
}

export function GridStrategiesModal({
  open,
  initialExpandedId,
  currentInstrumentId,
  strategies,
  markets,
  assetScales,
  marketQuotes,
  loading,
  onClose,
  onRefresh,
  onClone,
  onNotice,
}: {
  readonly open: boolean
  readonly initialExpandedId: number | null
  readonly currentInstrumentId: string | null
  readonly strategies: readonly GridStrategyRecord[]
  readonly markets: readonly Market[]
  readonly assetScales: Readonly<Record<string, string>>
  readonly marketQuotes: Readonly<Record<string, number>>
  readonly loading: boolean
  readonly onClose: () => void
  readonly onRefresh: () => Promise<void>
  readonly onClone: (values: GridStrategyCloneValues, instrumentId: string) => void
  readonly onNotice: (message: string, failed?: boolean) => void
}) {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL")
  const [onlyCurrent, setOnlyCurrent] = useState(false)
  const [searchText, setSearchText] = useState("")
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<number | null>(initialExpandedId)
  const [levelsById, setLevelsById] = useState<Record<number, readonly GridLevelRecord[]>>({})
  const [loadingLevelsId, setLoadingLevelsId] = useState<number | null>(null)

  const marketMap = useMemo(() => {
    const map = new Map<string, Market>()
    for (const m of markets) map.set(m.instrumentId, m)
    return map
  }, [markets])

  const loadLevels = async (strategyId: number) => {
    setLoadingLevelsId(strategyId)
    try {
      const detail = await loadGridStrategyDetail(strategyId)
      setLevelsById((prev) => ({ ...prev, [strategyId]: detail.levels ?? [] }))
    } catch (err: unknown) {
      onNotice(
        err instanceof Error
          ? err.message
          : isZh
            ? "加载网格档位明细失败"
            : "Failed to load grid levels",
        true,
      )
    } finally {
      setLoadingLevelsId(null)
    }
  }

  useEffect(() => {
    if (!open) return
    setExpandedId(initialExpandedId)
    if (initialExpandedId != null) {
      void loadLevels(initialExpandedId)
    }
  }, [open, initialExpandedId])

  const stats = useMemo(() => {
    let running = 0
    let paused = 0
    let fills = 0
    for (const s of strategies) {
      const st = resolveGridStatus(s.status)
      if (st === "RUNNING") running++
      else if (st === "PAUSED") paused++
      fills += s.matchedTradeCount ?? 0
    }
    return { total: strategies.length, running, paused, fills }
  }, [strategies])

  const filtered = useMemo(() => {
    const needle = searchText.trim().toUpperCase()
    return strategies.filter((s) => {
      if (onlyCurrent && currentInstrumentId && s.instrumentId !== currentInstrumentId) {
        return false
      }
      if (statusFilter !== "ALL" && resolveGridStatus(s.status) !== statusFilter) {
        return false
      }
      if (needle) {
        const sym = (marketMap.get(s.instrumentId)?.symbol ?? s.instrumentId).toUpperCase()
        if (!sym.includes(needle) && !String(s.strategyId).includes(needle)) return false
      }
      return true
    })
  }, [strategies, onlyCurrent, currentInstrumentId, statusFilter, searchText, marketMap])

  const toggleExpand = (strategyId: number) => {
    if (expandedId === strategyId) {
      setExpandedId(null)
      return
    }
    setExpandedId(strategyId)
    void loadLevels(strategyId)
  }

  const runAction = async (
    key: string,
    fn: () => Promise<unknown>,
    successMsg: string,
    refreshDetailId?: number,
  ) => {
    setBusyKey(key)
    try {
      await fn()
      onNotice(successMsg)
      await onRefresh()
      if (refreshDetailId != null && expandedId === refreshDetailId) {
        void loadLevels(refreshDetailId)
      }
    } catch (err: unknown) {
      onNotice(
        err instanceof Error ? err.message : isZh ? "操作失败，请重试" : "Action failed",
        true,
      )
    } finally {
      setBusyKey(null)
    }
  }

  if (!open) return null

  return (
    <StandardDialog
      onClose={onClose}
      title={isZh ? "全部网格机器人" : "All Grid Bots"}
      className="grid-all-dialog"
    >
      <div className="grid-all-modal">
        <div className="grid-all-kpis">
          <div className="grid-all-kpi">
            <span>{isZh ? "全部策略" : "Total"}</span>
            <strong className="mono">{stats.total}</strong>
          </div>
          <div className="grid-all-kpi is-up">
            <span>{isZh ? "运行中" : "Running"}</span>
            <strong className="mono">{stats.running}</strong>
          </div>
          <div className="grid-all-kpi is-warn">
            <span>{isZh ? "已暂停" : "Paused"}</span>
            <strong className="mono">{stats.paused}</strong>
          </div>
          <div className="grid-all-kpi">
            <span>{isZh ? "累计套利次数" : "Matched fills"}</span>
            <strong className="mono">{stats.fills}</strong>
          </div>
        </div>

        <div className="grid-all-toolbar">
          <div className="grid-all-status-tabs" role="tablist">
            {(
              [
                ["ALL", isZh ? "全部" : "All"],
                ["RUNNING", isZh ? "运行中" : "Running"],
                ["PAUSED", isZh ? "已暂停" : "Paused"],
                ["STOPPED", isZh ? "已停止" : "Stopped"],
              ] as const
            ).map(([code, label]) => (
              <button
                key={code}
                type="button"
                role="tab"
                aria-selected={statusFilter === code}
                className={statusFilter === code ? "active" : ""}
                onClick={() => setStatusFilter(code)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid-all-toolbar-right">
            <div className="grid-all-search">
              <Search size={13} aria-hidden="true" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={isZh ? "搜索合约名..." : "Search symbol..."}
                aria-label={isZh ? "搜索合约" : "Search symbol"}
              />
            </div>
            {currentInstrumentId ? (
              <label className="grid-all-current-toggle">
                <input
                  type="checkbox"
                  checked={onlyCurrent}
                  onChange={(e) => setOnlyCurrent(e.target.checked)}
                />
                <span>{isZh ? "仅当前合约" : "Current only"}</span>
              </label>
            ) : null}
            <button
              type="button"
              className="grid-icon-btn"
              title={isZh ? "刷新列表" : "Refresh"}
              aria-label={isZh ? "刷新列表" : "Refresh"}
              disabled={loading}
              onClick={() => void onRefresh()}
            >
              <RefreshCw size={14} className={loading ? "spin" : ""} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="grid-all-list">
          {filtered.length === 0 ? (
            <div className="grid-all-empty">
              {isZh ? "暂无符合条件的网格策略" : "No matching grid strategies"}
            </div>
          ) : (
            filtered.map((st) => {
              const normStatus = resolveGridStatus(st.status)
              const fmt = formatGridStrategyPricing(st, marketMap, assetScales, "USDT")
              const isExpanded = expandedId === st.strategyId
              const levels = levelsById[st.strategyId] ?? []
              const quote = marketQuotes[st.instrumentId]
              const currentTicks =
                quote && fmt.market
                  ? Math.round(
                      (quote * 10 ** Number(fmt.quoteScale)) /
                        Math.max(1, Number(fmt.priceTickUnits)),
                    )
                  : 0
              const createdLabel = st.createdAt
                ? new Date(st.createdAt).toLocaleString(undefined, {
                    month: "2-digit",
                    day: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                    hour12: false,
                  })
                : "—"

              return (
                <div key={st.strategyId} className="grid-all-card">
                  <div className="grid-all-card-head">
                    <div className="grid-all-card-title">
                      <strong className="grid-all-symbol">{fmt.symbol}</strong>
                      <span className="grid-mode-tag">
                        {st.isArithmetic
                          ? isZh
                            ? "等差"
                            : "Arithmetic"
                          : isZh
                            ? "等比"
                            : "Geometric"}
                      </span>
                      <span className={`status-pill status-${normStatus.toLowerCase()}`}>
                        {normStatus === "RUNNING"
                          ? isZh
                            ? "运行中"
                            : "Running"
                          : normStatus === "PAUSED"
                            ? isZh
                              ? "已暂停"
                              : "Paused"
                            : isZh
                              ? "已停止"
                              : "Stopped"}
                      </span>
                      <span className="grid-all-id mono">#{st.strategyId}</span>
                    </div>
                    <span className="grid-all-time mono">{createdLabel}</span>
                  </div>

                  <div className="grid-all-metrics">
                    <div>
                      <span>{isZh ? "价格区间" : "Price range"}</span>
                      <strong className="mono">
                        {fmt.low} – {fmt.high} {fmt.quoteAsset}
                      </strong>
                    </div>
                    <div>
                      <span>{isZh ? "网格数量" : "Grids"}</span>
                      <strong className="mono">
                        {st.gridCount} {isZh ? "格" : "grids"}
                      </strong>
                    </div>
                    <div>
                      <span>{isZh ? "投入资金" : "Investment"}</span>
                      <strong className="mono">
                        {fmt.invest} {fmt.quoteAsset}
                      </strong>
                    </div>
                    <div>
                      <span>{isZh ? "套利配对" : "Matched"}</span>
                      <strong className="mono profit-cell">
                        {st.matchedTradeCount} {isZh ? "次" : "fills"}
                      </strong>
                    </div>
                  </div>

                  <div className="grid-all-actions">
                    <button
                      type="button"
                      className="grid-action-btn"
                      onClick={() => toggleExpand(st.strategyId)}
                    >
                      {isExpanded ? (
                        <ChevronUp size={13} aria-hidden="true" />
                      ) : (
                        <ChevronDown size={13} aria-hidden="true" />
                      )}
                      <span>{isZh ? "档位明细" : "Levels"}</span>
                    </button>

                    <button
                      type="button"
                      className="grid-action-btn"
                      onClick={() => {
                        onClone(
                          {
                            lowerPrice: fmt.low,
                            upperPrice: fmt.high,
                            gridCount: String(st.gridCount),
                            totalInvestment: fmt.invest,
                            isArithmetic: st.isArithmetic,
                          },
                          st.instrumentId,
                        )
                        onClose()
                      }}
                    >
                      <Copy size={12} aria-hidden="true" />
                      <span>{isZh ? "复用参数" : "Clone"}</span>
                    </button>

                    {normStatus === "RUNNING" ? (
                      <button
                        type="button"
                        className="grid-action-btn is-warn"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runAction(
                            `pause-${st.strategyId}`,
                            () => pauseGridStrategy(st.strategyId),
                            isZh ? "网格策略已暂停，挂单已撤回" : "Grid strategy paused",
                            st.strategyId,
                          )
                        }
                      >
                        <Pause size={12} aria-hidden="true" />
                        <span>{isZh ? "暂停" : "Pause"}</span>
                      </button>
                    ) : null}

                    {normStatus === "PAUSED" ? (
                      <button
                        type="button"
                        className="grid-action-btn is-up"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runAction(
                            `resume-${st.strategyId}`,
                            () => resumeGridStrategy(st.strategyId, currentTicks),
                            isZh ? "网格策略已恢复运行" : "Grid strategy resumed",
                            st.strategyId,
                          )
                        }
                      >
                        <Play size={12} aria-hidden="true" />
                        <span>{isZh ? "恢复" : "Resume"}</span>
                      </button>
                    ) : null}

                    {normStatus !== "STOPPED" ? (
                      <button
                        type="button"
                        className="grid-action-btn is-danger"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runAction(
                            `stop-${st.strategyId}`,
                            () => stopGridStrategy(st.strategyId),
                            isZh ? "网格策略已停止并撤销挂单" : "Grid strategy stopped",
                            st.strategyId,
                          )
                        }
                      >
                        <Square size={11} aria-hidden="true" />
                        <span>{isZh ? "停止" : "Stop"}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="grid-action-btn is-danger"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runAction(
                            `del-${st.strategyId}`,
                            () => deleteGridStrategy(st.strategyId),
                            isZh ? "已删除该历史策略" : "Strategy deleted",
                          )
                        }
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        <span>{isZh ? "删除" : "Delete"}</span>
                      </button>
                    )}
                  </div>

                  {isExpanded ? (
                    <div className="grid-levels-drawer">
                      {loadingLevelsId === st.strategyId ? (
                        <div className="grid-levels-loading">
                          {isZh ? "正在加载网格档位..." : "Loading grid levels..."}
                        </div>
                      ) : levels.length === 0 ? (
                        <div className="grid-levels-loading">
                          {isZh ? "暂无档位明细" : "No level details"}
                        </div>
                      ) : (
                        <table className="grid-levels-table">
                          <thead>
                            <tr>
                              <th>{isZh ? "档位" : "Level"}</th>
                              <th>{isZh ? "方向" : "Side"}</th>
                              <th className="num">{isZh ? "挂单价" : "Price"}</th>
                              <th className="num">{isZh ? "数量" : "Qty"}</th>
                              <th className="num">{isZh ? "状态" : "Status"}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {levels.map((lv) => (
                              <tr key={lv.levelIndex}>
                                <td className="mono">#{lv.levelIndex + 1}</td>
                                <td>
                                  <span
                                    className={`grid-side-tag ${lv.side === "BUY" ? "is-buy" : "is-sell"}`}
                                  >
                                    {lv.side === "BUY"
                                      ? isZh
                                        ? "买入"
                                        : "BUY"
                                      : isZh
                                        ? "卖出"
                                        : "SELL"}
                                  </span>
                                </td>
                                <td className="num mono">
                                  {stepUnitsToDecimal(
                                    lv.priceTicks,
                                    fmt.priceTickUnits,
                                    fmt.quoteScale,
                                  )}
                                </td>
                                <td className="num mono">{lv.quantitySteps}</td>
                                <td className="num">
                                  <span className={`grid-lv-status is-${lv.status.toLowerCase()}`}>
                                    {lv.status === "PLACED"
                                      ? isZh
                                        ? "挂单中"
                                        : "Placed"
                                      : lv.status === "FILLED"
                                        ? isZh
                                          ? "已成交"
                                          : "Filled"
                                        : lv.status === "CANCELED"
                                          ? isZh
                                            ? "已撤销"
                                            : "Canceled"
                                          : lv.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  ) : null}
                </div>
              )
            })
          )}
        </div>
      </div>
    </StandardDialog>
  )
}
