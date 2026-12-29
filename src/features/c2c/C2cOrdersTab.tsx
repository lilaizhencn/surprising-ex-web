import type { Dispatch, MutableRefObject, SetStateAction } from "react"
import { type C2cTradingOrder, c2cDecimal } from "../../api/c2cTrading"
import { Badge, EmptyStateGlyph } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { c2cStatusLabel } from "./C2cOrderPanel"

export type C2cOrderScope = "ONGOING" | "ENDED" | "APPEALED"

export function C2cOrdersTab({
  owner,
  orders,
  orderScope,
  setOrderScope,
  orderMore,
  orderOffset,
  loading,
  orderTrigger,
  setOrder,
  setOrders,
  setReadReady,
  setOrderOffset,
}: {
  owner: string
  orders: C2cTradingOrder[]
  orderScope: C2cOrderScope
  setOrderScope: (scope: C2cOrderScope) => void
  orderMore: boolean
  orderOffset: number
  loading: boolean
  orderTrigger: MutableRefObject<HTMLButtonElement | null>
  setOrder: (id: string) => void
  setOrders: (orders: C2cTradingOrder[]) => void
  setReadReady: Dispatch<SetStateAction<Record<string, boolean>>>
  setOrderOffset: Dispatch<SetStateAction<number>>
}) {
  return (
    <>
      <div className="c2c-badge-filters c2c-order-tabs" role="tablist" aria-label={t("订单分类")}>
        {(
          [
            ["ONGOING", "实时订单"],
            ["ENDED", "已结束"],
            ["APPEALED", "争议单"],
          ] as const
        ).map(([key, label]) => (
          <button
            type="button"
            role="tab"
            key={key}
            className={`c2c-filter-pill ${orderScope === key ? "active" : ""}`}
            aria-selected={orderScope === key}
            onClick={() => {
              if (orderScope === key) return
              setOrders([])
              setOrderOffset(0)
              setReadReady((value) => ({ ...value, orders: false }))
              setOrderScope(key)
            }}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <div className="c2c-offers">
        {loading && orders.length === 0 ? (
          [0, 1, 2].map((slot) => (
            <div key={slot} className="c2c-panel c2c-skeleton-card" aria-hidden="true">
              <span className="skeleton c2c-skel-line w-40" />
              <span className="skeleton c2c-skel-line w-70" />
              <span className="skeleton c2c-skel-line w-55" />
            </div>
          ))
        ) : orders.length === 0 ? (
          <div className="c2c-offers-empty" role="status" aria-label={t("我的订单")}>
            <EmptyStateGlyph />
          </div>
        ) : (
          orders.map((row) => {
            const isBuy = row.buyerUserId === owner
            return (
              <button
                type="button"
                className="c2c-panel c2c-order-card"
                key={row.orderId}
                onClick={(event) => {
                  orderTrigger.current = event.currentTarget
                  setOrder(row.orderId)
                }}
              >
                <div className="c2c-order-card-head">
                  <span className={`c2c-order-side ${isBuy ? "buy" : "sell"}`}>
                    {isBuy ? t("购买") : t("出售")} {row.market.asset}
                  </span>
                  <Badge
                    tone={
                      row.status === "COMPLETED"
                        ? "positive"
                        : row.status === "APPEALED"
                          ? "negative"
                          : "info"
                    }
                  >
                    {c2cStatusLabel(row.status, row.status)}
                  </Badge>
                </div>
                <strong className="c2c-order-card-amount mono">
                  {c2cDecimal(row.fiatAmount)} {row.market.fiat}
                </strong>
                <div className="c2c-order-card-foot mono">
                  <span>
                    {row.quantity} {row.market.asset}
                  </span>
                  <small>{row.orderId.slice(-10)}</small>
                </div>
              </button>
            )
          })
        )}
      </div>
      {(orderMore || orderOffset > 0) && (
        <nav className="c2c-action-row" aria-label={t("订单分页")}>
          <button
            type="button"
            disabled={loading || orderOffset === 0}
            onClick={() => {
              setOrders([])
              setReadReady((value) => ({ ...value, orders: false }))
              setOrderOffset((value) => Math.max(0, value - 30))
            }}
          >
            {t("上一页")}
          </button>
          <span>
            {t("第 ")}
            {orderOffset / 30 + 1} {t(" 页")}
          </span>
          <button
            type="button"
            disabled={loading || !orderMore}
            onClick={() => {
              setOrders([])
              setReadReady((value) => ({ ...value, orders: false }))
              setOrderOffset((value) => value + 30)
            }}
          >
            {t("下一页")}
          </button>
        </nav>
      )}
    </>
  )
}
