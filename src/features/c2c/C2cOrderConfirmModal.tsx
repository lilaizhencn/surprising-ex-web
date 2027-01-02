import { AlertTriangle, ShieldAlert } from "lucide-react"
import { useEffect, useState } from "react"
import { c2cDecimal } from "../../api/c2cTrading"
import { Button } from "../../components/ui/Primitives"
import { StandardDialog } from "../../components/ui/StandardDialog"
import { t } from "../../i18n"
import { c2cPaymentMethodLabel } from "./C2cOrderPanel"

export type C2cConfirmAction = "paid" | "release" | "cancel" | "appeal"

export type C2cConfirmOrderSummary = Readonly<{
  orderId: string
  fiatAmount: string
  fiat: string
  quantity: string
  asset: string
  payment?: {
    holderName: string
    accountNumber: string
    bankName?: string | null | undefined
    methodCode: string
  } | null
}>

export function C2cOrderConfirmModal({
  open,
  action,
  order,
  reason,
  loading = false,
  onConfirm,
  onCancel,
}: {
  readonly open: boolean
  readonly action: C2cConfirmAction | null
  readonly order: C2cConfirmOrderSummary | null
  readonly reason?: string
  readonly loading?: boolean
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    if (open) setChecked(false)
  }, [open, action, order?.orderId])

  if (!open || !action || !order) return null

  const isDanger = action === "cancel" || action === "appeal"
  const requireCheck = action === "paid"

  const meta: Record<
    C2cConfirmAction,
    { title: string; warning: string; confirmLabel: string; checkLabel?: string }
  > = {
    paid: {
      title: t("确认已完成付款"),
      warning: t(
        "请务必确认已通过本人实名账户完成站外转账，切勿在未付款时点击确认；虚假标记付款将导致账号受限。",
      ),
      confirmLabel: t("确认已付款，通知卖家"),
      checkLabel: t("我已核对收款信息，并确认实际完成转账"),
    },
    release: {
      title: t("确认已收款并放币"),
      warning: t(
        "放币后数字资产将立即划转且不可撤销！请务必登录收款账户核实资金实际到账，切勿轻信聊天截图。",
      ),
      confirmLabel: t("确认放币"),
    },
    cancel: {
      title: t("确认取消订单"),
      warning: t("如您已完成转账，请绝对不要取消订单！取消后订单立即关闭，托管资产将退回卖方。"),
      confirmLabel: t("确认取消"),
    },
    appeal: {
      title: t("确认提交订单申诉"),
      warning: t("提交申诉后订单将进入仲裁冻结状态，平台客服将介入核验双方转账凭证与聊天记录。"),
      confirmLabel: t("提交申诉"),
    },
  }

  const current = meta[action]

  return (
    <StandardDialog title={current.title} onClose={onCancel} closeOnBackdrop>
      <div className="c2c-confirm-body">
        <div className={`c2c-confirm-alert ${isDanger ? "is-danger" : "is-warn"}`} role="alert">
          {isDanger ? (
            <ShieldAlert size={16} aria-hidden="true" />
          ) : (
            <AlertTriangle size={16} aria-hidden="true" />
          )}
          <p>{current.warning}</p>
        </div>

        <dl className="c2c-confirm-summary">
          <div className="is-amount">
            <dt>{t("交易金额")}</dt>
            <dd className="mono">
              {c2cDecimal(order.fiatAmount)} <small>{order.fiat}</small>
            </dd>
          </div>
          <div>
            <dt>{t("交易数量")}</dt>
            <dd className="mono">
              {order.quantity} <small>{order.asset}</small>
            </dd>
          </div>
          <div>
            <dt>{t("订单编号")}</dt>
            <dd className="mono">#{order.orderId.slice(-12)}</dd>
          </div>
          {action === "paid" && order.payment && (
            <>
              <div>
                <dt>{t("收款姓名")}</dt>
                <dd>{order.payment.holderName}</dd>
              </div>
              <div>
                <dt>{t("收款方式")}</dt>
                <dd>{c2cPaymentMethodLabel(order.payment.methodCode)}</dd>
              </div>
              <div>
                <dt>{t("收款账号")}</dt>
                <dd className="mono">{order.payment.accountNumber}</dd>
              </div>
              {order.payment.bankName ? (
                <div>
                  <dt>{t("开户银行")}</dt>
                  <dd>{order.payment.bankName}</dd>
                </div>
              ) : null}
            </>
          )}
          {reason?.trim() ? (
            <div>
              <dt>{t("说明原因")}</dt>
              <dd>{reason.trim()}</dd>
            </div>
          ) : null}
        </dl>

        {requireCheck && current.checkLabel && (
          <label className="c2c-confirm-check">
            <input
              type="checkbox"
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
            />
            <span>{current.checkLabel}</span>
          </label>
        )}

        <div className="c2c-confirm-actions">
          <Button tone="outline" disabled={loading} onClick={onCancel}>
            {t("暂不操作")}
          </Button>
          <Button
            tone={isDanger ? "negative" : "primary"}
            loading={loading}
            disabled={requireCheck && !checked}
            onClick={onConfirm}
          >
            {current.confirmLabel}
          </Button>
        </div>
      </div>
    </StandardDialog>
  )
}
