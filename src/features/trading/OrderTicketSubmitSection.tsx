import type { AuthSession } from "../../api/types"
import { Button } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import type { PendingOrderCommand } from "../../state/pendingOrders"
import { type Market, type OrderType, PRODUCT_LINES, type ProductLine } from "../../types/domain"
import { canSubmitTradingOrder, canSubmitTriggerOrder } from "./tradingAvailability"

type Props = Readonly<{
  session: AuthSession | null
  productLine: ProductLine
  current: Market | null
  orderType: OrderType
  ticketAction: "OPEN" | "CLOSE"
  optionProduct: boolean
  closingTicket: boolean
  triggerCloseSide: "BUY" | "SELL" | null | undefined
  side: "BUY" | "SELL"
  protectionMode: "SINGLE" | "OCO"
  triggerType: "TAKE_PROFIT" | "STOP_LOSS"
  accountReady: boolean
  pendingForUser: boolean
  pendingCommand: PendingOrderCommand | null
  submitState: "idle" | "loading" | "success" | "error"
  onCheckPendingCommand: () => void
  onSubmit: (orderSide: "BUY" | "SELL") => void
}>

export function OrderTicketSubmitSection({
  session,
  productLine,
  current,
  orderType,
  ticketAction,
  optionProduct,
  closingTicket,
  triggerCloseSide,
  side,
  protectionMode,
  triggerType,
  accountReady,
  pendingForUser,
  pendingCommand,
  submitState,
  onCheckPendingCommand,
  onSubmit,
}: Props) {
  return (
    <>
      {pendingForUser && (
        <div role="status" className="ticket-pending-recovery-float">
          <p>
            {t(
              pendingCommand?.cancelPlan
                ? "Cancellation results are pending. Check and continue the original request."
                : "Order result is pending. Do not submit it again.",
            )}
          </p>
          <Button
            tone="outline"
            loading={submitState === "loading"}
            onClick={onCheckPendingCommand}
          >
            {t(
              pendingCommand?.cancelPlan
                ? "Check and continue cancellations"
                : pendingCommand?.amendRequestId
                  ? "Check amendment result"
                  : pendingCommand?.cancelOrderId || pendingCommand?.cancelTriggerOrderId
                    ? "Check cancellation result"
                    : "Check order result",
            )}
          </Button>
        </div>
      )}
      {!session ? (
        <a className="ticket-sign-in" href="/auth/login">
          {t("Log in to trade")}
        </a>
      ) : productLine !== PRODUCT_LINES.spot && orderType !== "STOP" ? (
        <div className="ticket-order-actions">
          <Button
            tone="positive"
            loading={submitState === "loading"}
            disabled={
              !accountReady ||
              pendingForUser ||
              !canSubmitTradingOrder(current, closingTicket) ||
              (closingTicket && triggerCloseSide !== "BUY")
            }
            onClick={() => onSubmit("BUY")}
          >
            {t(
              optionProduct
                ? ticketAction === "OPEN"
                  ? "Buy option"
                  : "Buy to close"
                : ticketAction === "OPEN"
                  ? "Open long"
                  : "Close short",
            )}
          </Button>
          <Button
            tone="negative"
            loading={submitState === "loading"}
            disabled={
              !accountReady ||
              pendingForUser ||
              !canSubmitTradingOrder(current, closingTicket) ||
              (closingTicket && triggerCloseSide !== "SELL")
            }
            onClick={() => onSubmit("SELL")}
          >
            {t(
              optionProduct
                ? ticketAction === "OPEN"
                  ? "Sell option"
                  : "Sell to close"
                : ticketAction === "OPEN"
                  ? "Open short"
                  : "Close long",
            )}
          </Button>
        </div>
      ) : (
        <Button
          tone={side === "BUY" ? "positive" : "negative"}
          loading={submitState === "loading"}
          disabled={
            !accountReady ||
            pendingForUser ||
            !(orderType === "STOP"
              ? canSubmitTriggerOrder(current)
              : canSubmitTradingOrder(current, false))
          }
          onClick={() => onSubmit(orderType === "STOP" ? (triggerCloseSide ?? side) : side)}
        >
          {orderType === "STOP"
            ? `${protectionMode === "OCO" ? t("Set TP/SL pair") : triggerType === "STOP_LOSS" ? t("Set stop loss") : t("Set take profit")}（${side === "SELL" ? t("Sell to close") : t("Buy to close")}）`
            : `${side === "BUY" ? t("Buy") : t("Sell")} ${productLine === PRODUCT_LINES.spot ? (current?.baseAsset ?? t("Asset")) : t("Contracts")}`}
        </Button>
      )}
      <a className="route-link ticket-login" href={session ? "/orders" : "/auth/register"}>
        {session ? t("Manage orders") : t("Create an account")}
      </a>
    </>
  )
}
