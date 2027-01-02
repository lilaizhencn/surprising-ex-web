import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  MessageCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import {
  type C2cConversation,
  type C2cOrder,
  C2cOrderSchema,
  c2cTimeline,
  loadC2cConversations,
  loadC2cOrder,
  loadC2cOrders,
  loadC2cStatus,
  startC2cConversation,
} from "../../api/c2c"
import { c2cWrite, challengeC2c, confirmC2cReceived } from "../../api/c2cTrading"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { FloatingToast, type FloatingToastData } from "../../components/ui/FloatingToast"
import {
  Badge,
  Button,
  EmptyStateGlyph,
  IconButton,
  SearchField,
  StateView,
} from "../../components/ui/Primitives"
import { t, useLocale } from "../../i18n"
import { config } from "../../lib/config"
import { unitsToDecimal } from "../../lib/units"
import { acquireRealtimeConnections } from "../../sharedRealtimeConnections"
import { useSession } from "../../state/session"
import { C2cOrderConfirmModal } from "./C2cOrderConfirmModal"
import {
  c2cFiatLabel,
  c2cPaymentMethodLabel,
  c2cStatusLabel,
  formatC2cFiat,
  formatC2cQty,
} from "./C2cOrderPanel"
import { ChatAttachment } from "./ChatAttachment"
import { ChatComposer } from "./ChatComposer"
import { useC2cConversation } from "./useC2cConversation"
import "./c2c.css"

export function C2cPage({ initialConversation }: { initialConversation?: C2cConversation } = {}) {
  useLocale()
  const session = useSession()
  if (!session)
    return (
      <div className="container section c2c-login">
        <MessageCircle size={36} />
        <h1>{t("C2C messages")}</h1>
        <p>{t("Sign in to view your conversations and orders.")}</p>
        <a className="button button-primary" href="/auth/login?redirect=%2Fc2c%2Fmessages">
          {t("Sign in")}
        </a>
      </div>
    )
  return (
    <C2cWorkspace
      key={String(session.user.userId)}
      owner={String(session.user.userId)}
      token={session.sessionKey}
      initialConversation={initialConversation}
    />
  )
}

function C2cWorkspace({
  owner,
  token,
  initialConversation,
}: {
  readonly owner: string
  readonly token: string
  readonly initialConversation: C2cConversation | undefined
}) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [tab, setTab] = useState<"messages" | "orders">("messages")
  const [search, setSearch] = useState("")
  const [conversations, setConversations] = useState<C2cConversation[]>([])
  const [orders, setOrders] = useState<C2cOrder[]>([])
  const [selection, setSelection] = useState<C2cConversation | null>(initialConversation ?? null)
  useEffect(() => {
    if (initialConversation) setSelection(initialConversation)
  }, [initialConversation])
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [error, setError] = useState("")
  const [chatError, setChatError] = useState("")
  const [revision, setRevision] = useState(0)
  const [opening, setOpening] = useState(false)
  const [newConversation, setNewConversation] = useState(false)
  const alive = useRef(true)
  const nextOffset = useRef(0)
  const generation = useRef(0)
  const inbox = useRef<ReturnType<typeof acquireRealtimeConnections> | null>(null)
  const chatFault = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const refresh = useCallback(() => {
    if (chatFault.current) {
      chatFault.current = false
      setChatError("")
      inbox.current?.resubscribe({ channel: "c2c.inbox" })
    }
    setRevision((value) => value + 1)
  }, [])
  useEffect(() => {
    generation.current++
    const abort = new AbortController()
    setLoading(true)
    setError("")
    const timer = window.setTimeout(
      () => {
        void (async () => {
          const status = await loadC2cStatus(abort.signal)
          if (abort.signal.aborted) return
          setEnabled(status.runtimeEnabled)
          if (!status.runtimeEnabled) return
          if (tab === "messages") {
            const page = await loadC2cConversations(owner, search, 0, abort.signal)
            if (!abort.signal.aborted) {
              setConversations(page.items)
              setMore(page.hasMore)
              nextOffset.current = page.items.length
            }
          } else {
            const page = await loadC2cOrders(owner, 0, abort.signal)
            if (!abort.signal.aborted) {
              setOrders(page.items)
              setMore(page.hasMore)
              nextOffset.current = page.items.length
            }
          }
        })()
          .catch((failure: unknown) => {
            if (!abort.signal.aborted)
              setError(
                failure instanceof Error ? failure.message : t("Unable to load conversations."),
              )
          })
          .finally(() => {
            if (!abort.signal.aborted) {
              setLoading(false)
              setHasLoaded(true)
            }
          })
      },
      search ? 250 : 0,
    )
    return () => {
      abort.abort()
      window.clearTimeout(timer)
    }
  }, [owner, tab, search, revision])

  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const connection = acquireRealtimeConnections(
      config.wsBaseUrlForProductLine,
      token,
      (event) => {
        if (event.op === "c2c.error") {
          chatFault.current = true
          setChatError(t("Chat subscription failed. Please retry."))
          return
        }
        if (event.op === "c2c.subscribed" || event.op === "c2c.changed") {
          chatFault.current = false
          setChatError("")
        }
        if (event.op === "c2c.changed" && !timer)
          timer = setTimeout(() => {
            timer = undefined
            refresh()
          }, 300)
      },
      () => {},
    )
    connection.update([{ channel: "c2c.inbox" }])
    inbox.current = connection
    return () => {
      if (timer) clearTimeout(timer)
      connection.close()
      if (inbox.current === connection) inbox.current = null
    }
  }, [enabled, token, refresh])

  const start = async (target: { orderId: string } | { targetUserId: string }) => {
    if (opening) return t("Opening conversation…")
    setOpening(true)
    setError("")
    try {
      const conversation = await startC2cConversation(owner, target)
      if (alive.current) {
        setSelection(conversation)
        setTab("messages")
        setNewConversation(false)
        refresh()
      }
      return null
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : t("Unable to open conversation.")
      if (alive.current) setError(message)
      return message
    } finally {
      if (alive.current) setOpening(false)
    }
  }
  const loadMore = async () => {
    if (loading || !more) return
    setLoading(true)
    const requestGeneration = generation.current
    try {
      if (tab === "messages") {
        const page = await loadC2cConversations(owner, search, nextOffset.current)
        if (alive.current && requestGeneration === generation.current) {
          setConversations((previous) => [
            ...new Map([...previous, ...page.items].map((c) => [c.conversationId, c])).values(),
          ])
          nextOffset.current += page.items.length
          setMore(page.hasMore)
        }
      } else {
        const page = await loadC2cOrders(owner, nextOffset.current)
        if (alive.current && requestGeneration === generation.current) {
          setOrders((previous) => [
            ...new Map(
              [...previous, ...page.items].map((order) => [order.orderId, order]),
            ).values(),
          ])
          nextOffset.current += page.items.length
          setMore(page.hasMore)
        }
      }
    } catch (failure) {
      if (alive.current && requestGeneration === generation.current)
        setError(failure instanceof Error ? failure.message : t("Unable to load conversations."))
    } finally {
      if (alive.current && requestGeneration === generation.current) setLoading(false)
    }
  }
  return (
    <div className="c2c-page">
      <div className={`c2c-workspace ${selection ? "c2c-has-selection" : ""}`}>
        <aside className="c2c-sidebar" aria-label={t("Conversations")}>
          <div className="c2c-sidebar-header">
            <div className="c2c-tabs">
              <button
                type="button"
                aria-pressed={tab === "messages"}
                onClick={() => setTab("messages")}
              >
                {t("Messages")}
              </button>
              <button
                type="button"
                aria-pressed={tab === "orders"}
                onClick={() => setTab("orders")}
              >
                {t("Orders")}
              </button>
            </div>
            <IconButton
              label={t("New conversation")}
              disabled={!enabled}
              onClick={() => setNewConversation(true)}
            >
              <Plus size={19} />
            </IconButton>
          </div>
          {tab === "messages" ? (
            <div className="c2c-search">
              <SearchField
                value={search}
                onChange={setSearch}
                placeholder={t("Search conversations")}
              />
            </div>
          ) : null}
          <div className="c2c-sidebar-list" aria-busy={loading}>
            {error || chatError ? (
              <StateView kind="error" message={error || chatError} retry={refresh} />
            ) : null}
            {enabled === false ? (
              <StateView kind="empty" message="C2C messaging is not enabled yet." />
            ) : tab === "messages" ? (
              conversations.length ? (
                conversations.map((conversation) => (
                  <button
                    type="button"
                    className={`c2c-conversation ${selection?.conversationId === conversation.conversationId ? "is-selected" : ""}`}
                    key={conversation.conversationId}
                    onClick={() => setSelection(conversation)}
                  >
                    <span className="c2c-avatar" aria-hidden="true">
                      {conversation.peer.nickname.slice(0, 1)}
                    </span>
                    <span className="c2c-conversation-summary">
                      <strong>{conversation.peer.nickname}</strong>
                      <span>
                        {conversation.lastMessage?.text ||
                          (conversation.lastMessage?.hasAttachment
                            ? t("Attachment")
                            : t("No messages yet"))}
                      </span>
                      <small>
                        {conversation.orderId
                          ? `${t("Order")} · ${conversation.orderId.slice(-8)}${
                              conversation.order?.status
                                ? ` · ${c2cStatusLabel(conversation.order.status, conversation.order.status)}`
                                : ""
                            }`
                          : t("Consultation")}
                      </small>
                    </span>
                    <span className="c2c-conversation-meta">
                      {conversation.lastMessage ? (
                        <time>{time(conversation.lastMessage.createdAt)}</time>
                      ) : null}
                      {conversation.unreadCount !== "0" ? (
                        <span className="c2c-unread">
                          {BigInt(conversation.unreadCount) > 99n
                            ? "99+"
                            : conversation.unreadCount}
                        </span>
                      ) : null}
                    </span>
                  </button>
                ))
              ) : !error ? (
                <div className="c2c-sidebar-empty" role="status" aria-busy={!hasLoaded && loading}>
                  <EmptyStateGlyph />
                </div>
              ) : null
            ) : orders.length ? (
              orders.map((order) => (
                <button
                  type="button"
                  key={order.orderId}
                  className="c2c-order-row"
                  disabled={opening}
                  onClick={() => void start({ orderId: order.orderId })}
                >
                  <span>
                    <strong>
                      {t(order.buyerUserId === owner ? "Buy" : "Sell")} {order.market.asset}
                    </strong>
                    <small>
                      {order.orderId.slice(-8)} · {time(order.createdAt)}
                    </small>
                  </span>
                  <span>
                    <strong>
                      {formatC2cFiat(order.fiatAmount)} {order.market.fiat}
                    </strong>
                    <small>{c2cStatusLabel(order.status, order.status)}</small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))
            ) : !error ? (
              <div className="c2c-sidebar-empty" role="status" aria-busy={!hasLoaded && loading}>
                <EmptyStateGlyph />
              </div>
            ) : null}
            {more && enabled ? (
              <Button tone="ghost" loading={loading} onClick={() => void loadMore()}>
                {t("Load more")}
              </Button>
            ) : null}
          </div>
        </aside>
        {selection ? (
          <ConversationPanel
            key={selection.conversationId}
            owner={owner}
            token={token}
            conversation={selection}
            onRefreshList={refresh}
            onBack={() => {
              setSelection(null)
              refresh()
            }}
          />
        ) : (
          <div className="c2c-empty-conversation" role="status" aria-label={t("Messages")}>
            <EmptyStateGlyph />
          </div>
        )}
      </div>
      {newConversation ? (
        <NewConversationDialog
          opening={opening}
          onClose={() => setNewConversation(false)}
          onStart={start}
        />
      ) : null}
    </div>
  )
}

function ConversationPanel({
  owner,
  token,
  conversation,
  onRefreshList,
  onBack,
}: {
  readonly owner: string
  readonly token: string
  readonly conversation: C2cConversation
  readonly onRefreshList: () => void
  readonly onBack: () => void
}) {
  const chat = useC2cConversation(owner, token, conversation)
  const [showOrder, setShowOrder] = useState(false)
  const [confirmPaidOpen, setConfirmPaidOpen] = useState(false)
  const [liveOrder, setLiveOrder] = useState<C2cOrder | null>(null)
  const [orderBusy, setOrderBusy] = useState(false)
  const [toast, setToast] = useState<FloatingToastData | null>(null)
  const [orderRev, setOrderRev] = useState(0)
  const [copiedOrderId, setCopiedOrderId] = useState(false)
  const [atBottom, setAtBottom] = useState(true)

  const handleMarkPaid = () => {
    if (!liveOrder || orderBusy) return
    setConfirmPaidOpen(true)
  }

  const executeMarkPaid = () => {
    if (!liveOrder || orderBusy) return
    setConfirmPaidOpen(false)
    setOrderBusy(true)
    void c2cWrite(owner, `/orders/${liveOrder.orderId}/paid`, { proofId: null })
      .then((res) => {
        const parsed = C2cOrderSchema.safeParse(res)
        if (parsed.success) setLiveOrder(parsed.data)
        setOrderRev((v) => v + 1)
        onRefreshList()
        setToast({ id: Date.now(), message: t("已标记付款，等待卖家确认放币"), tone: "success" })
      })
      .catch((err: unknown) =>
        setToast({
          id: Date.now(),
          message: err instanceof Error ? err.message : t("操作失败"),
          tone: "error",
        }),
      )
      .finally(() => setOrderBusy(false))
  }

  const handleConfirmReceived = () => {
    if (!liveOrder || orderBusy) return
    setOrderBusy(true)
    void confirmC2cReceived(owner, liveOrder.orderId)
      .then((res) => {
        const parsed = C2cOrderSchema.safeParse(res)
        if (parsed.success) setLiveOrder(parsed.data)
        else setLiveOrder((prev) => (prev ? { ...prev, buyerConfirmedReceipt: true } : prev))
        setOrderRev((v) => v + 1)
        onRefreshList()
        setToast({ id: Date.now(), message: t("已确认收到资产"), tone: "success" })
      })
      .catch((err: unknown) =>
        setToast({
          id: Date.now(),
          message: err instanceof Error ? err.message : t("操作失败"),
          tone: "error",
        }),
      )
      .finally(() => setOrderBusy(false))
  }
  useEffect(() => {
    const orderId = conversation.orderId
    if (!orderId) {
      setLiveOrder(null)
      return
    }
    const abort = new AbortController()
    void loadC2cOrder(owner, orderId, abort.signal)
      .then((value) => {
        if (!abort.signal.aborted) setLiveOrder(value)
      })
      .catch(() => {})
    return () => abort.abort()
  }, [owner, conversation.orderId, chat.events.length, orderRev])
  const scroller = useRef<HTMLDivElement>(null)
  const anchor = useRef<{ top: number; height: number } | null>(null)
  const bottom = useRef(true)
  const size = useRef({ width: 0, height: 0 })
  const timeline = c2cTimeline(chat.messages, chat.events)
  const latestReleaseEventKey = [...timeline]
    .reverse()
    .find(
      (item) =>
        "event" in item &&
        (item.event.type === "COMPLETED" || item.event.type === "SELLER_CONFIRMED_RECEIPT"),
    )?.key
  useLayoutEffect(() => {
    const node = scroller.current
    if (!node) return
    if (anchor.current) {
      node.scrollTop = anchor.current.top + node.scrollHeight - anchor.current.height
      anchor.current = null
    } else if (bottom.current) node.scrollTop = node.scrollHeight
  }, [chat.messages, chat.events])
  useEffect(() => {
    const node = scroller.current
    if (!node) return
    const observer = new ResizeObserver(() => {
      size.current = { width: node.clientWidth, height: node.clientHeight }
      if (bottom.current) node.scrollTop = node.scrollHeight
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const read = () => {
      if (bottom.current && document.visibilityState === "visible" && document.hasFocus())
        void chat.markRead()
    }
    read()
    window.addEventListener("focus", read)
    document.addEventListener("visibilitychange", read)
    return () => {
      window.removeEventListener("focus", read)
      document.removeEventListener("visibilitychange", read)
    }
  }, [chat.messages, chat.events, chat.markRead])
  const older = async () => {
    await chat.loadOlder(() => {
      const node = scroller.current
      if (node) anchor.current = { top: node.scrollTop, height: node.scrollHeight }
    })
  }
  return (
    <section className="c2c-chat" aria-label={t("Order conversation")}>
      <header className="c2c-chat-header">
        <IconButton label={t("Back to conversations")} onClick={onBack}>
          <ArrowLeft size={20} />
        </IconButton>
        <span className="c2c-avatar" aria-hidden="true">
          {conversation.peer.nickname.slice(0, 1)}
        </span>
        <div>
          <h2>{conversation.peer.nickname}</h2>
          <small>
            {t("UID")} {conversation.peer.userId}
          </small>
        </div>
        {conversation.orderId ? (
          <Button tone="outline" onClick={() => setShowOrder(true)}>
            {t("View order")}
          </Button>
        ) : (
          <Badge>{t("Consultation")}</Badge>
        )}
      </header>
      {conversation.orderId ? (
        <div className="c2c-order-strip">
          <span className="c2c-dialog-copy-dd mono">
            <span>
              {t("Order")} {conversation.orderId}
            </span>
            <button
              type="button"
              className="c2c-od-copy-mini"
              aria-label={t("复制订单编号")}
              onClick={() => {
                const oid = conversation.orderId ?? ""
                void navigator.clipboard.writeText(oid).then(
                  () => {
                    setCopiedOrderId(true)
                    setTimeout(() => setCopiedOrderId(false), 1600)
                  },
                  () =>
                    setToast({ id: Date.now(), message: t("复制失败，请手动复制"), tone: "error" }),
                )
              }}
            >
              {copiedOrderId ? <Check size={12} /> : <Copy size={12} />}
            </button>
          </span>
          <Badge
            tone={
              (chat.currentConversation.order?.status ?? liveOrder?.status) === "COMPLETED"
                ? "positive"
                : (chat.currentConversation.order?.status ?? liveOrder?.status) === "APPEALED"
                  ? "negative"
                  : "info"
            }
          >
            {c2cStatusLabel(
              chat.currentConversation.order?.status ?? liveOrder?.status ?? "",
              chat.currentConversation.order?.status ?? "",
            )}
          </Badge>
        </div>
      ) : null}
      <FloatingToast toast={toast} onDismiss={() => setToast(null)} />
      {liveOrder ? (
        <div className="c2c-chat-order-bar">
          <div className="c2c-chat-order-info">
            <Badge
              tone={
                liveOrder.status === "COMPLETED"
                  ? "positive"
                  : liveOrder.status === "APPEALED"
                    ? "negative"
                    : "info"
              }
            >
              {c2cStatusLabel(liveOrder.status, liveOrder.status)}
            </Badge>
            <span>
              {liveOrder.buyerUserId === owner ? t("购买") : t("出售")}{" "}
              {formatC2cQty(liveOrder.quantity)} {liveOrder.market.asset} ·{" "}
              {formatC2cFiat(liveOrder.fiatAmount)} {liveOrder.market.fiat}
            </span>
          </div>
          <div className="c2c-chat-order-actions">
            {liveOrder.status === "PAYMENT_PENDING" && liveOrder.buyerUserId === owner && (
              <Button tone="primary" loading={orderBusy} onClick={handleMarkPaid}>
                {t("我已付款，通知卖家")}
              </Button>
            )}
            {liveOrder.status === "PAID" && liveOrder.sellerUserId === owner && (
              <Button tone="primary" onClick={() => setShowOrder(true)}>
                {t("我已收到钱，确认放币")}
              </Button>
            )}
            {(liveOrder.status === "RELEASE_PENDING" || liveOrder.status === "COMPLETED") &&
              liveOrder.buyerUserId === owner &&
              (liveOrder.buyerConfirmedReceipt ? (
                <span className="c2c-confirmed-pill">
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {t("已确认收到")}
                </span>
              ) : (
                <Button tone="primary" loading={orderBusy} onClick={handleConfirmReceived}>
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {t("我已收到")}
                </Button>
              ))}
            <Button tone="outline" onClick={() => setShowOrder(true)}>
              {t("订单与付款信息")}
            </Button>
          </div>
        </div>
      ) : null}
      {chat.error ? (
        <div className="c2c-chat-error" role="alert">
          {chat.error}
          <Button tone="ghost" onClick={chat.retry}>
            <RefreshCw size={15} />
            {t("Retry")}
          </Button>
        </div>
      ) : null}
      <div
        ref={scroller}
        className="c2c-timeline"
        role="log"
        aria-label={t("Messages")}
        aria-live="polite"
        aria-relevant="additions"
        aria-busy={chat.loading}
        onScroll={() => {
          const node = scroller.current
          if (!node) return
          // A responsive layout change is not an intentional scroll away from
          // the latest message. ResizeObserver restores the pinned bottom.
          if (node.clientWidth !== size.current.width || node.clientHeight !== size.current.height)
            return
          bottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 60
          setAtBottom(bottom.current)
          if (bottom.current && document.visibilityState === "visible" && document.hasFocus())
            void chat.markRead()
        }}
      >
        {chat.loading ? <StateView kind="loading" message="Loading messages…" /> : null}
        {chat.hasOlder ? (
          <div className="c2c-load-older">
            <Button tone="ghost" loading={chat.older} onClick={() => void older()}>
              {t("Earlier messages")}
            </Button>
          </div>
        ) : null}
        {!chat.loading && timeline.length === 0 ? <StateView kind="empty" message="" /> : null}
        {timeline.map((item) => {
          if ("event" in item) {
            const eventType = item.event.type
            const isBuyer = liveOrder?.buyerUserId === owner
            const isSeller = liveOrder?.sellerUserId === owner
            if (
              liveOrder &&
              isBuyer &&
              (eventType === "ORDER_CREATED" || eventType === "ESCROW_CONFIRMED") &&
              liveOrder.status === "PAYMENT_PENDING"
            ) {
              return (
                <div key={item.key} className="c2c-action-card">
                  <div className="c2c-action-card-head">
                    <strong>{t("待付款确认")}</strong>
                    <time>{time(item.at)}</time>
                  </div>
                  <div className="c2c-action-card-amount mono">
                    {formatC2cFiat(liveOrder.fiatAmount)} {liveOrder.market.fiat} →{" "}
                    {formatC2cQty(liveOrder.quantity)} {liveOrder.market.asset}
                  </div>
                  <p className="c2c-action-card-desc">
                    {t("请按订单收款信息完成转账，转账完成后点击下方按钮通知卖家放币。")}
                  </p>
                  <div className="c2c-action-card-actions">
                    <Button tone="primary" loading={orderBusy} onClick={handleMarkPaid}>
                      {t("我已付款，通知卖家")}
                    </Button>
                    <Button tone="outline" onClick={() => setShowOrder(true)}>
                      {t("查看收款信息")}
                    </Button>
                  </div>
                </div>
              )
            }
            if (liveOrder && isSeller && eventType === "BUYER_MARKED_PAID") {
              return (
                <div key={item.key} className="c2c-action-card is-highlight">
                  <div className="c2c-action-card-head">
                    <strong>{t("买家已标记付款 · 请核对收款")}</strong>
                    <time>{time(item.at)}</time>
                  </div>
                  <div className="c2c-action-card-amount mono">
                    +{formatC2cFiat(liveOrder.fiatAmount)} {liveOrder.market.fiat} · {t("需放币")}{" "}
                    {formatC2cQty(liveOrder.quantity)} {liveOrder.market.asset}
                  </div>
                  <p className="c2c-action-card-desc">
                    {t("请登录收款账户核实资金实际到账后再放币，切勿仅凭截图放行。")}
                  </p>
                  <div className="c2c-action-card-actions">
                    {liveOrder.status === "PAID" ? (
                      <Button tone="primary" onClick={() => setShowOrder(true)}>
                        <ShieldCheck size={14} aria-hidden="true" />
                        {t("我已收到钱，确认放币")}
                      </Button>
                    ) : (
                      <span className="c2c-confirmed-pill">
                        <CheckCircle2 size={14} aria-hidden="true" />
                        {t("已确认收款并放币")}
                      </span>
                    )}
                    <Button tone="outline" onClick={() => setShowOrder(true)}>
                      {t("查看订单")}
                    </Button>
                  </div>
                </div>
              )
            }
            if (
              liveOrder &&
              isBuyer &&
              item.key === latestReleaseEventKey &&
              (liveOrder.status === "RELEASE_PENDING" || liveOrder.status === "COMPLETED")
            ) {
              return (
                <div key={item.key} className="c2c-action-card is-positive">
                  <div className="c2c-action-card-head">
                    <strong>{t("商户已放币 · 请确认收币")}</strong>
                    <time>{time(item.at)}</time>
                  </div>
                  <div className="c2c-action-card-amount mono">
                    +
                    {formatC2cQty(
                      unitsToDecimal(liveOrder.buyerReceivesUnits, liveOrder.market.assetScale),
                    )}{" "}
                    {liveOrder.market.asset}
                  </div>
                  <p className="c2c-action-card-desc">
                    {t("数字资产已放行至您的账户，请核对资产余额后点击确认收到。")}
                  </p>
                  <div className="c2c-action-card-actions">
                    {liveOrder.buyerConfirmedReceipt ? (
                      <span className="c2c-confirmed-pill">
                        <CheckCircle2 size={14} aria-hidden="true" />
                        {t("已确认收到资产")}
                      </span>
                    ) : (
                      <Button tone="primary" loading={orderBusy} onClick={handleConfirmReceived}>
                        <CheckCircle2 size={14} aria-hidden="true" />
                        {t("我已收到")}
                      </Button>
                    )}
                    <Button tone="outline" onClick={() => setShowOrder(true)}>
                      {t("查看订单")}
                    </Button>
                  </div>
                </div>
              )
            }
            return (
              <div key={item.key} className="c2c-system-event">
                <span>{orderEvent(item.event.type)}</span>
                <time>{time(item.at)}</time>
              </div>
            )
          }
          return (
            <article
              key={item.key}
              className={`c2c-message ${item.message.senderUserId === owner && item.message.authorKind === "USER" ? "is-own" : "is-peer"}`}
            >
              {item.message.authorKind !== "USER" ? (
                <Badge tone="info">
                  {t(item.message.authorKind === "SUPPORT" ? "Customer support" : "System")}
                </Badge>
              ) : item.message.senderUserId !== owner ? (
                <span className="c2c-message-sender">{conversation.peer.nickname}</span>
              ) : null}
              <div className="c2c-message-bubble">
                {item.message.text ? <p>{item.message.text}</p> : null}
                {item.message.attachment ? (
                  <ChatAttachment owner={owner} attachment={item.message.attachment} />
                ) : null}
              </div>
              <div className="c2c-message-meta">
                <time dateTime={item.at}>{time(item.at)}</time>
                {item.message.senderUserId === owner ? (
                  <span>
                    {chat.reads.some(
                      (read) =>
                        read.userId === conversation.peer.userId &&
                        BigInt(read.messageId) >= BigInt(item.message.messageId),
                    )
                      ? t("Read")
                      : t("Sent")}
                  </span>
                ) : null}
              </div>
            </article>
          )
        })}
      </div>
      {!atBottom ? (
        <button
          className="c2c-jump"
          type="button"
          onClick={() => {
            bottom.current = true
            setAtBottom(true)
            scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
            void chat.markRead()
          }}
        >
          {t("Latest messages")} ↓
        </button>
      ) : null}
      <ChatComposer
        owner={owner}
        conversation={conversation}
        onSent={(message) => {
          bottom.current = true
          setAtBottom(true)
          chat.sent(message)
        }}
      />
      {showOrder && conversation.orderId ? (
        <OrderDialog
          owner={owner}
          orderId={conversation.orderId}
          onOrderUpdated={(updated) => {
            setLiveOrder(updated)
            setOrderRev((v) => v + 1)
            onRefreshList()
          }}
          onClose={() => setShowOrder(false)}
        />
      ) : null}
      <C2cOrderConfirmModal
        open={confirmPaidOpen}
        action="paid"
        order={
          liveOrder
            ? {
                orderId: liveOrder.orderId,
                fiatAmount: liveOrder.fiatAmount,
                fiat: liveOrder.market.fiat,
                quantity: liveOrder.quantity,
                asset: liveOrder.market.asset,
                payment: liveOrder.payment ?? null,
              }
            : null
        }
        loading={orderBusy}
        onConfirm={executeMarkPaid}
        onCancel={() => setConfirmPaidOpen(false)}
      />
    </section>
  )
}

function NewConversationDialog({
  opening,
  onClose,
  onStart,
}: {
  readonly opening: boolean
  readonly onClose: () => void
  readonly onStart: (
    target: { orderId: string } | { targetUserId: string },
  ) => Promise<string | null>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [kind, setKind] = useState<"order" | "merchant">("order")
  const [value, setValue] = useState("")
  const [error, setError] = useState("")
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const valid =
    kind === "order"
      ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim())
      : /^[1-9]\d{0,18}$/.test(value.trim())
  return (
    <dialog ref={dialog} className="c2c-dialog" aria-labelledby="c2c-new-title" onCancel={onClose}>
      <header>
        <h2 id="c2c-new-title">{t("New conversation")}</h2>
        <IconButton label={t("Close dialog")} onClick={onClose}>
          <X size={19} />
        </IconButton>
      </header>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (valid)
            void onStart(
              kind === "order" ? { orderId: value.trim() } : { targetUserId: value.trim() },
            ).then((message) => {
              if (message) setError(message)
            })
        }}
      >
        <div className="c2c-select-field">
          <span>{t("Conversation type")}</span>
          <DropdownSelect
            aria-label={t("Conversation type")}
            value={kind}
            onChange={(event) => {
              setKind(event.target.value === "order" ? "order" : "merchant")
              setValue("")
            }}
          >
            <option value="order">{t("Order")}</option>
            <option value="merchant">{t("Merchant consultation")}</option>
          </DropdownSelect>
        </div>
        <label>
          {t(kind === "order" ? "Order ID" : "Merchant UID")}
          <input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            required
            maxLength={kind === "order" ? 36 : 19}
            autoComplete="off"
          />
        </label>
        <p>
          {t(
            "Only order participants can join its conversation. Consultations follow the recipient's privacy settings.",
          )}
        </p>
        {error ? (
          <p className="c2c-error" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" loading={opening} disabled={!valid}>
          {t("Open conversation")}
        </Button>
      </form>
    </dialog>
  )
}

function OrderDialog({
  owner,
  orderId,
  onOrderUpdated,
  onClose,
}: {
  readonly owner: string
  readonly orderId: string
  readonly onOrderUpdated?: (order: C2cOrder) => void
  readonly onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [order, setOrder] = useState<C2cOrder | null>(null)
  const [error, setError] = useState("")
  const [attempt, setAttempt] = useState(0)
  const [acting, setActing] = useState(false)
  const [receivedMoney, setReceivedMoney] = useState(false)
  const [emailCode, setEmailCode] = useState("")
  const [totpCode, setTotpCode] = useState("")
  const [copiedKey, setCopiedKey] = useState("")
  const [toast, setToast] = useState<FloatingToastData | null>(null)

  const copyField = (key: string, value: string) => {
    void navigator.clipboard.writeText(value).then(
      () => {
        setCopiedKey(key)
        setTimeout(() => setCopiedKey((curr) => (curr === key ? "" : curr)), 1600)
      },
      () => setToast({ id: Date.now(), message: t("复制失败，请手动复制"), tone: "error" }),
    )
  }

  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  useEffect(() => {
    const abort = new AbortController()
    setError("")
    void loadC2cOrder(owner, orderId, abort.signal)
      .then((value) => {
        if (!abort.signal.aborted) setOrder(value)
      })
      .catch((failure: unknown) => {
        if (!abort.signal.aborted)
          setError(failure instanceof Error ? failure.message : t("Unable to load order."))
      })
    return () => abort.abort()
  }, [owner, orderId, attempt])

  const runOrderAction = async (
    action: () => Promise<unknown>,
    successMsg: string,
    optimisticConfirm = false,
  ) => {
    if (acting) return
    setActing(true)
    try {
      const res = await action()
      const parsed = C2cOrderSchema.safeParse(res)
      if (parsed.success) {
        setOrder(parsed.data)
        onOrderUpdated?.(parsed.data)
      } else if (optimisticConfirm && order) {
        const next = { ...order, buyerConfirmedReceipt: true }
        setOrder(next)
        onOrderUpdated?.(next)
      } else {
        setAttempt((v) => v + 1)
      }
      setToast({ id: Date.now(), message: successMsg, tone: "success" })
    } catch (failure: unknown) {
      setToast({
        id: Date.now(),
        message: failure instanceof Error ? failure.message : t("操作失败"),
        tone: "error",
      })
    } finally {
      setActing(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="c2c-dialog"
      aria-labelledby="c2c-order-title"
      onCancel={onClose}
    >
      <FloatingToast toast={toast} onDismiss={() => setToast(null)} />
      <header>
        <h2 id="c2c-order-title">{t("Order details")}</h2>
        <IconButton label={t("Close dialog")} onClick={onClose}>
          <X size={19} />
        </IconButton>
      </header>
      {error ? (
        <StateView kind="error" message={error} retry={() => setAttempt((value) => value + 1)} />
      ) : !order ? (
        <StateView kind="loading" message="Loading…" />
      ) : (
        <>
          <Badge
            tone={
              order.status === "COMPLETED"
                ? "positive"
                : order.status === "APPEALED"
                  ? "negative"
                  : "info"
            }
          >
            {c2cStatusLabel(order.status, order.status)}
          </Badge>
          <dl>
            <dt>{t("Order ID")}</dt>
            <dd className="c2c-dialog-copy-dd mono">
              <span>{order.orderId}</span>
              <button
                type="button"
                className="c2c-od-copy-mini"
                aria-label={t("复制订单编号")}
                onClick={() => copyField("orderId", order.orderId)}
              >
                {copiedKey === "orderId" ? <Check size={12} /> : <Copy size={12} />}
              </button>
            </dd>
            <dt>{t("Amount")}</dt>
            <dd className="mono">
              {formatC2cFiat(order.fiatAmount)} {order.market.fiat}
            </dd>
            <dt>{t("Quantity")}</dt>
            <dd className="mono">
              {formatC2cQty(order.quantity)} {order.market.asset}
            </dd>
            <dt>{t("Price")}</dt>
            <dd className="mono">
              {formatC2cFiat(order.price)} {order.market.fiat}
            </dd>
            <dt>{t("Buyer fee")}</dt>
            <dd className="mono">
              {formatC2cQty(unitsToDecimal(order.buyerFeeUnits, order.market.assetScale))}{" "}
              {order.market.asset}
            </dd>
            <dt>{t("Buyer receives")}</dt>
            <dd className="mono">
              {formatC2cQty(unitsToDecimal(order.buyerReceivesUnits, order.market.assetScale))}{" "}
              {order.market.asset}
            </dd>
          </dl>
          {order.payment ? (
            <div className="c2c-dialog-section">
              <h3>{t("收款资料")}</h3>
              <dl>
                <dt>{t("收款姓名")}</dt>
                <dd className="c2c-dialog-copy-dd">
                  <span>{order.payment.holderName}</span>
                  <button
                    type="button"
                    className="c2c-od-copy-mini"
                    aria-label={t("复制收款姓名")}
                    onClick={() => copyField("holder", order.payment?.holderName ?? "")}
                  >
                    {copiedKey === "holder" ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                </dd>
                <dt>{t("收款账号")}</dt>
                <dd className="c2c-dialog-copy-dd mono">
                  <span>{order.payment.accountNumber}</span>
                  <button
                    type="button"
                    className="c2c-od-copy-mini"
                    aria-label={t("复制收款账号")}
                    onClick={() => copyField("account", order.payment?.accountNumber ?? "")}
                  >
                    {copiedKey === "account" ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                </dd>
                {order.payment.bankName ? (
                  <>
                    <dt>{t("开户银行")}</dt>
                    <dd className="c2c-dialog-copy-dd">
                      <span>{order.payment.bankName}</span>
                      <button
                        type="button"
                        className="c2c-od-copy-mini"
                        aria-label={t("复制开户银行")}
                        onClick={() => copyField("bank", order.payment?.bankName ?? "")}
                      >
                        {copiedKey === "bank" ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                    </dd>
                  </>
                ) : null}
                <dt>{t("收款方式")}</dt>
                <dd>{c2cPaymentMethodLabel(order.payment.methodCode)}</dd>
                <dt>{t("结算币种")}</dt>
                <dd>{c2cFiatLabel(order.payment.fiat)}</dd>
              </dl>
            </div>
          ) : null}
          {order.status === "PAYMENT_PENDING" && order.buyerUserId === owner ? (
            <div className="c2c-dialog-actions">
              <Button
                tone="primary"
                loading={acting}
                onClick={() =>
                  void runOrderAction(
                    () => c2cWrite(owner, `/orders/${order.orderId}/paid`, { proofId: null }),
                    t("已标记付款，等待卖家放币"),
                  )
                }
              >
                {t("我已付款，通知卖家")}
              </Button>
            </div>
          ) : null}
          {order.status === "PAID" && order.sellerUserId === owner ? (
            <div className="c2c-dialog-section c2c-dialog-release">
              <h3>{t("确认收款并放币")}</h3>
              <label className="c2c-check">
                <input
                  type="checkbox"
                  checked={receivedMoney}
                  onChange={(event) => setReceivedMoney(event.target.checked)}
                />
                <span>{t("我已核对收款账户实际到账本订单款项")}</span>
              </label>
              <div className="c2c-dialog-verify-row">
                <input
                  placeholder={t("邮箱验证码")}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  value={emailCode}
                  onChange={(event) => setEmailCode(event.target.value)}
                />
                <Button
                  tone="outline"
                  disabled={acting}
                  onClick={() =>
                    void challengeC2c(owner)
                      .then(() =>
                        setToast({ id: Date.now(), message: t("验证码已发送"), tone: "success" }),
                      )
                      .catch((err: unknown) =>
                        setToast({
                          id: Date.now(),
                          message: err instanceof Error ? err.message : t("发送失败"),
                          tone: "error",
                        }),
                      )
                  }
                >
                  {t("获取验证码")}
                </Button>
              </div>
              <input
                placeholder={t("验证器验证码（如已绑定）")}
                autoComplete="one-time-code"
                inputMode="numeric"
                value={totpCode}
                onChange={(event) => setTotpCode(event.target.value)}
              />
              <div className="c2c-dialog-actions">
                <Button
                  tone="primary"
                  loading={acting}
                  disabled={!receivedMoney}
                  onClick={() =>
                    void runOrderAction(
                      () =>
                        c2cWrite(owner, `/orders/${order.orderId}/release`, {
                          emailCode,
                          totpCode,
                        }),
                      t("已确认收款并放币"),
                    )
                  }
                >
                  <ShieldCheck size={15} aria-hidden="true" />
                  {t("我已收到钱，确认放币")}
                </Button>
              </div>
            </div>
          ) : null}
          {(order.status === "RELEASE_PENDING" || order.status === "COMPLETED") &&
          order.buyerUserId === owner ? (
            <div className="c2c-dialog-actions">
              {order.buyerConfirmedReceipt ? (
                <span className="c2c-confirmed-pill">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  {t("已确认收到资产")}
                </span>
              ) : (
                <Button
                  tone="primary"
                  loading={acting}
                  onClick={() =>
                    void runOrderAction(
                      () => confirmC2cReceived(owner, order.orderId),
                      t("已确认收到资产"),
                      true,
                    )
                  }
                >
                  <CheckCircle2 size={15} aria-hidden="true" />
                  {t("我已收到")}
                </Button>
              )}
            </div>
          ) : null}
          {order.terms ? (
            <>
              <h3>{t("Trading terms")}</h3>
              <p className="c2c-terms">{order.terms}</p>
            </>
          ) : null}
        </>
      )}
    </dialog>
  )
}

const statuses: Record<string, string> = {
  RESERVING: "Securing funds",
  PAYMENT_PENDING: "Awaiting payment",
  PAID: "Buyer marked as paid",
  RELEASE_PENDING: "Releasing funds",
  COMPLETED: "Completed",
  REFUND_PENDING: "Refunding",
  CANCELED: "Canceled",
  EXPIRED: "Expired",
  APPEALED: "Under appeal",
  FAILED: "Failed",
}
export const orderStatus = (status: string) => t(statuses[status] ?? status)
const events: Record<string, string> = {
  ORDER_CREATED: "Order created",
  ESCROW_CONFIRMED: "Funds secured",
  BUYER_MARKED_PAID: "The buyer marked the order as paid. Confirm receipt separately.",
  SELLER_CONFIRMED_RECEIPT: "The seller requested release",
  BUYER_CONFIRMED_RECEIPT: "买方已确认收到资产",
  COMPLETED: "Order completed",
  CANCELED: "Order canceled",
  EXPIRED: "Order expired",
  APPEAL_OPENED: "An appeal was opened",
  APPEAL_RELEASE_APPROVED: "The appeal was resolved",
  APPEAL_REFUND_APPROVED: "The appeal was resolved",
}
const orderEvent = (type: string) => t(events[type] ?? "Order status updated")
function time(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString(document.documentElement.lang || undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
}
