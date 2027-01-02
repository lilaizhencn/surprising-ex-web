import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { z } from "zod"
import {
  c2cDecimal,
  c2cRead,
  c2cWrite,
  challengeC2c,
  confirmC2cReceived,
  orderDetailSchema,
  type Verification,
} from "../../api/c2cTrading"
import { FloatingToast, type FloatingToastData } from "../../components/ui/FloatingToast"
import { Badge } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { unitsToDecimal } from "../../lib/units"
import { type C2cConfirmAction, C2cOrderConfirmModal } from "./C2cOrderConfirmModal"

export const c2cStatusText: Record<string, string> = {
  RESERVING: "资金确认中",
  LOCKED: "已质押",
  REFUND_PENDING: "退款处理中",
  RETURNED: "已退回",
  FAILED: "未成功",
  PENDING: "待审核",
  APPROVED: "已通过",
  REJECTED: "未通过",
  SUSPENDED: "已停用",
  WITHDRAWN: "已退出",
  ACTIVE: "已上架",
  PAUSED: "已暂停",
  CLOSED: "已关闭",
  CLOSING: "关闭处理中",
  DISABLED: "已停用",
  PAYMENT_PENDING: "待付款",
  PAID: "已付款，待放币",
  APPEALED: "申诉中",
  RELEASE_PENDING: "放币处理中",
  COMPLETED: "已完成",
  CANCELED: "已取消",
  EXPIRED: "已超时",
  OPEN: "待处理",
  REVIEWING: "处理中",
  RESOLVED: "已裁决",
}
export function c2cStatusLabel(status?: string | null, fallback = "") {
  const key = (status && c2cStatusText[status]) || fallback || status || ""
  return key ? t(key) : ""
}
const c2cMethodText: Record<string, string> = {
  BANK_TRANSFER: "银行转账",
  ALIPAY: "支付宝",
  WECHAT: "微信支付",
  WECHAT_PAY: "微信支付",
  FPS: "转数快",
  PAYNOW: "PayNow",
  SEPA: "SEPA 银行转账",
}
export function c2cPaymentMethodLabel(code?: string | null) {
  if (!code) return ""
  const key = c2cMethodText[code.toUpperCase()]
  return key ? t(key) : code
}
const c2cFiatText: Record<string, string> = {
  CNY: "人民币",
  USD: "美元",
  HKD: "港币",
  EUR: "欧元",
  GBP: "英镑",
  JPY: "日元",
  SGD: "新加坡元",
  TWD: "新台币",
}
export function c2cFiatLabel(fiat?: string | null) {
  if (!fiat) return ""
  const upper = fiat.toUpperCase()
  const name = c2cFiatText[upper]
  return name ? `${t(name)} (${upper})` : upper
}
export function formatC2cFiat(value?: string | null, maxDecimals = 2) {
  if (!value) return "0"
  const trimmed = c2cDecimal(value)
  const [intPart, fracPart] = trimmed.split(".")
  if (!fracPart) return intPart ?? "0"
  const clipped = fracPart.slice(0, maxDecimals).replace(/0+$/, "")
  return clipped ? `${intPart}.${clipped}` : (intPart ?? "0")
}
export function formatC2cQty(value?: string | null, maxDecimals = 6) {
  if (!value) return "0"
  const trimmed = c2cDecimal(value)
  const [intPart, fracPart] = trimmed.split(".")
  if (!fracPart) return intPart ?? "0"
  const clipped = fracPart.slice(0, maxDecimals).replace(/0+$/, "")
  return clipped ? `${intPart}.${clipped}` : (intPart ?? "0")
}
export function responseDeadline(expiresAt: string, serverTime: string, startedAt: number) {
  return startedAt + Math.max(0, Date.parse(expiresAt) - Date.parse(serverTime))
}

function formatRemaining(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  const pad = (n: number) => String(n).padStart(2, "0")
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

type Detail = z.infer<typeof orderDetailSchema>

export function C2cOrderPanel({
  owner,
  orderId,
  busy,
  close,
  chat,
  act,
}: {
  owner: string
  orderId: string
  busy: boolean
  close: () => void
  chat: (id: string) => Promise<void>
  act: (action: () => Promise<unknown>, success?: string) => Promise<void>
}) {
  const [order, setOrder] = useState<Detail | null>(null)
  const [initialLoading, setInitialLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [reload, setReload] = useState(0)
  const [showAppeal, setShowAppeal] = useState(false)
  const [reason, setReason] = useState("")
  const [received, setReceived] = useState(false)
  const [verification, setVerification] = useState<Verification>({ emailCode: "", totpCode: "" })
  const [deadline, setDeadline] = useState<number | null>(null)
  const [remainingMs, setRemainingMs] = useState<number>(0)
  const [expired, setExpired] = useState(false)
  const [copiedKey, setCopiedKey] = useState("")
  const [toast, setToast] = useState<FloatingToastData | null>(null)
  const [pendingAction, setPendingAction] = useState<C2cConfirmAction | null>(null)
  const reading = useRef(false)
  const locked = useRef(busy)
  const alive = useRef(true)
  const deciding = useRef(false)
  const hasLoadedRef = useRef(false)
  locked.current = busy

  const notify = (message: string, tone: "error" | "success" = "error") => {
    setToast({ id: Date.now(), message, tone })
  }

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    const abort = new AbortController()
    const started = performance.now()
    const isInitial = !hasLoadedRef.current
    reading.current = true
    if (isInitial) setInitialLoading(true)
    void c2cRead(owner, `/orders/${orderId}`, orderDetailSchema, abort.signal)
      .then((value) => {
        if (
          value.orderId !== orderId ||
          ![value.buyerUserId, value.sellerUserId].includes(owner) ||
          value.payment.fiat !== value.market.fiat
        )
          throw Error(t("订单或收款资料归属不匹配，请重新读取"))
        if (abort.signal.aborted) return
        hasLoadedRef.current = true
        setOrder(value)
        setDeadline(
          value.paymentExpiresAt
            ? responseDeadline(value.paymentExpiresAt, value.serverTime, started)
            : null,
        )
      })
      .catch((failure) => {
        if (!abort.signal.aborted) {
          notify(failure instanceof Error ? failure.message : t("订单暂不可用，请重试"))
        }
      })
      .finally(() => {
        if (!abort.signal.aborted) {
          reading.current = false
          setInitialLoading(false)
          setRefreshing(false)
        }
      })
    return () => {
      abort.abort()
      reading.current = false
    }
  }, [owner, orderId, reload])

  useEffect(() => {
    const timer = setInterval(() => {
      if (!reading.current && !locked.current && document.visibilityState === "visible")
        setReload((value) => value + 1)
    }, 5000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (deadline === null) {
      setExpired(false)
      setRemainingMs(0)
      return
    }
    const tick = () => {
      const left = Math.max(0, deadline - performance.now())
      setRemainingMs(left)
      setExpired(left <= 0)
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [deadline])

  const copyText = (key: string, value: string) => {
    void navigator.clipboard.writeText(value).then(
      () => {
        setCopiedKey(key)
        setTimeout(() => {
          if (alive.current) setCopiedKey((curr) => (curr === key ? "" : curr))
        }, 1600)
      },
      () => notify(t("复制失败，请手动复制")),
    )
  }

  const confirm = (action: C2cConfirmAction) => {
    if (!order || busy || deciding.current) return
    if (action === "paid" && (deadline === null || performance.now() >= deadline)) {
      notify(t("付款窗口已结束，请刷新订单确认状态"))
      return
    }
    if (action === "release" && !received) {
      notify(t("请先勾选确认已核对实际到账"))
      return
    }
    if (action === "appeal" && reason.trim().length < 5) {
      notify(t("请至少输入 5 个字的申诉说明"))
      return
    }
    setPendingAction(action)
  }

  const executePendingAction = () => {
    if (!order || !pendingAction || busy || deciding.current) return
    const action = pendingAction
    setPendingAction(null)
    const body =
      action === "paid"
        ? { proofId: null }
        : action === "release"
          ? { ...verification }
          : { reason: reason.trim() || t("买家取消未付款订单") }
    deciding.current = true
    void act(async () => {
      try {
        const response = await c2cWrite(owner, `/orders/${order.orderId}/${action}`, body)
        const result = orderDetailSchema.parse(action === "appeal" ? response["order"] : response)
        if (
          result.orderId !== orderId ||
          ![result.buyerUserId, result.sellerUserId].includes(owner) ||
          result.payment.fiat !== result.market.fiat
        )
          throw Error(t("操作响应归属不匹配，请重新读取原订单"))
        if (alive.current) {
          setOrder(result)
          setReason("")
          setShowAppeal(false)
          setReceived(false)
          setReload((value) => value + 1)
        }
      } catch (failure) {
        if (alive.current) {
          notify(failure instanceof Error ? failure.message : t("操作失败，请刷新订单确认"))
        }
        throw failure
      } finally {
        if (alive.current) setVerification({ emailCode: "", totpCode: "" })
      }
    }, t("操作已完成")).finally(() => {
      deciding.current = false
    })
  }

  const ongoing =
    order &&
    ["PAYMENT_PENDING", "PAID", "APPEALED", "RELEASE_PENDING", "REFUND_PENDING"].includes(
      order.status,
    )
  const isBuyer = order ? order.buyerUserId === owner : false
  const isSeller = order ? order.sellerUserId === owner : false

  return (
    <section className="c2c-od-shell" aria-label={t("交易订单")}>
      <FloatingToast toast={toast} onDismiss={() => setToast(null)} />

      {/* Header bar */}
      <header className="c2c-od-header">
        <div className="c2c-od-header-left">
          <button
            type="button"
            className="c2c-od-back-btn"
            disabled={busy}
            onClick={close}
            aria-label={t("返回列表")}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>{t("返回")}</span>
          </button>
          {order && (
            <>
              <span className={`c2c-order-side ${isBuyer ? "buy" : "sell"}`}>
                {isBuyer ? t("购买") : t("出售")} {order.market.asset}
              </span>
              <Badge
                tone={
                  order.status === "COMPLETED"
                    ? "positive"
                    : order.status === "APPEALED" ||
                        order.status === "CANCELED" ||
                        order.status === "EXPIRED"
                      ? "negative"
                      : "info"
                }
              >
                {c2cStatusLabel(order.status, order.status)}
              </Badge>
            </>
          )}
          <button
            type="button"
            className="c2c-od-id-chip mono"
            onClick={() => copyText("orderId", orderId)}
            title={orderId}
          >
            <span>#{orderId.slice(-12)}</span>
            {copiedKey === "orderId" ? (
              <Check size={12} className="c2c-od-copied" aria-hidden="true" />
            ) : (
              <Copy size={12} aria-hidden="true" />
            )}
          </button>
          {order?.status === "PAYMENT_PENDING" && deadline !== null && (
            <span className={`c2c-od-timer mono ${expired ? "is-expired" : ""}`}>
              <Clock size={12} aria-hidden="true" />
              {expired ? t("已超时") : formatRemaining(remainingMs)}
            </span>
          )}
        </div>

        <div className="c2c-od-header-right">
          <button
            type="button"
            className="c2c-od-msg-btn"
            disabled={busy}
            onClick={() => void act(() => chat(orderId), t("订单会话已打开"))}
          >
            <MessageCircle size={14} aria-hidden="true" />
            <span>{t("订单消息")}</span>
          </button>
          <button
            type="button"
            className="c2c-od-icon-btn"
            disabled={busy || refreshing}
            aria-label={t("刷新")}
            title={t("刷新")}
            onClick={() => {
              setRefreshing(true)
              setReload((value) => value + 1)
            }}
          >
            <RefreshCw size={14} className={refreshing ? "c2c-spin" : ""} aria-hidden="true" />
          </button>
        </div>
      </header>

      {initialLoading && !order ? (
        <div className="c2c-od-skeleton" aria-busy="true" />
      ) : order ? (
        <>
          {/* Metrics strip */}
          <dl className="c2c-od-metrics">
            <div className="c2c-od-metric is-primary">
              <dt>{t("交易金额")}</dt>
              <dd className="mono">
                {formatC2cFiat(order.fiatAmount)} <small>{order.market.fiat}</small>
              </dd>
            </div>
            <div className="c2c-od-metric">
              <dt>{t("交易数量")}</dt>
              <dd className="mono">
                {formatC2cQty(order.quantity)} <small>{order.market.asset}</small>
              </dd>
            </div>
            <div className="c2c-od-metric">
              <dt>{t("单价")}</dt>
              <dd className="mono">
                {formatC2cFiat(order.price)} <small>{order.market.fiat}</small>
              </dd>
            </div>
            <div className="c2c-od-metric">
              <dt>{t("买方实收")}</dt>
              <dd className="mono">
                {formatC2cQty(unitsToDecimal(order.buyerReceivesUnits, order.market.assetScale))}{" "}
                <small>{order.market.asset}</small>
              </dd>
            </div>
            <div className="c2c-od-metric">
              <dt>{t("手续费")}</dt>
              <dd className="mono">
                {formatC2cQty(unitsToDecimal(order.buyerFeeUnits, order.market.assetScale))}{" "}
                <small>{order.market.asset}</small>
              </dd>
            </div>
          </dl>

          {/* Main 2-column workspace */}
          <div className="c2c-od-grid">
            {/* Left: Payment details & Terms */}
            <div className="c2c-od-col">
              {ongoing && (
                <div className="c2c-od-section">
                  <div className="c2c-od-section-head">
                    <h3>{t("收款资料")}</h3>
                    <span className="c2c-od-method-tag">
                      {c2cPaymentMethodLabel(order.payment.methodCode)}
                    </span>
                  </div>
                  <dl className="c2c-od-kv">
                    <div>
                      <dt>{t("收款姓名")}</dt>
                      <dd>
                        <span>{order.payment.holderName}</span>
                        <button
                          type="button"
                          className="c2c-od-copy-mini"
                          aria-label={t("复制收款姓名")}
                          onClick={() => copyText("holder", order.payment.holderName)}
                        >
                          {copiedKey === "holder" ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                      </dd>
                    </div>
                    <div>
                      <dt>{t("收款账号")}</dt>
                      <dd className="mono">
                        <span>{order.payment.accountNumber}</span>
                        <button
                          type="button"
                          className="c2c-od-copy-mini"
                          aria-label={t("复制收款账号")}
                          onClick={() => copyText("account", order.payment.accountNumber)}
                        >
                          {copiedKey === "account" ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                      </dd>
                    </div>
                    {order.payment.bankName && (
                      <div>
                        <dt>{t("开户银行")}</dt>
                        <dd>{order.payment.bankName}</dd>
                      </div>
                    )}
                    <div>
                      <dt>{t("结算币种")}</dt>
                      <dd>{c2cFiatLabel(order.payment.fiat)}</dd>
                    </div>
                  </dl>
                </div>
              )}

              {order.terms && (
                <div className="c2c-od-section">
                  <div className="c2c-od-section-head">
                    <h3>{t("交易条款")}</h3>
                  </div>
                  <p className="c2c-od-terms-text">{order.terms}</p>
                </div>
              )}

              {order.appeals.length > 0 && (
                <div className="c2c-od-section">
                  <div className="c2c-od-section-head">
                    <h3>
                      {t("申诉记录")} ({order.appeals.length})
                    </h3>
                  </div>
                  <div className="c2c-od-appeals">
                    {order.appeals.slice(-10).map((row) => (
                      <article key={row.appealId} className="c2c-od-appeal-item">
                        <div className="c2c-od-appeal-head">
                          <Badge tone={row.status === "RESOLVED" ? "positive" : "info"}>
                            {c2cStatusLabel(row.status, row.status)}
                          </Badge>
                          <time>{new Date(row.createdAt).toLocaleString()}</time>
                        </div>
                        <p>{row.reason}</p>
                        {row.decision && (
                          <p className="c2c-od-appeal-decision">
                            {row.decision === "RELEASE"
                              ? t("裁决放币")
                              : row.decision === "REFUND"
                                ? t("退回原卖家")
                                : row.decision}
                            {row.decisionReason ? ` · ${row.decisionReason}` : ""}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right: Contextual Actions */}
            <div className="c2c-od-col">
              <div className="c2c-od-section c2c-od-actions-card">
                <div className="c2c-od-section-head">
                  <h3>{t("订单操作")}</h3>
                </div>

                {order.status === "PAYMENT_PENDING" && isBuyer && (
                  <div className="c2c-od-action-stack">
                    <button
                      type="button"
                      className="c2c-primary c2c-od-cta"
                      disabled={busy || expired || deadline === null}
                      onClick={() => confirm("paid")}
                    >
                      {t("我已付款，通知卖家")}
                    </button>
                    <button
                      type="button"
                      className="c2c-od-ghost-btn"
                      disabled={busy}
                      onClick={() => confirm("cancel")}
                    >
                      {t("取消订单")}
                    </button>
                  </div>
                )}

                {order.status === "PAYMENT_PENDING" && isSeller && (
                  <p className="c2c-od-state-note">{t("等待买方完成付款")}</p>
                )}

                {order.status === "PAID" && isBuyer && (
                  <p className="c2c-od-state-note">{t("已通知卖家，等待核对放币")}</p>
                )}

                {order.status === "PAID" && isSeller && (
                  <fieldset className="c2c-od-release-form" disabled={busy}>
                    <label className="c2c-check">
                      <input
                        type="checkbox"
                        checked={received}
                        onChange={(event) => setReceived(event.target.checked)}
                      />
                      <span>{t("已核对收款账户实际到账")}</span>
                    </label>
                    <div className="c2c-od-code-row">
                      <input
                        placeholder={t("邮箱验证码")}
                        autoComplete="one-time-code"
                        inputMode="numeric"
                        value={verification.emailCode}
                        onChange={(event) =>
                          setVerification({ ...verification, emailCode: event.target.value })
                        }
                      />
                      <button
                        type="button"
                        className="c2c-od-code-btn"
                        onClick={() => void act(() => challengeC2c(owner), t("验证码已发送"))}
                      >
                        {t("获取验证码")}
                      </button>
                    </div>
                    <input
                      placeholder={t("验证器验证码（已绑定时填写）")}
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      value={verification.totpCode}
                      onChange={(event) =>
                        setVerification({ ...verification, totpCode: event.target.value })
                      }
                    />
                    <button
                      type="button"
                      className="c2c-primary c2c-od-cta"
                      disabled={!received}
                      onClick={() => confirm("release")}
                    >
                      <ShieldCheck size={15} aria-hidden="true" />
                      {t("我已收到钱，确认放币")}
                    </button>
                  </fieldset>
                )}

                {["RELEASE_PENDING", "COMPLETED"].includes(order.status) && isBuyer && (
                  <div className="c2c-od-action-stack">
                    {order.buyerConfirmedReceipt ? (
                      <span className="c2c-confirmed-pill">
                        <CheckCircle2 size={15} aria-hidden="true" />
                        {t("已确认收到资产")}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="c2c-primary c2c-od-cta"
                        disabled={busy}
                        onClick={() => {
                          void act(async () => {
                            const response = await confirmC2cReceived(owner, order.orderId)
                            const updated = orderDetailSchema.parse(response)
                            if (alive.current) setOrder(updated)
                          }, t("已确认收到资产"))
                        }}
                      >
                        <CheckCircle2 size={15} aria-hidden="true" />
                        {t("我已收到")}
                      </button>
                    )}
                  </div>
                )}

                {["RELEASE_PENDING", "COMPLETED"].includes(order.status) && isSeller && (
                  <span className="c2c-confirmed-pill">
                    <CheckCircle2 size={15} aria-hidden="true" />
                    {order.buyerConfirmedReceipt ? t("买方已确认收币") : t("已完成放币")}
                  </span>
                )}

                {["CANCELED", "EXPIRED", "FAILED"].includes(order.status) && (
                  <p className="c2c-od-state-note">{c2cStatusLabel(order.status, order.status)}</p>
                )}

                {["PAYMENT_PENDING", "PAID"].includes(order.status) && (
                  <div className="c2c-od-appeal-zone">
                    <button
                      type="button"
                      className="c2c-od-appeal-toggle"
                      onClick={() => setShowAppeal((v) => !v)}
                    >
                      <AlertTriangle size={13} aria-hidden="true" />
                      <span>{showAppeal ? t("收起申诉") : t("遇到问题？发起申诉")}</span>
                    </button>
                    {showAppeal && (
                      <div className="c2c-od-appeal-form">
                        <textarea
                          rows={3}
                          placeholder={t("请简要说明争议原因（至少 5 字）")}
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                          maxLength={1000}
                        />
                        <button
                          type="button"
                          className="c2c-od-ghost-btn"
                          disabled={busy || reason.trim().length < 5}
                          onClick={() => confirm("appeal")}
                        >
                          {t("提交申诉")}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      ) : null}

      <C2cOrderConfirmModal
        open={pendingAction !== null}
        action={pendingAction}
        order={
          order
            ? {
                orderId: order.orderId,
                fiatAmount: order.fiatAmount,
                fiat: order.market.fiat,
                quantity: order.quantity,
                asset: order.market.asset,
                payment: order.payment,
              }
            : null
        }
        reason={reason}
        loading={busy}
        onConfirm={executePendingAction}
        onCancel={() => setPendingAction(null)}
      />
    </section>
  )
}
