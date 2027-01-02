import { CheckCircle2 } from "lucide-react"
import type { Dispatch, MutableRefObject, SetStateAction } from "react"
import type { C2cTradingOrder } from "../../api/c2cTrading"
import { Badge, EmptyStateGlyph } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { c2cStatusLabel, formatC2cFiat, formatC2cQty } from "./C2cOrderPanel"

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
  onQuickConfirmReceived,
  busy = false,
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
  onQuickConfirmReceived?: (orderId: string) => void
  busy?: boolean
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
      <div className="c2c-table-wrap">
        <table className="data-table c2c-orders-table">
          <thead>
            <tr>
              <th>{t("订单号")}</th>
              <th>{t("方向 / 币种")}</th>
              <th>{t("单价")}</th>
              <th>{t("数量")}</th>
              <th>{t("法币金额")}</th>
              <th>{t("状态")}</th>
              <th className="c2c-col-action">{t("操作")}</th>
            </tr>
          </thead>
          <tbody>
            {loading && orders.length === 0 ? (
              <tr>
                <td colSpan={7} className="table-empty-cell">
                  <span className="c2c-muted">{t("加载中…")}</span>
                </td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={7} className="table-empty-cell">
                  <div className="c2c-offers-empty" role="status" aria-label={t("我的订单")}>
                    <EmptyStateGlyph />
                  </div>
                </td>
              </tr>
            ) : (
              orders.map((row) => {
                const isBuy = row.buyerUserId === owner
                return (
                  <tr key={row.orderId}>
                    <td className="mono">{row.orderId.slice(-10)}</td>
                    <td>
                      <span className={`c2c-order-side ${isBuy ? "buy" : "sell"}`}>
                        {isBuy ? t("购买") : t("出售")} {row.market.asset}
                      </span>
                    </td>
                    <td className="mono">
                      {formatC2cFiat(row.price)} {row.market.fiat}
                    </td>
                    <td className="mono">
                      {formatC2cQty(row.quantity)} {row.market.asset}
                    </td>
                    <td className="mono">
                      <strong>
                        {formatC2cFiat(row.fiatAmount)} {row.market.fiat}
                      </strong>
                    </td>
                    <td>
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
                    </td>
                    <td className="c2c-col-action">
                      <div className="c2c-order-row-actions">
                        {isBuy && row.status === "PAYMENT_PENDING" && (
                          <button
                            type="button"
                            className="c2c-order-quick-btn"
                            onClick={(event) => {
                              orderTrigger.current = event.currentTarget
                              setOrder(row.orderId)
                            }}
                          >
                            {t("我已付款")}
                          </button>
                        )}
                        {!isBuy && row.status === "PAID" && (
                          <button
                            type="button"
                            className="c2c-order-quick-btn"
                            onClick={(event) => {
                              orderTrigger.current = event.currentTarget
                              setOrder(row.orderId)
                            }}
                          >
                            {t("我已收到钱，放币")}
                          </button>
                        )}
                        {isBuy &&
                          (row.status === "RELEASE_PENDING" || row.status === "COMPLETED") &&
                          (row.buyerConfirmedReceipt ? (
                            <span className="c2c-confirmed-pill">
                              <CheckCircle2 size={13} aria-hidden="true" />
                              {t("已确认收币")}
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="c2c-order-quick-btn"
                              disabled={busy}
                              onClick={() => onQuickConfirmReceived?.(row.orderId)}
                            >
                              {t("我已收到")}
                            </button>
                          ))}
                        <button
                          type="button"
                          className="c2c-order-detail-btn"
                          onClick={(event) => {
                            orderTrigger.current = event.currentTarget
                            setOrder(row.orderId)
                          }}
                        >
                          {t("查看详情")}
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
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
