import { Pencil, Plus } from "lucide-react"
import { useEffect, useRef, useState, type WheelEvent } from "react"
import "./TradingAccountTables.css"
import {
  cancelOpenOrders,
  cancelOrder,
  closePosition,
  loadOrderBrackets,
  loadOrderHistory,
  loadPositionRisk,
  loadUserLiquidations,
  type OrderBracketRecord,
  type UserLiquidationRecord,
} from "../../api/endpoints"
import type { ApiOrder, ApiTriggerOrder } from "../../api/types"
import { useConfirmDialog } from "../../components/ui/ConfirmDialog"
import { t } from "../../i18n"
import { formatPrice, priceDecimalsForStep } from "../../lib/format"
import {
  decimalStepUnitsToDecimal,
  signedUnitsToDecimal,
  stepUnitsToDecimal,
} from "../../lib/units"
import {
  integer,
  type PrivateView,
  positionValuation,
  type Row,
  type WsEnvelope,
} from "../../realtime"
import { loadSession } from "../../state/session"
import type { Market, ProductLine } from "../../types/domain"
import { marketQuantitySpec } from "./marketQuantity"
import { OrderBracketModal, type OrderBracketTarget } from "./OrderBracketModal"
import { PositionMarginModal, type PositionMarginTarget } from "./PositionMarginModal"
import { PositionTpSlModal, type PositionTpSlTarget } from "./PositionTpSlModal"
import { SpotAmendOrderButton } from "./SpotAmendOrderButton"
import type { LeverageSettings } from "./TradingTicketControls"

type Props = {
  readonly market: Market | null
  readonly markets: readonly Market[]
  readonly productLine: ProductLine
  readonly assetScales: Readonly<Record<string, string>>
  readonly positions: readonly Row[]
  readonly orders: readonly ApiOrder[]
  readonly triggers: readonly ApiTriggerOrder[]
  readonly account: PrivateView | undefined
  readonly leverageSetting?: LeverageSettings | null
  readonly events: readonly WsEnvelope[]
  readonly loggedIn: boolean
  readonly commandPending?: boolean
  readonly userId: string | number | undefined
  readonly onRefresh?: (() => void) | undefined
  readonly onNotice: (message: string, failed: boolean) => void
}
const field = (row: Row | undefined, key: string) => (row?.[key] == null ? "" : String(row[key]))
export function orderStatus(row: Row): string {
  if (row["status"] !== "OPEN") return field(row, "status")
  return integer(row["executedQuantitySteps"] ?? 0) > 0n ? "PARTIALLY_FILLED" : "ACCEPTED"
}
export const statusLabels: Record<string, string> = {
  OPEN: "Unfilled",
  ACCEPTED: "Unfilled",
  PARTIALLY_FILLED: "Partially filled",
  FILLED: "Filled",
  CANCELED: "Canceled",
  REJECTED: "Rejected",
  PENDING_RESERVE: "Pending",
  CANCEL_REQUESTED: "Canceling",
}
export function fillProgress(row: Row): string {
  try {
    const filled = integer(row["executedQuantitySteps"]),
      total = integer(row["quantitySteps"])
    if (total <= 0n || filled < 0n || filled > total) return "—"
    return `${Number((filled * 10000n) / total) / 100}%`
  } catch {
    return "—"
  }
}
export function price(ticks: unknown, market: Market | undefined, scales: Props["assetScales"]) {
  if (ticks == null || !market?.priceTickUnits || !scales[market.quoteAsset]) return "—"
  try {
    if (market.productLine === "SPOT") {
      if (typeof ticks === "number" && !Number.isSafeInteger(ticks)) return "—"
      return decimalStepUnitsToDecimal(
        String(ticks),
        market.priceTickUnits,
        scales[market.quoteAsset] ?? "",
      )
    }
    const tick = Number(market.priceTickUnits) / Number(scales[market.quoteAsset])
    const amount = Number(ticks) * tick
    if (!Number.isFinite(amount)) return "—"
    return formatPrice(amount, priceDecimalsForStep(tick, market.pricePrecision))
  } catch {
    return "—"
  }
}
export function quantity(steps: unknown, market: Market | undefined, scales: Props["assetScales"]) {
  if (steps == null || !market) return "—"
  try {
    const spec = marketQuantitySpec(market, scales)
    const q = integer(steps)
    return `${stepUnitsToDecimal((q < 0n ? -q : q).toString(), spec.unitSize, spec.scale)} ${market.productLine === "SPOT" ? market.baseAsset : t("Contracts")}`
  } catch {
    return "—"
  }
}
export function units(value: unknown, asset: string | undefined, scales: Props["assetScales"]) {
  if (value == null || !asset || !scales[asset]) return "—"
  try {
    return `${signedUnitsToDecimal(String(value), scales[asset] ?? "")} ${asset}`
  } catch {
    return "—"
  }
}
/** Display-only rounding; keep account values and calculations in exact integer units. */
export function marginAmount(
  value: unknown,
  asset: string | undefined,
  scales: Props["assetScales"],
) {
  if (value == null || !asset || !scales[asset]) return "—"
  try {
    const amount = integer(value),
      scale = integer(scales[asset])
    if (scale <= 0n) return "—"
    const absolute = amount < 0n ? -amount : amount
    const cents = (absolute * 200n + scale) / (scale * 2n)
    return `${amount < 0n && cents !== 0n ? "-" : ""}${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")} ${asset}`
  } catch {
    return "—"
  }
}

export function timestamp(row: Row, key: "created" | "updated") {
  const raw = row[`${key}AtEpochMillis`] ?? row[`${key}At`]
  if (raw == null) return "—"
  const date =
    typeof raw === "number" || /^\d+$/.test(String(raw))
      ? new Date(Number(raw))
      : new Date(String(raw))
  return Number.isFinite(date.getTime()) ? date.toLocaleString(undefined, { hour12: false }) : "—"
}
function filledValue(row: Row, market: Market | undefined, scales: Props["assetScales"]) {
  if (
    !market ||
    !["SPOT", "LINEAR_PERPETUAL", "LINEAR_DELIVERY"].includes(market.productLine) ||
    !market.notionalMultiplierUnits ||
    row["executedValueTicks"] == null
  )
    return "—"
  try {
    if (integer(market.notionalMultiplierUnits) <= 0n) return "—"
    return units(
      (integer(row["executedValueTicks"]) * integer(market.notionalMultiplierUnits)).toString(),
      market.productLine === "SPOT" ? market.quoteAsset : (market.settleAsset ?? market.quoteAsset),
      scales,
    )
  } catch {
    return "—"
  }
}
function valueAtLimit(row: Row, market: Market | undefined, scales: Props["assetScales"]) {
  if (
    !market ||
    !["SPOT", "LINEAR_PERPETUAL", "LINEAR_DELIVERY"].includes(market.productLine) ||
    !market.notionalMultiplierUnits ||
    row["orderType"] === "MARKET"
  )
    return "—"
  try {
    if (integer(market.notionalMultiplierUnits) <= 0n) return "—"
    return units(
      (
        integer(row["priceTicks"]) *
        integer(row["quantitySteps"]) *
        integer(market.notionalMultiplierUnits)
      ).toString(),
      market.productLine === "SPOT" ? market.quoteAsset : (market.settleAsset ?? market.quoteAsset),
      scales,
    )
  } catch {
    return "—"
  }
}
export function estimateLiquidationPriceTicks(
  position: Row,
  market: Market | undefined,
  account: PrivateView | undefined,
  scales: Props["assetScales"],
  leveragePpm?: number,
): string | null {
  if (!market || market.productLine === "SPOT" || market.productLine === "OPTION") return null
  const q = Number(position["signedQuantitySteps"])
  const entry = Number(position["entryPriceTicks"])
  const mult = Number(market.notionalMultiplierUnits)
  if (!Number.isFinite(q) || q === 0 || !Number.isFinite(entry) || entry <= 0) return null
  if (!Number.isFinite(mult) || mult <= 0) return null

  const absQ = Math.abs(q)
  const isLong = q > 0
  const mode = field(position, "marginMode") || "CROSS"
  const settle = field(position, "marginAsset") || market.settleAsset || market.quoteAsset
  const rawMmr = market.maintenanceMarginRatePpm
  const mmr = rawMmr != null && rawMmr >= 0 && rawMmr < 500000 ? rawMmr / 1_000_000 : 0.005

  let posMargin = Number(position["positionMarginUnits"])
  const isInverse = market.productLine.includes("INVERSE")

  if (isInverse) {
    const scale = Number(scales[settle ?? ""])
    const tick = Number(market.priceTickUnits)
    if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(tick) || tick <= 0) return null
    const valueFactor = (absQ * mult * scale) / tick
    if (!Number.isFinite(posMargin) || posMargin <= 0) {
      if (!leveragePpm || leveragePpm <= 0) return null
      posMargin = valueFactor / entry / (leveragePpm / 1_000_000)
    }
    let margin = posMargin
    if (mode === "CROSS" && settle && account) {
      const bal = account.rows("balance").find((row) => field(row, "asset") === settle)
      const avail = Number(bal?.["availableUnits"])
      if (Number.isFinite(avail) && avail > 0) margin += avail
    }
    const denom = isLong ? margin + valueFactor / entry : valueFactor / entry - margin
    if (!Number.isFinite(denom) || denom <= 0) return null
    const liq = (valueFactor * (isLong ? 1 + mmr : 1 - mmr)) / denom
    return Number.isFinite(liq) && liq > 0 ? String(Math.max(1, Math.round(liq))) : null
  }

  const notionalAtEntry = absQ * entry * mult
  if (!Number.isFinite(posMargin) || posMargin <= 0) {
    if (!leveragePpm || leveragePpm <= 0) return null
    posMargin = notionalAtEntry / (leveragePpm / 1_000_000)
  }
  let margin = posMargin
  if (mode === "CROSS" && settle && account) {
    const bal = account.rows("balance").find((row) => field(row, "asset") === settle)
    const avail = Number(bal?.["availableUnits"])
    if (Number.isFinite(avail) && avail > 0) margin += avail
  }
  const liq = isLong
    ? (notionalAtEntry - margin) / (absQ * mult * (1 - mmr))
    : (notionalAtEntry + margin) / (absQ * mult * (1 + mmr))
  return Number.isFinite(liq) && liq > 0 ? String(Math.max(1, Math.round(liq))) : null
}

function handleHorizontalWheel(event: WheelEvent<HTMLElement>) {
  const el = event.currentTarget
  if (el.scrollWidth <= el.clientWidth) return
  if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
  const canScrollY = el.scrollHeight > el.clientHeight
  const atTop = el.scrollTop <= 0 && event.deltaY < 0
  const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1 && event.deltaY > 0
  if (canScrollY && !atTop && !atBottom) return
  el.scrollLeft += event.deltaY
}

function mergeOrders(history: readonly Row[], updates: readonly Row[]) {
  const byId = new Map(history.map((row) => [field(row, "orderId"), row]))
  for (const row of updates) {
    const id = field(row, "orderId"),
      previous = byId.get(id)
    const time = (value: Row) =>
      Number(value["updatedAtEpochMillis"] ?? Date.parse(field(value, "updatedAt"))) || 0
    if (!previous || time(row) >= time(previous)) byId.set(id, { ...previous, ...row })
  }
  return [...byId.values()]
    .sort(
      (a, b) =>
        Number(b["createdAtEpochMillis"] ?? Date.parse(field(b, "createdAt"))) -
        Number(a["createdAtEpochMillis"] ?? Date.parse(field(a, "createdAt"))),
    )
    .slice(0, 100)
}

export function TradingAccountTables(props: Props) {
  // Reset local selections and cached updates before rendering another account or product line.
  // Do NOT key by market.instrumentId so unchecking "Current pair only" and switching symbols
  // preserves the user's filter, active tab, and fetched order history.
  const scope = JSON.stringify([
    props.productLine,
    props.loggedIn,
    props.userId == null ? null : String(props.userId),
  ])
  return <TradingAccountTablesView key={scope} {...props} />
}

function TradingAccountTablesView(props: Props) {
  const { confirm, dialog } = useConfirmDialog()
  const {
    market,
    markets,
    productLine,
    assetScales,
    positions,
    orders,
    account,
    events,
    loggedIn,
    userId,
    onNotice,
  } = props
  const [tab, setTab] = useState<"positions" | "orders" | "history" | "liquidations">(() =>
    productLine !== "SPOT" && positions.length > 0 ? "positions" : "orders",
  )
  const userSelectedTabRef = useRef(false)
  useEffect(() => {
    if (productLine !== "SPOT" && !userSelectedTabRef.current && positions.length > 0) {
      setTab("positions")
    }
  }, [productLine, positions.length])
  const [onlyCurrent, setOnlyCurrent] = useState(true)
  const [cancelingAll, setCancelingAll] = useState(false)
  const [closingAll, setClosingAll] = useState(false)
  const [closingKey, setClosingKey] = useState<string | null>(null)
  const [tpSlTarget, setTpSlTarget] = useState<PositionTpSlTarget | null>(null)
  const [marginTarget, setMarginTarget] = useState<PositionMarginTarget | null>(null)
  const [orderBracketTarget, setOrderBracketTarget] = useState<OrderBracketTarget | null>(null)
  const [orderBrackets, setOrderBrackets] = useState<Readonly<Record<string, OrderBracketRecord>>>(
    {},
  )
  const [bracketsNonce, setBracketsNonce] = useState(0)
  const [liquidations, setLiquidations] = useState<readonly UserLiquidationRecord[]>([])
  const seenLiquidationIdsRef = useRef<Set<string> | null>(null)
  const openOrderIdsSignature = props.orders.map((r) => field(r, "orderId")).join(",")
  useEffect(() => {
    if (!loggedIn || userId == null || productLine === "SPOT") {
      setOrderBrackets({})
      return
    }
    let cancelled = false
    void loadOrderBrackets(productLine)
      .then((list) => {
        if (cancelled) return
        const next: Record<string, OrderBracketRecord> = {}
        for (const item of list) {
          next[String(item.orderId)] = item
        }
        setOrderBrackets(next)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [loggedIn, userId, productLine, openOrderIdsSignature, bracketsNonce])
  const [history, setHistory] = useState<readonly Row[]>([])
  const [riskSnapshots, setRiskSnapshots] = useState<readonly Row[]>([])
  useEffect(() => {
    if (!loggedIn || userId == null) {
      setHistory([])
      return
    }
    let cancelled = false
    void loadOrderHistory("", productLine)
      .then((page) => {
        if (cancelled) return
        const rows = page.orders as unknown as readonly Row[]
        if (rows.length > 0) {
          setHistory((previous) => {
            const merged = mergeOrders(previous, rows)
            return JSON.stringify(merged) === JSON.stringify(previous) ? previous : merged
          })
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [loggedIn, userId, productLine, openOrderIdsSignature, tab])
  const positionVersion =
    positions
      .map((position) =>
        [
          position["instrumentId"],
          position["positionSide"],
          position["signedQuantitySteps"],
          position["entryPriceTicks"],
          position["positionMarginUnits"],
        ].join(":"),
      )
      .join("|") +
    ":" +
    (account?.rows("balance") ?? [])
      .map((balance) =>
        [balance["asset"], balance["availableUnits"], balance["lockedUnits"]].join(":"),
      )
      .join("|")
  useEffect(() => {
    if (
      productLine === "SPOT" ||
      tab !== "positions" ||
      !loggedIn ||
      userId == null ||
      positions.length === 0
    ) {
      setRiskSnapshots([])
      return
    }
    let current = true
    void loadPositionRisk(userId, productLine)
      .then((rows) => {
        if (current) setRiskSnapshots(rows)
      })
      .catch(() => {
        if (current) setRiskSnapshots([])
      })
    return () => {
      current = false
    }
  }, [tab, loggedIn, userId, productLine, positionVersion, positions.length])
  const lastOrderEvent = useRef<WsEnvelope | undefined>(undefined)
  useEffect(() => {
    const ownsEvent = (event: WsEnvelope) =>
      loggedIn &&
      userId != null &&
      event.channel === "orders" &&
      event.productLine === productLine &&
      String(event.userId) === String(userId)
    const latestOrder = events.find(ownsEvent)
    if (latestOrder === lastOrderEvent.current) return
    lastOrderEvent.current = latestOrder
    const orderEvents = events
      .filter(ownsEvent)
      .map((event) => event.data as Row)
      .filter((row) => field(row, "orderId") !== "")
      .reverse()
    if (orderEvents.length)
      setHistory((previous) => {
        const merged = mergeOrders(previous, orderEvents)
        return JSON.stringify(merged) === JSON.stringify(previous) ? previous : merged
      })
  }, [events, productLine, loggedIn, userId])
  useEffect(() => {
    if (!loggedIn || userId == null || productLine === "SPOT") {
      setLiquidations([])
      seenLiquidationIdsRef.current = null
      return
    }
    let cancelled = false
    void loadUserLiquidations(userId, productLine, 30)
      .then((rows) => {
        if (cancelled) return
        setLiquidations(rows)
        const ids = rows.map((r) => String(r.liquidationOrderId))
        if (seenLiquidationIdsRef.current === null) {
          seenLiquidationIdsRef.current = new Set(ids)
          return
        }
        const newlyLiquidated = rows.find(
          (r) => !seenLiquidationIdsRef.current?.has(String(r.liquidationOrderId)),
        )
        for (const id of ids) seenLiquidationIdsRef.current.add(id)
        if (newlyLiquidated) {
          const m =
            market?.instrumentId === newlyLiquidated.instrumentId
              ? market
              : markets.find((item) => item.instrumentId === newlyLiquidated.instrumentId)
          const sym = m?.symbol ?? newlyLiquidated.instrumentId
          const px = price(newlyLiquidated.takeoverPriceTicks, m, assetScales)
          onNotice(
            `【风控强平通知】${sym} 已因保证金不足被系统强制平仓（接管价 ${px}，非止盈止损触发），相关委托与 TP/SL 已自动撤销。`,
            true,
          )
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [loggedIn, userId, productLine, positionVersion, positions.length, tab])
  const liquidationOrderIds = new Set(liquidations.map((r) => String(r.orderId)))
  const currentInstrumentId = market?.instrumentId != null ? String(market.instrumentId) : ""
  const filter = (row: Row) => !onlyCurrent || field(row, "instrumentId") === currentInstrumentId
  const positionRows = positions.filter(filter),
    orderRows = orders.filter(filter),
    historyRows = history.filter(filter),
    orderTableRows = tab === "orders" ? orderRows : historyRows,
    liquidationRows = liquidations.filter(
      (r) => !onlyCurrent || String(r.instrumentId) === currentInstrumentId,
    )
  const marketFor = (instrumentId: string) =>
    market?.instrumentId === instrumentId
      ? market
      : markets.find((row) => row.instrumentId === instrumentId)
  return (
    <section className="trade-account-tables">
      <div className="account-table-toolbar">
        <div role="tablist" aria-label={t("Trading account")} className="account-tablist">
          {(
            [
              ...(productLine === "SPOT"
                ? []
                : ([["positions", t("Positions"), positionRows.length]] as const)),
              ["orders", t("Open orders"), orderRows.length],
              ["history", t("Recent order updates"), historyRows.length],
              ...(productLine === "SPOT"
                ? []
                : ([["liquidations", "强平记录", liquidationRows.length]] as const)),
            ] as const
          ).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className="account-tab"
              onClick={() => {
                userSelectedTabRef.current = true
                setTab(value)
              }}
            >
              <span className="account-tab-label">{label}</span>
              {count !== null ? (
                <span className={`account-tab-count${count > 0 ? " has-items" : ""}`}>{count}</span>
              ) : null}
            </button>
          ))}
        </div>
        <label>
          <input
            type="checkbox"
            checked={onlyCurrent}
            onChange={(event) => setOnlyCurrent(event.target.checked)}
          />
          {t("Current pair only")}
        </label>
        {tab === "positions" && productLine !== "SPOT" && loggedIn && userId != null ? (
          <button
            type="button"
            className="button button-negative"
            disabled={
              props.commandPending ||
              closingAll ||
              positionRows.length === 0 ||
              (onlyCurrent && !market?.instrumentId)
            }
            onClick={() => {
              if (onlyCurrent && !market?.instrumentId) return
              void confirm({
                title: t(
                  onlyCurrent
                    ? "Close all positions for the current pair?"
                    : "Close all positions for this product line?",
                ),
                content: (
                  <div className="close-all-summary">
                    {positionRows.slice(0, 6).map((pos) => {
                      const posInstrumentId = field(pos, "instrumentId")
                      const posSide = field(pos, "positionSide")
                      const posMode = field(pos, "marginMode")
                      const posMarket = marketFor(posInstrumentId)
                      const posLong = Number(pos["signedQuantitySteps"]) > 0
                      return (
                        <div
                          key={`${posInstrumentId}:${posSide}:${posMode}`}
                          className="close-all-item"
                        >
                          <div className="close-all-item-left">
                            <span
                              className={`position-side-pill ${posLong ? "is-long" : "is-short"}`}
                            >
                              {t(posLong ? "Long" : "Short")}
                            </span>
                            <b>{posMarket?.symbol ?? "-"}</b>
                            <span className="position-mode-pill">
                              {t(posMode === "ISOLATED" ? "Isolated" : "Cross")}
                            </span>
                          </div>
                          <span className="close-all-item-qty">
                            {quantity(pos["signedQuantitySteps"], posMarket, assetScales)}
                          </span>
                        </div>
                      )
                    })}
                    {positionRows.length > 6 ? (
                      <div className="close-all-more">+{positionRows.length - 6}</div>
                    ) : null}
                  </div>
                ),
                confirmLabel: t("Confirm"),
                danger: true,
              }).then((ok) => {
                if (!ok) return
                setClosingAll(true)
                void Promise.allSettled(
                  positionRows.map((pos) =>
                    closePosition(
                      {
                        userId,
                        clientOrderId: `web-close-${crypto.randomUUID()}`,
                        instrumentId: field(pos, "instrumentId"),
                        marginMode: field(pos, "marginMode") || "CROSS",
                        positionSide: field(pos, "positionSide") || "NET",
                      },
                      productLine,
                    ),
                  ),
                )
                  .then((results) => {
                    if (String(loadSession()?.user.userId ?? "") !== String(userId)) return
                    const failed = results.filter((r) => r.status === "rejected").length
                    const firstError = results.find(
                      (r): r is PromiseRejectedResult => r.status === "rejected",
                    )?.reason
                    onNotice(
                      failed > 0 && firstError instanceof Error
                        ? firstError.message
                        : t("Position close requested."),
                      failed > 0,
                    )
                  })
                  .finally(() => setClosingAll(false))
              })
            }}
          >
            {closingAll ? t("Closing all…") : t("Close all positions")}
          </button>
        ) : null}
        {tab === "orders" && loggedIn && userId != null ? (
          <button
            type="button"
            className="button button-negative"
            disabled={
              props.commandPending ||
              cancelingAll ||
              orderRows.length === 0 ||
              (onlyCurrent && !market?.instrumentId)
            }
            onClick={() => {
              if (onlyCurrent && !market?.instrumentId) return
              void confirm({
                title: t(
                  onlyCurrent
                    ? "Cancel all open orders for the current pair?"
                    : "Cancel all open orders for this product line?",
                ),
                confirmLabel: t("Confirm"),
                danger: true,
              }).then((ok) => {
                if (!ok) return
                setCancelingAll(true)
                void cancelOpenOrders(
                  {
                    userId,
                    instrumentId: onlyCurrent ? (market?.instrumentId ?? null) : null,
                    limit: 1000,
                  },
                  productLine,
                )
                  .then(
                    (result) => {
                      if (String(loadSession()?.user.userId ?? "") !== String(userId)) return
                      onNotice(
                        typeof result["message"] === "string"
                          ? result["message"]
                          : t("Batch cancellation requested."),
                        Number(result["failed"] ?? 0) > 0,
                      )
                    },
                    (reason) => {
                      if (String(loadSession()?.user.userId ?? "") === String(userId))
                        onNotice(
                          reason instanceof Error
                            ? reason.message
                            : t("Order service unavailable. Please retry later."),
                          true,
                        )
                    },
                  )
                  .finally(() => setCancelingAll(false))
              })
            }}
          >
            {cancelingAll ? t("Canceling…") : t("Cancel all open")}
          </button>
        ) : null}
      </div>
      {!loggedIn ? (
        <p className="account-table-empty">
          {t(
            productLine === "SPOT"
              ? "Log in to view account and orders."
              : "Log in to view orders and positions.",
          )}
        </p>
      ) : tab === "positions" ? (
        positionRows.length === 0 ? (
          <p className="account-table-empty">{t("No open positions.")}</p>
        ) : (
          <section
            className="table-wrap account-table-scroll"
            aria-label={t("Positions")}
            onWheel={handleHorizontalWheel}
          >
            <table className="data-table compact-trading-table positions-trading-table">
              <thead>
                <tr>
                  {[
                    "Symbol / Side",
                    "Quantity",
                    "Entry price",
                    "Mark price",
                    "Unrealized / Realized PnL",
                    "Pos / Maint. margin",
                    "Margin ratio / Risk",
                    "Liquidation price",
                    "TP/SL",
                    "Actions",
                  ].map((label) => (
                    <th
                      key={label}
                      className={label === "Actions" ? "trading-order-actions" : undefined}
                    >
                      {t(label)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {positionRows.map((position) => {
                  const instrumentId = field(position, "instrumentId"),
                    side = field(position, "positionSide"),
                    mode = field(position, "marginMode")
                  const m = marketFor(instrumentId),
                    settle = field(position, "marginAsset") || m?.settleAsset || m?.quoteAsset
                  const risk = account?.ready()
                    ? account
                        .rows("risk")
                        .find(
                          (row) =>
                            field(row, "instrumentId") === instrumentId &&
                            field(row, "positionSide") === side,
                        )
                    : undefined
                  const queriedRisk = riskSnapshots.find(
                    (row) =>
                      field(row, "instrumentId") === instrumentId &&
                      field(row, "positionSide") === side,
                  )
                  const leverage = account
                    ?.rows("leverage")
                    .find(
                      (row) =>
                        field(row, "instrumentId") === instrumentId &&
                        field(row, "marginMode") === mode,
                    )
                  const leveragePpm = leverage
                    ? Number(leverage["leveragePpm"])
                    : m?.instrumentId === props.market?.instrumentId && props.leverageSetting
                      ? props.leverageSetting.leveragePpm
                      : undefined
                  const leverageText =
                    leveragePpm && Number.isFinite(leveragePpm)
                      ? `${leveragePpm / 1_000_000}×`
                      : "-"
                  const mark = events.find(
                    (event) =>
                      event.channel === "mark" &&
                      event.instrumentId === instrumentId &&
                      event.productLine === productLine,
                  )?.data as Row | undefined
                  const markTicks =
                    mark?.["markPriceTicks"] ??
                    (mark?.["markPrice"] != null && m?.priceTickUnits && assetScales[m.quoteAsset]
                      ? String(
                          Math.round(
                            (Number(mark["markPrice"]) * Number(assetScales[m.quoteAsset])) /
                              Number(m.priceTickUnits),
                          ),
                        )
                      : undefined)
                  const livePnl =
                    markTicks == null || m?.productLine === "OPTION"
                      ? null
                      : positionValuation(position, {
                          ...m,
                          contractType: m?.productLine,
                          markPriceTicks: markTicks,
                          settleScaleUnits: assetScales[settle ?? ""],
                        })?.pnl
                  const positionMargin = marginAmount(
                    position["positionMarginUnits"],
                    settle,
                    assetScales,
                  )
                  const maintenanceMargin = marginAmount(
                    risk?.["maintenanceMarginUnits"],
                    settle,
                    assetScales,
                  )
                  const isLong = Number(position["signedQuantitySteps"]) > 0
                  const rawLiqTicks =
                    queriedRisk?.["liquidationPriceTicks"] ??
                    risk?.["liquidationPriceTicks"] ??
                    position["liquidationPriceTicks"]
                  const estimatedLiqTicks =
                    rawLiqTicks == null
                      ? estimateLiquidationPriceTicks(
                          position,
                          m,
                          account,
                          assetScales,
                          leveragePpm,
                        )
                      : null
                  const liqTicks = rawLiqTicks ?? estimatedLiqTicks
                  const liqDisplay = liqTicks != null ? price(liqTicks, m, assetScales) : "-"
                  const hasLiqPrice = liqDisplay !== "-" && liqDisplay !== "—"
                  const triggers = props.triggers.filter(
                    (row) => row.instrumentId === instrumentId && row.positionSide === side,
                  )
                  const pnlValue = Number(livePnl ?? risk?.["unrealizedPnlUnits"])
                  const hasPnl = Number.isFinite(pnlValue)
                  const pnlText = units(
                    livePnl?.toString() ?? risk?.["unrealizedPnlUnits"],
                    settle,
                    assetScales,
                  )
                  const realizedText = units(position["realizedPnlUnits"], settle, assetScales)
                  const qtyDisplay = quantity(position["signedQuantitySteps"], m, assetScales)
                  const entryDisplay = price(position["entryPriceTicks"], m, assetScales)
                  const markDisplay =
                    mark?.["markPrice"] == null
                      ? price(mark?.["markPriceTicks"], m, assetScales)
                      : formatPrice(
                          Number(mark["markPrice"]),
                          priceDecimalsForStep(
                            Number(m?.priceTickUnits) / Number(assetScales[m?.quoteAsset ?? ""]),
                            m?.pricePrecision,
                          ),
                        )
                  const pnlDisplay =
                    hasPnl && pnlValue > 0 && !pnlText.startsWith("+") ? `+${pnlText}` : pnlText
                  return (
                    <tr
                      key={`${instrumentId}:${side}:${mode}`}
                      className={isLong ? "position-row-long" : "position-row-short"}
                    >
                      <td className="position-symbol-cell">
                        <span
                          className={`position-side-bar ${isLong ? "is-long" : "is-short"}`}
                          aria-hidden="true"
                        />
                        <div className="position-symbol-content">
                          <div className="position-symbol-head">
                            <b>{m?.symbol ?? "-"}</b>
                            <span
                              className={`position-side-pill ${isLong ? "is-long" : "is-short"}`}
                            >
                              {t(isLong ? "Long" : "Short")}
                            </span>
                          </div>
                          <div className="position-badges">
                            <span
                              className="position-mode-pill"
                              title={t(
                                mode === "ISOLATED"
                                  ? "Isolated margin allocates fixed margin to this position; click Margin to adjust."
                                  : "Cross margin shares your available wallet balance across cross positions.",
                              )}
                            >
                              {t(mode === "ISOLATED" ? "Isolated" : "Cross")}
                            </span>
                            <span className="position-lev-pill">{leverageText}</span>
                          </div>
                        </div>
                      </td>
                      <td className="position-qty-cell">{qtyDisplay}</td>
                      <td className="position-num-cell">{entryDisplay}</td>
                      <td className="position-num-cell">{markDisplay}</td>
                      <td
                        className={`position-pnl-cell ${hasPnl ? (pnlValue >= 0 ? "positive" : "negative") : ""}`}
                      >
                        <span className="position-pnl-main">{pnlDisplay}</span>
                        <small>{realizedText}</small>
                      </td>
                      <td>
                        <span className="position-margin-amount" title={positionMargin}>
                          {positionMargin}
                        </span>
                        <small className="position-margin-amount" title={maintenanceMargin}>
                          {maintenanceMargin}
                        </small>
                      </td>
                      <td>
                        {risk?.["marginRatioPpm"] == null
                          ? "-"
                          : `${Number(risk["marginRatioPpm"]) / 10000}%`}
                        <small>{field(risk, "status") || t("Risk data pending")}</small>
                      </td>
                      <td
                        className={hasLiqPrice ? "position-liq-cell" : "position-muted-cell"}
                        title={t("Liquidation price")}
                      >
                        {hasLiqPrice ? liqDisplay : "-"}
                      </td>
                      <td
                        className={triggers.length ? "position-tpsl-cell" : "position-muted-cell"}
                      >
                        {loggedIn && userId != null && m && productLine !== "OPTION" ? (
                          (() => {
                            const tpList = triggers.filter((r) => r.triggerType === "TAKE_PROFIT")
                            const slList = triggers.filter((r) => r.triggerType === "STOP_LOSS")
                            const firstTp = tpList[0]
                            const firstSl = slList[0]
                            const tooltipLines: string[] = []
                            if (tpList.length) {
                              tooltipLines.push(
                                `TP (${tpList.length}): ${tpList.map((r) => price(r.triggerPriceTicks, m, assetScales)).join(" / ")}`,
                              )
                            }
                            if (slList.length) {
                              tooltipLines.push(
                                `SL (${slList.length}): ${slList.map((r) => price(r.triggerPriceTicks, m, assetScales)).join(" / ")}`,
                              )
                            }
                            return (
                              <button
                                type="button"
                                className={`position-tpsl-trigger${triggers.length ? " has-values" : ""}`}
                                title={
                                  tooltipLines.length
                                    ? tooltipLines.join("\n")
                                    : t("Take profit & stop loss (TP/SL)")
                                }
                                onClick={() => {
                                  const tickSize =
                                    m.priceTickUnits && assetScales[m.quoteAsset]
                                      ? Number(m.priceTickUnits) / Number(assetScales[m.quoteAsset])
                                      : 0
                                  const entryNum =
                                    tickSize > 0 && position["entryPriceTicks"] != null
                                      ? Number(position["entryPriceTicks"]) * tickSize
                                      : null
                                  const markNum =
                                    mark?.["markPrice"] != null
                                      ? Number(mark["markPrice"])
                                      : tickSize > 0 && markTicks != null
                                        ? Number(markTicks) * tickSize
                                        : null
                                  setTpSlTarget({
                                    instrumentId,
                                    symbol: m.symbol,
                                    isLong,
                                    marginMode: mode === "ISOLATED" ? "ISOLATED" : "CROSS",
                                    positionSide: side || "NET",
                                    leverageText,
                                    quantitySteps: String(position["signedQuantitySteps"] ?? "0"),
                                    quantityDisplay: qtyDisplay,
                                    entryPrice:
                                      entryNum != null && Number.isFinite(entryNum)
                                        ? entryNum
                                        : null,
                                    entryDisplay,
                                    markPrice:
                                      markNum != null && Number.isFinite(markNum) ? markNum : null,
                                    markDisplay,
                                    market: m,
                                    triggers,
                                  })
                                }}
                              >
                                {triggers.length ? (
                                  <div className="position-tpsl-list">
                                    {firstTp ? (
                                      <span className="tpsl-tag is-tp mono">
                                        <span>
                                          TP {price(firstTp.triggerPriceTicks, m, assetScales)}
                                        </span>
                                        {tpList.length > 1 ? (
                                          <span className="tpsl-count-badge is-tp">
                                            ×{tpList.length}
                                          </span>
                                        ) : null}
                                      </span>
                                    ) : null}
                                    {firstSl ? (
                                      <span className="tpsl-tag is-sl mono">
                                        <span>
                                          SL {price(firstSl.triggerPriceTicks, m, assetScales)}
                                        </span>
                                        {slList.length > 1 ? (
                                          <span className="tpsl-count-badge is-sl">
                                            ×{slList.length}
                                          </span>
                                        ) : null}
                                      </span>
                                    ) : null}
                                  </div>
                                ) : (
                                  <span className="position-tpsl-add">
                                    <Plus size={12} aria-hidden="true" />
                                    <span>TP/SL</span>
                                  </span>
                                )}
                                {triggers.length ? (
                                  <Pencil
                                    size={12}
                                    className="position-tpsl-edit-icon"
                                    aria-hidden="true"
                                  />
                                ) : null}
                              </button>
                            )
                          })()
                        ) : triggers.length ? (
                          <div className="position-tpsl-list">
                            {triggers.map((row) => (
                              <span
                                key={`${row.triggerType}:${row.triggerPriceTicks}`}
                                className={
                                  row.triggerType === "TAKE_PROFIT"
                                    ? "tpsl-tag is-tp"
                                    : "tpsl-tag is-sl"
                                }
                              >
                                {row.triggerType === "TAKE_PROFIT" ? "TP" : "SL"}{" "}
                                {price(row.triggerPriceTicks, m, assetScales)}
                              </span>
                            ))}
                          </div>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="trading-order-actions">
                        {loggedIn && userId != null ? (
                          <div className="trading-actions-group">
                            {productLine !== "SPOT" &&
                            productLine !== "OPTION" &&
                            mode === "ISOLATED" ? (
                              <button
                                type="button"
                                className="compact-margin-btn"
                                title={t("Adjust margin")}
                                onClick={() => {
                                  const settleCode = settle || "USDT"
                                  const balRow = account
                                    ?.rows("balance")
                                    .find((b) => String(b["asset"] ?? "") === settleCode)
                                  const availUnits = String(balRow?.["availableUnits"] ?? "0")
                                  setMarginTarget({
                                    instrumentId,
                                    symbol: m?.symbol ?? instrumentId,
                                    isLong,
                                    marginMode: "ISOLATED",
                                    positionSide: side || "NET",
                                    settleAsset: settleCode,
                                    assetScale: assetScales[settleCode],
                                    currentMarginUnits: String(
                                      position["positionMarginUnits"] ?? "0",
                                    ),
                                    currentMarginDisplay: positionMargin,
                                    availableUnits: availUnits,
                                    availableDisplay: units(availUnits, settleCode, assetScales),
                                  })
                                }}
                              >
                                {t("Margin")}
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="compact-close"
                              disabled={
                                !!props.commandPending ||
                                closingAll ||
                                closingKey === `${instrumentId}:${side}:${mode}`
                              }
                              onClick={() => {
                                const key = `${instrumentId}:${side}:${mode}`
                                void confirm({
                                  title: t("Close this position at market?"),
                                  content: (
                                    <div className="close-position-card">
                                      <div className="close-position-header">
                                        <span
                                          className={`close-position-bar ${isLong ? "is-long" : "is-short"}`}
                                          aria-hidden="true"
                                        />
                                        <div className="close-position-title">
                                          <b>{m?.symbol ?? "-"}</b>
                                          <span
                                            className={`position-side-pill ${isLong ? "is-long" : "is-short"}`}
                                          >
                                            {t(isLong ? "Long" : "Short")}
                                          </span>
                                        </div>
                                        <div className="position-badges">
                                          <span className="position-mode-pill">
                                            {t(mode === "ISOLATED" ? "Isolated" : "Cross")}
                                          </span>
                                          <span className="position-lev-pill">{leverageText}</span>
                                        </div>
                                      </div>
                                      <dl className="close-position-grid">
                                        <div className="close-position-metric">
                                          <dt>{t("Quantity")}</dt>
                                          <dd>{qtyDisplay}</dd>
                                        </div>
                                        <div className="close-position-metric">
                                          <dt>{t("Unrealized PnL")}</dt>
                                          <dd
                                            className={
                                              hasPnl
                                                ? pnlValue >= 0
                                                  ? "positive"
                                                  : "negative"
                                                : undefined
                                            }
                                          >
                                            {pnlDisplay}
                                          </dd>
                                        </div>
                                        <div className="close-position-metric">
                                          <dt>{t("Entry price")}</dt>
                                          <dd>{entryDisplay}</dd>
                                        </div>
                                        <div className="close-position-metric">
                                          <dt>{t("Mark price")}</dt>
                                          <dd>{markDisplay}</dd>
                                        </div>
                                        <div className="close-position-metric">
                                          <dt>{t("Liquidation price")}</dt>
                                          <dd
                                            className={
                                              hasLiqPrice
                                                ? "position-liq-cell"
                                                : "position-muted-cell"
                                            }
                                          >
                                            {hasLiqPrice ? liqDisplay : "-"}
                                          </dd>
                                        </div>
                                        <div className="close-position-metric">
                                          <dt>{t("Position margin")}</dt>
                                          <dd>{positionMargin}</dd>
                                        </div>
                                      </dl>
                                    </div>
                                  ),
                                  confirmLabel: t("Close position"),
                                  danger: true,
                                }).then((ok) => {
                                  if (!ok) return
                                  setClosingKey(key)
                                  void closePosition(
                                    {
                                      userId,
                                      clientOrderId: `web-close-${crypto.randomUUID()}`,
                                      instrumentId,
                                      marginMode: mode || "CROSS",
                                      positionSide: side || "NET",
                                    },
                                    productLine,
                                  )
                                    .then(() => {
                                      if (
                                        String(loadSession()?.user.userId ?? "") !== String(userId)
                                      )
                                        return
                                      onNotice(t("Position close requested."), false)
                                    })
                                    .catch((reason) => {
                                      if (
                                        String(loadSession()?.user.userId ?? "") !== String(userId)
                                      )
                                        return
                                      onNotice(
                                        reason instanceof Error ? reason.message : String(reason),
                                        true,
                                      )
                                    })
                                    .finally(() =>
                                      setClosingKey((prev) => (prev === key ? null : prev)),
                                    )
                                })
                              }}
                            >
                              {t(
                                closingKey === `${instrumentId}:${side}:${mode}`
                                  ? "Closing all…"
                                  : "Close position",
                              )}
                            </button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
        )
      ) : tab === "liquidations" ? (
        <div className="table-wrap account-table-scroll" onWheel={handleHorizontalWheel}>
          <div className="liquidation-clarity-banner">
            <strong>风控强平与止盈止损区分说明：</strong>
            此处记录均为保证金不足由风控系统触发的强制平仓（非止盈止损触发）；强平归零后，该仓位关联的未成交委托与
            TP/SL 触发单已由系统自动撤销。
          </div>
          {liquidationRows.length === 0 ? (
            <p className="account-table-empty">{t("No liquidations.")}</p>
          ) : (
            <table className="data-table compact-trading-table">
              <thead>
                <tr>
                  <th>{t("Symbol")}</th>
                  <th>强平时间</th>
                  <th>{t("Side / Margin")}</th>
                  <th>强平数量</th>
                  <th>强平接管价</th>
                  <th>强平手续费</th>
                  <th>平仓来源</th>
                  <th>{t("Status")}</th>
                </tr>
              </thead>
              <tbody>
                {liquidationRows.map((liq) => {
                  const m = marketFor(liq.instrumentId)
                  const isLongLiq = liq.side === "SELL"
                  const createdLabel = liq.createdAt
                    ? new Date(liq.createdAt).toLocaleString(undefined, {
                        month: "2-digit",
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                        hour12: false,
                      })
                    : "—"
                  return (
                    <tr key={String(liq.liquidationOrderId)}>
                      <td>
                        <b>{m?.symbol ?? liq.instrumentId}</b>
                        <small className="mono">#{String(liq.liquidationOrderId)}</small>
                      </td>
                      <td className="mono">{createdLabel}</td>
                      <td className={isLongLiq ? "positive" : "negative"}>
                        {isLongLiq ? "平多 (强平)" : "平空 (强平)"}
                        <small>
                          {liq.marginMode} · {liq.positionSide}
                        </small>
                      </td>
                      <td className="mono">{quantity(liq.quantitySteps, m, assetScales)}</td>
                      <td className="mono">{price(liq.takeoverPriceTicks, m, assetScales)}</td>
                      <td className="mono">
                        {units(
                          liq.liquidationFeeUnits,
                          m?.settleAsset ?? m?.quoteAsset ?? "USDT",
                          assetScales,
                        )}
                      </td>
                      <td>
                        <span className="order-origin-badge is-liq">风控强平</span>
                        {liq.reason ? <small>{liq.reason}</small> : null}
                      </td>
                      <td>
                        <b>{liq.status}</b>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      ) : orderTableRows.length === 0 ? (
        <p className="account-table-empty">{t("No orders.")}</p>
      ) : (
        <div className="table-wrap account-table-scroll" onWheel={handleHorizontalWheel}>
          <table
            className={`data-table compact-trading-table${productLine === "SPOT" ? " spot-trading-table" : ""}`}
          >
            <thead>
              <tr>
                {[
                  "Symbol / Type",
                  "Order time",
                  productLine === "SPOT" ? "Side" : "Side / Margin",
                  "Average / Order price",
                  "Filled / Order quantity",
                  "Remaining / Progress",
                  "Filled / Order value",
                  productLine === "SPOT" ? "Quote asset" : "Settlement asset",
                  productLine === "SPOT" ? "Post only" : "Reduce only / Post only",
                  ...(productLine !== "SPOT" ? ["TP/SL"] : []),
                  "Fee / Time in force",
                  "Status",
                  "Actions",
                ].map((label) => (
                  <th
                    key={label}
                    className={label === "Actions" ? "trading-order-actions" : undefined}
                  >
                    {t(label)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {orderTableRows.map((row) => {
                const orderIdStr = field(row, "orderId")
                return (
                  <TradingOrderRow
                    key={orderIdStr}
                    row={row}
                    market={marketFor(field(row, "instrumentId"))}
                    scales={assetScales}
                    productLine={productLine}
                    bracket={orderBrackets[orderIdStr] ?? null}
                    isLiquidationOrder={liquidationOrderIds.has(orderIdStr)}
                    onEditBracket={
                      loggedIn && userId != null && productLine !== "SPOT"
                        ? (target) => setOrderBracketTarget(target)
                        : undefined
                    }
                    onConfirmCancel={(description) =>
                      confirm({
                        title: t("Cancel this order?"),
                        description,
                        confirmLabel: t("Confirm"),
                        danger: true,
                      })
                    }
                    commandPending={props.commandPending ?? false}
                    onNotice={onNotice}
                  />
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {dialog}
      {tpSlTarget && userId != null ? (
        <PositionTpSlModal
          target={tpSlTarget}
          productLine={productLine}
          userId={userId}
          assetScales={assetScales}
          onClose={() => setTpSlTarget(null)}
          onNotice={onNotice}
        />
      ) : null}
      {marginTarget && userId != null ? (
        <PositionMarginModal
          target={marginTarget}
          productLine={productLine}
          userId={userId}
          onClose={() => setMarginTarget(null)}
          onRefresh={props.onRefresh}
          onNotice={onNotice}
        />
      ) : null}
      {orderBracketTarget && userId != null ? (
        <OrderBracketModal
          target={orderBracketTarget}
          productLine={productLine}
          assetScales={assetScales}
          onClose={() => setOrderBracketTarget(null)}
          onSaved={() => setBracketsNonce((n) => n + 1)}
          onNotice={(msg, failed) => onNotice(msg, Boolean(failed))}
        />
      ) : null}
    </section>
  )
}
function TradingOrderRow({
  row,
  market,
  scales,
  productLine,
  bracket,
  isLiquidationOrder,
  onEditBracket,
  onConfirmCancel,
  onNotice,
  commandPending,
}: {
  readonly row: Row
  readonly market: Market | undefined
  readonly scales: Props["assetScales"]
  readonly productLine: ProductLine
  readonly bracket: OrderBracketRecord | null
  readonly isLiquidationOrder?: boolean
  readonly onEditBracket?: ((target: OrderBracketTarget) => void) | undefined
  readonly onConfirmCancel?: ((description: string) => Promise<boolean>) | undefined
  readonly onNotice: Props["onNotice"]
  readonly commandPending?: boolean
}) {
  const [canceling, setCanceling] = useState(false)
  const status = orderStatus(row),
    id = field(row, "orderId"),
    clientOrderId = field(row, "clientOrderId"),
    createdText = timestamp(row, "created"),
    updatedText = timestamp(row, "updated")
  const open = ["ACCEPTED", "PARTIALLY_FILLED", "PENDING_RESERVE"].includes(status)
  const originTag =
    isLiquidationOrder || clientOrderId.startsWith("liq-")
      ? { label: "风控强平", cls: "is-liq" }
      : clientOrderId.startsWith("tp-") || clientOrderId.startsWith("web-tp-")
        ? { label: "止盈触发", cls: "is-tp" }
        : clientOrderId.startsWith("sl-") || clientOrderId.startsWith("web-trigger-")
          ? { label: "止损触发", cls: "is-sl" }
          : clientOrderId.startsWith("grid-")
            ? { label: "网格委托", cls: "is-grid" }
            : null
  return (
    <tr>
      <td>
        <b>{market?.symbol ?? "—"}</b>
        <small>
          {field(row, "orderType")}
          {originTag ? (
            <span className={`order-origin-badge ${originTag.cls}`}>{originTag.label}</span>
          ) : null}
        </small>
      </td>
      <td>
        <span>{createdText}</span>
        {updatedText !== "—" && updatedText !== createdText ? (
          <small title={t("Last updated")}>{updatedText}</small>
        ) : null}
      </td>
      <td className={row["side"] === "BUY" ? "positive" : "negative"}>
        {t(row["side"] === "BUY" ? "Buy" : "Sell")}
        {productLine !== "SPOT" ? (
          <small>
            {field(row, "marginMode")} · {field(row, "positionSide")}
          </small>
        ) : null}
      </td>
      <td>
        <span title={t("Average execution price is shown when supplied by the order service.")}>
          {price(row["averagePriceTicks"], market, scales)}
        </span>
        <small>
          {row["orderType"] === "MARKET" ? t("Market") : price(row["priceTicks"], market, scales)}
        </small>
      </td>
      <td>
        {quantity(row["executedQuantitySteps"], market, scales)}
        <small>{quantity(row["quantitySteps"], market, scales)}</small>
      </td>
      <td>
        {quantity(row["remainingQuantitySteps"], market, scales)}
        <small>{fillProgress(row)}</small>
      </td>
      <td>
        {filledValue(row, market, scales)}
        <small>{valueAtLimit(row, market, scales)}</small>
      </td>
      <td>
        {market?.productLine === "SPOT"
          ? market.quoteAsset
          : (market?.settleAsset ?? market?.quoteAsset ?? "—")}
      </td>
      <td>
        {productLine === "SPOT" ? (
          t(row["postOnly"] ? "Yes" : "No")
        ) : (
          <>
            {t(row["reduceOnly"] ? "Yes" : "No")}
            <small>{t(row["postOnly"] ? "Yes" : "No")}</small>
          </>
        )}
      </td>
      {productLine !== "SPOT" ? (
        <td className={bracket ? "position-tpsl-cell" : "position-muted-cell"}>
          {open && !row["reduceOnly"] && market && onEditBracket ? (
            <button
              type="button"
              className={`position-tpsl-trigger${bracket ? " has-values" : ""}`}
              title={t("Take profit & stop loss (TP/SL)")}
              onClick={() => {
                const tickSize =
                  market.priceTickUnits && scales[market.quoteAsset]
                    ? Number(market.priceTickUnits) / Number(scales[market.quoteAsset])
                    : 0
                const orderNum =
                  tickSize > 0 && row["priceTicks"] != null
                    ? Number(row["priceTicks"]) * tickSize
                    : null
                onEditBracket({
                  orderId: id,
                  symbol: market.symbol,
                  side: row["side"] === "BUY" ? "BUY" : "SELL",
                  orderPriceDisplay:
                    row["orderType"] === "MARKET"
                      ? t("Market")
                      : price(row["priceTicks"], market, scales),
                  orderPriceNum: orderNum != null && Number.isFinite(orderNum) ? orderNum : null,
                  quantityDisplay: quantity(row["quantitySteps"], market, scales),
                  market,
                  bracket,
                })
              }}
            >
              {bracket ? (
                <div className="position-tpsl-list">
                  {Number(bracket.takeProfitPriceTicks) > 0 ? (
                    <span className="tpsl-tag is-tp mono">
                      TP {price(bracket.takeProfitPriceTicks, market, scales)}
                    </span>
                  ) : null}
                  {Number(bracket.stopLossPriceTicks) > 0 ? (
                    <span className="tpsl-tag is-sl mono">
                      SL {price(bracket.stopLossPriceTicks, market, scales)}
                    </span>
                  ) : null}
                </div>
              ) : (
                <span className="position-tpsl-add">
                  <Plus size={12} aria-hidden="true" />
                  <span>TP/SL</span>
                </span>
              )}
              {bracket ? (
                <Pencil size={12} className="position-tpsl-edit-icon" aria-hidden="true" />
              ) : null}
            </button>
          ) : (
            "-"
          )}
        </td>
      ) : null}
      <td>
        {units(
          row["cumulativeFeeUnits"],
          market?.productLine === "SPOT"
            ? market.quoteAsset
            : (market?.settleAsset ?? market?.quoteAsset),
          scales,
        )}
        <small>{field(row, "timeInForce")}</small>
      </td>
      <td>
        <b>{t(statusLabels[status] ?? status)}</b>
      </td>
      <td className="trading-order-actions">
        {open ? (
          <div className="trading-actions-group">
            {productLine === "SPOT" && (
              <SpotAmendOrderButton
                row={row}
                market={market}
                scales={scales}
                disabled={!!commandPending || canceling}
                onNotice={onNotice}
              />
            )}
            <button
              className="compact-cancel"
              type="button"
              disabled={commandPending || canceling}
              onClick={() => {
                const summary = [
                  market?.symbol ?? field(row, "instrumentId"),
                  t(row["side"] === "BUY" ? "Buy" : "Sell"),
                  row["orderType"] === "MARKET"
                    ? t("Market")
                    : price(row["priceTicks"], market, scales),
                  quantity(row["remainingQuantitySteps"], market, scales),
                ]
                  .filter(Boolean)
                  .join(" · ")
                const proceed = onConfirmCancel ? onConfirmCancel(summary) : Promise.resolve(true)
                void proceed.then((ok) => {
                  if (!ok) return
                  setCanceling(true)
                  void cancelOrder(field(row, "instrumentId"), id, productLine)
                    .then(() => onNotice(t("Cancellation requested."), false))
                    .catch((reason) =>
                      onNotice(reason instanceof Error ? reason.message : String(reason), true),
                    )
                    .finally(() => setCanceling(false))
                })
              }}
            >
              {t(canceling ? "Canceling" : "Cancel")}
            </button>
          </div>
        ) : null}
      </td>
    </tr>
  )
}
