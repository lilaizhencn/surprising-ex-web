import { ArrowLeftRight, ClipboardList, MessageCircle, Store, Wallet } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { z } from "zod"
import {
  type C2cConversation,
  loadC2cConversations,
  loadC2cStatus,
  startC2cConversation,
} from "../../api/c2c"
import {
  adDetailSchema,
  adSchema,
  bondSchema,
  type C2cAd,
  type C2cPendingTrade,
  type C2cQuote,
  type C2cTradingOrder,
  c2cAccounts,
  c2cBond,
  c2cMarkets,
  c2cMe,
  c2cMyAds,
  c2cRead,
  c2cTradingOrders,
  c2cWrite,
  challengeC2c,
  clearTrade,
  confirmC2cReceived,
  loadPendingTrade,
  prepareTrade,
  quoteSchema,
  tradeReceipt,
  type Verification,
} from "../../api/c2cTrading"
import { useConfirmDialog } from "../../components/ui/ConfirmDialog"
import { FloatingToast } from "../../components/ui/FloatingToast"
import { t, tf } from "../../i18n"
import { useSession } from "../../state/session"
import { C2cAccountsTab } from "./C2cAccountsTab"
import { C2cMarketPreview } from "./C2cMarketPreview"
import { C2cMarketTab } from "./C2cMarketTab"
import { C2cMerchantTab } from "./C2cMerchantTab"
import { C2cOrderPanel } from "./C2cOrderPanel"
import { type C2cOrderScope, C2cOrdersTab } from "./C2cOrdersTab"
import { C2cPage } from "./C2cPage"
import "./c2c.css"

type Tab = "market" | "orders" | "merchant" | "accounts" | "messages"
export function C2cTradingPage() {
  const session = useSession()
  return session ? (
    <C2cTradingHome key={String(session.user.userId)} owner={String(session.user.userId)} />
  ) : location.pathname.endsWith("/messages") ? (
    <C2cPage />
  ) : (
    <C2cMarketPreview />
  )
}
function C2cTradingHome({ owner }: { owner: string }) {
  const [tab, setTab] = useState<Tab>(
    location.pathname.endsWith("/messages") ? "messages" : "market",
  )
  const [conversation, setConversation] = useState<C2cConversation | undefined>()
  const [unreadChatCount, setUnreadChatCount] = useState(0)
  const [workspaceBusy, setWorkspaceBusy] = useState(false)
  const workspaceLock = useRef(false)
  const changeBusy = useCallback((value: boolean) => {
    workspaceLock.current = value
    setWorkspaceBusy(value)
  }, [])
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    const abort = new AbortController()
    const syncUnread = () => {
      void loadC2cConversations(owner, "", 0, abort.signal)
        .then((page) => {
          if (abort.signal.aborted) return
          const total = page.items.reduce((sum, item) => sum + Number(item.unreadCount ?? 0), 0)
          setUnreadChatCount(total)
        })
        .catch(() => {})
    }
    syncUnread()
    const timer = window.setInterval(syncUnread, 15_000)
    return () => {
      abort.abort()
      window.clearInterval(timer)
    }
  }, [owner, tab])
  const chat = async (orderId: string) => {
    try {
      const room = await startC2cConversation(owner, { orderId })
      if (active.current) {
        setConversation(room)
        setTab("messages")
      }
    } catch (failure) {
      throw new Error(t("订单消息暂不可用，请稍后重试。"), { cause: failure })
    }
  }
  return (
    <div className="container section c2c-trading">
      <nav className="c2c-trading-tabs" aria-label={t("C2C 功能")}>
        {(
          [
            ["market", "自选交易", ArrowLeftRight],
            ["orders", "我的订单", ClipboardList],
            ["merchant", "商家中心", Store],
            ["accounts", "收款账户", Wallet],
            ["messages", "消息", MessageCircle],
          ] as const
        ).map(([key, title, Icon]) => (
          <button
            type="button"
            key={key}
            disabled={workspaceBusy}
            aria-pressed={tab === key}
            onClick={() => {
              if (!workspaceLock.current) setTab(key)
            }}
          >
            <Icon size={14} aria-hidden="true" />
            <span>{t(title)}</span>
            {key === "messages" && unreadChatCount > 0 ? (
              <span className="c2c-tab-unread-badge mono">
                {unreadChatCount > 99 ? "99+" : unreadChatCount}
              </span>
            ) : null}
          </button>
        ))}
      </nav>
      {tab === "messages" ? (
        <C2cPage {...(conversation ? { initialConversation: conversation } : {})} />
      ) : null}
      <div hidden={tab === "messages"}>
        <TradingWorkspace
          key={owner}
          owner={owner}
          tab={tab}
          setTab={setTab}
          chat={chat}
          onBusyChange={changeBusy}
        />
      </div>
    </div>
  )
}
function TradingWorkspace({
  owner,
  tab,
  setTab,
  chat,
  onBusyChange,
}: {
  owner: string
  tab: Tab
  setTab: (tab: Tab) => void
  chat: (orderId: string) => Promise<void>
  onBusyChange: (busy: boolean) => void
}) {
  const { confirm, dialog } = useConfirmDialog()
  const [runtime, setRuntime] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState("")
  const [readReady, setReadReady] = useState<Record<string, boolean>>({})
  const [readErrors, setReadErrors] = useState<Record<string, string>>({})
  const [adsLoading, setAdsLoading] = useState(false),
    [adsError, setAdsError] = useState("")
  const [accountPage, setAccountPage] = useState(0)
  const [adOffset, setAdOffset] = useState(0),
    [adMore, setAdMore] = useState(false)
  const [orderOffset, setOrderOffset] = useState(0),
    [orderMore, setOrderMore] = useState(false)
  const [orderScope, setOrderScope] = useState<C2cOrderScope>("ONGOING")
  const [unblockOpen, setUnblockOpen] = useState(false)
  const [unblockReason, setUnblockReason] = useState("")
  const [available, setAvailable] = useState(false)
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof c2cMarkets>> | null>(null)
  const [accounts, setAccounts] = useState<Awaited<ReturnType<typeof c2cAccounts>>["items"]>([])
  const [me, setMe] = useState<Awaited<ReturnType<typeof c2cMe>> | null>(null)
  const [bond, setBond] = useState<Awaited<ReturnType<typeof c2cBond>> | null>(null)
  const [ads, setAds] = useState<C2cAd[]>([]),
    [ownAds, setOwnAds] = useState<C2cAd[]>([]),
    [orders, setOrders] = useState<C2cTradingOrder[]>([])
  const [marketId, setMarketId] = useState(""),
    [side, setSide] = useState<"BUY" | "SELL">("BUY")
  const [minAmount, setMinAmount] = useState(""),
    [maxAmount, setMaxAmount] = useState(""),
    [method, setMethod] = useState("")
  const [revision, setRevision] = useState(0),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<C2cAd | null>(null),
    [order, setOrder] = useState<string | null>(null),
    [quote, setQuote] = useState<C2cQuote | null>(null)
  const [quantity, setQuantity] = useState(""),
    [payment, setPayment] = useState("")
  const [verification, setVerification] = useState<Verification>({ emailCode: "", totpCode: "" })
  const [pendingSnapshot] = useState(() => {
    try {
      return { pending: loadPendingTrade(owner), error: "" }
    } catch {
      return {
        pending: null,
        error: t("本地原请求无法读取，请恢复存储后重新核对；确认前不能新建订单或广告。"),
      }
    }
  })
  const [pendingError, setPendingError] = useState(pendingSnapshot.error)
  const [pending, setPending] = useState<C2cPendingTrade | null>(pendingSnapshot.pending),
    [receiptState, setReceiptState] = useState("")
  const live = useRef(true),
    operation = useRef(false)
  const reading = useRef(false),
    offersReading = useRef(false)
  const confirmationPanel = useRef<HTMLElement>(null),
    orderTrigger = useRef<HTMLButtonElement | null>(null),
    pageHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (selected) {
      confirmationPanel.current?.focus({ preventScroll: true })
      confirmationPanel.current?.scrollIntoView({ block: "start" })
    }
  }, [selected])
  const closeOrder = () => {
    setOrder(null)
    setNotice("")
    setError("")
    requestAnimationFrame(() => {
      if (orderTrigger.current?.isConnected) orderTrigger.current.focus()
      else pageHeading.current?.focus()
    })
  }
  const [quoteDeadline, setQuoteDeadline] = useState<number | null>(null),
    [quoteExpired, setQuoteExpired] = useState(false)
  const market = catalog?.markets.find((row) => row.marketId === marketId)
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  useEffect(() => () => onBusyChange(false), [onBusyChange])
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  useEffect(() => {
    const abort = new AbortController()
    reading.current = true
    setLoading(true)
    setLoadError("")
    void Promise.allSettled([
      loadC2cStatus(abort.signal),
      c2cMarkets(owner, abort.signal),
      c2cAccounts(owner, abort.signal),
      c2cMe(owner, abort.signal),
      c2cBond(owner, abort.signal),
      c2cMyAds(owner, abort.signal),
      c2cTradingOrders(owner, abort.signal, orderOffset, orderScope),
    ])
      .then(async ([statusRes, markets, a, profile, b, mine, history]) => {
        if (abort.signal.aborted) return
        if (statusRes.status === "fulfilled") {
          setRuntime(statusRes.value.runtimeEnabled)
          setAvailable(statusRes.value.available)
          if (!statusRes.value.runtimeEnabled) return
        } else {
          setLoadError(message(statusRes.reason))
          return
        }
        const values = [markets, a, profile, b, mine, history] as const
        const names = ["catalog", "accounts", "me", "bond", "ownAds", "orders"]
        setReadReady(
          Object.fromEntries(
            values.map((value, index) => [names[index], value.status === "fulfilled"]),
          ),
        )
        setReadErrors(
          Object.fromEntries(
            values.flatMap((value, index) =>
              value.status === "rejected" ? [[names[index], message(value.reason)]] : [],
            ),
          ),
        )
        if (markets.status === "fulfilled") {
          setCatalog(markets.value)
          setMarketId((old) =>
            markets.value.markets.some((row) => row.marketId === old)
              ? old
              : markets.value.markets[0]?.marketId || "",
          )
        }
        if (a.status === "fulfilled") setAccounts(a.value.items)
        if (profile.status === "fulfilled") setMe(profile.value)
        if (b.status === "fulfilled") setBond(b.value)
        if (mine.status === "fulfilled") setOwnAds(mine.value.items)
        if (history.status === "fulfilled") {
          if (
            history.value.items.some(
              (row) => row.buyerUserId !== owner && row.sellerUserId !== owner,
            )
          )
            throw Error(t("订单列表归属不匹配"))
          setOrders(history.value.items)
          setOrderMore(history.value.hasMore)
        }
        try {
          const pendingBond = sessionStorage.getItem(`surprising.c2c.bond.${owner}`)
          if (pendingBond && b.status === "fulfilled") {
            const known =
              b.value.bond?.requestId === pendingBond
                ? b.value
                : await c2cRead(
                    owner,
                    `/me/merchant-bond?requestId=${encodeURIComponent(pendingBond)}`,
                    bondSchema,
                    abort.signal,
                  )
            if (known.bond && !abort.signal.aborted)
              sessionStorage.removeItem(`surprising.c2c.bond.${owner}`)
          }
        } catch (failure) {
          if (!abort.signal.aborted) {
            setReadReady((value) => ({ ...value, bond: false }))
            setReadErrors((value) => ({ ...value, bond: message(failure) }))
          }
        }
      })
      .catch((failure: unknown) => {
        if (!abort.signal.aborted) setLoadError(message(failure))
      })
      .finally(() => {
        if (!abort.signal.aborted) {
          reading.current = false
          setLoading(false)
        }
      })
    return () => {
      abort.abort()
      reading.current = false
    }
  }, [owner, revision, orderOffset, orderScope])
  useEffect(() => {
    if (tab !== "market" || !marketId || !available) {
      setAds([])
      setAdsLoading(false)
      setAdMore(false)
      return
    }
    const abort = new AbortController()
    offersReading.current = true
    setAdsLoading(true)
    setAdsError("")
    const query = new URLSearchParams({
      marketId,
      side,
      limit: "20",
      offset: String(adOffset),
      ...(minAmount && minAmount === maxAmount ? { amount: minAmount } : {}),
      ...(method ? { methodCode: method } : {}),
    })
    const timer = setTimeout(() => {
      void c2cRead(
        owner,
        `/ads?${query}`,
        z.object({
          items: z
            .array(adSchema)
            .max(20)
            .refine((rows) => new Set(rows.map((row) => row.adId)).size === rows.length),
          hasMore: z.boolean(),
          offset: z.number().int().nonnegative(),
        }),
        abort.signal,
      )
        .then((page) => {
          if (
            page.offset !== adOffset ||
            page.items.some(
              (row) =>
                row.market.marketId !== marketId || row.side !== (side === "BUY" ? "SELL" : "BUY"),
            )
          )
            throw Error(t("广告响应与当前市场或方向不匹配，请重新查询"))
          if (!abort.signal.aborted) {
            setAds(page.items)
            setAdMore(page.hasMore)
          }
        })
        .catch((failure: unknown) => {
          if (!abort.signal.aborted) {
            setAds([])
            setAdMore(false)
            setAdsError(message(failure))
          }
        })
        .finally(() => {
          if (!abort.signal.aborted) {
            offersReading.current = false
            setAdsLoading(false)
          }
        })
    }, 200)
    return () => {
      abort.abort()
      clearTimeout(timer)
      offersReading.current = false
    }
  }, [owner, tab, marketId, side, minAmount, maxAmount, method, revision, available, adOffset])
  useEffect(() => {
    setError("")
    setNotice("")
    setSelected(null)
    setQuote(null)
    setOrder(null)
    setVerification({ emailCode: "", totpCode: "" })
  }, [tab])
  useEffect(() => {
    if (quoteDeadline === null) {
      setQuoteExpired(false)
      return
    }
    setQuoteExpired(performance.now() >= quoteDeadline)
    const timer = setTimeout(
      () => setQuoteExpired(true),
      Math.max(0, quoteDeadline - performance.now()),
    )
    return () => clearTimeout(timer)
  }, [quoteDeadline])
  const act = async (action: () => Promise<unknown>, success = t("操作已提交，请刷新确认进度")) => {
    if (operation.current) return
    operation.current = true
    onBusyChange(true)
    setBusy(true)
    setError("")
    setNotice("")
    try {
      await action()
      if (live.current) {
        setNotice(success)
        refresh()
      }
    } catch (failure) {
      if (live.current) setError(message(failure))
    } finally {
      operation.current = false
      onBusyChange(false)
      if (live.current) {
        setBusy(false)
        setVerification({ emailCode: "", totpCode: "" })
      }
    }
  }
  const confirmReceipt = async (original: C2cPendingTrade) => {
    const receipt = await tradeReceipt(owner, original)
    if (!live.current) return
    setReceiptState(receipt.status)
    if (["SUCCEEDED", "REJECTED"].includes(receipt.status)) {
      clearTrade(owner)
      setPending(null)
      if (receipt.status === "REJECTED" && receipt.errorCode !== "REQUEST_STOPPED")
        throw Error(receipt.message || t("原请求未成交，请刷新后重新操作"))
      if (original.kind === "ORDER_CREATE" && receipt.resultId) {
        if (live.current) {
          setSelected(null)
          setQuote(null)
          void chat(receipt.resultId)
        }
      }
    }
    refresh()
  }
  const sendOriginal = async (original: C2cPendingTrade) => {
    await c2cWrite(owner, original.kind === "ORDER_CREATE" ? "/orders" : "/ads", {
      ...original.body,
      verification,
    })
    await confirmReceipt(original)
  }
  const submit = async (kind: C2cPendingTrade["kind"], input: Record<string, unknown>) => {
    if (pendingError) throw Error(pendingError)
    if (
      kind === "ORDER_CREATE" &&
      (!quote?.valid || quoteDeadline === null || performance.now() >= quoteDeadline)
    )
      throw Error(t("报价已失效，请重新获取报价后确认"))
    if (kind === "ORDER_CREATE" && quote) {
      const current = await c2cRead(owner, `/quotes/${quote.quoteId}`, quoteSchema)
      if (
        !current.valid ||
        current.quoteId !== quote.quoteId ||
        current.ownerUserId !== owner ||
        current.adId !== selected?.adId ||
        current.paymentAccountId !== payment ||
        current.market.marketId !== selected.market.marketId ||
        performance.now() >= (quoteDeadline ?? 0)
      ) {
        setQuote(null)
        throw Error(t("报价或收款方式已变更，请重新获取报价"))
      }
    }
    const original = await prepareTrade(owner, kind, input)
    if (live.current) {
      setPending(original)
      setReceiptState("")
    }
    await sendOriginal(original)
  }
  const choose = async (ad: C2cAd) => {
    const detail = await c2cRead(owner, `/ads/${ad.adId}`, adDetailSchema)
    if (
      detail.adId !== ad.adId ||
      detail.market.marketId !== ad.market.marketId ||
      detail.side !== ad.side
    )
      throw Error(t("广告详情归属不匹配，请重新选择"))
    if (!live.current) return
    setSelected(detail)
    setQuote(null)
    setVerification({ emailCode: "", totpCode: "" })
    setQuantity("")
    setPayment(
      ad.side === "SELL"
        ? detail.paymentOptions?.[0]?.accountId || ""
        : accounts.find(
            (a) =>
              a.status === "APPROVED" &&
              a.fiat === ad.market.fiat &&
              detail.methodCodes.includes(a.methodCode),
          )?.accountId || "",
    )
  }
  const field = (
    label: string,
    value: string,
    update: (value: string) => void,
    extra: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label>
      {label}
      <input {...extra} value={value} onChange={(event) => update(event.target.value)} />
    </label>
  )
  const clearOfferSelection = () => {
    setAds([])
    setAdsLoading(true)
    setAdsError("")
    setAdOffset(0)
    setSelected(null)
    setQuote(null)
    setVerification({ emailCode: "", totpCode: "" })
  }
  const required = order
    ? []
    : tab === "orders"
      ? ["orders"]
      : tab === "market"
        ? ["catalog"]
        : tab === "accounts"
          ? ["catalog", "accounts"]
          : ["catalog", "accounts", "me", "bond", "ownAds"]
  const canStake =
    !!bond?.policy.configured &&
    ["PENDING", "APPROVED"].includes(me?.merchant?.status || "") &&
    (!bond?.bond || ["FAILED", "RETURNED"].includes(bond.bond.status))
  const accountPages = Math.max(1, Math.ceil(accounts.length / 8))
  const currentAccountPage = Math.min(accountPage, accountPages - 1)
  const workspaceReady =
    !!order || (runtime === true && !loadError && required.every((name) => readReady[name]))
  const workspaceErrors = required.map((name) => readErrors[name]).filter(Boolean)
  const verify = (
    <div className="c2c-form-row">
      <button
        type="button"
        disabled={busy}
        onClick={() => void act(() => challengeC2c(owner), t("验证码已发送"))}
      >
        {t("获取资金验证码")}
      </button>
      {field(
        t("邮箱验证码"),
        verification.emailCode,
        (emailCode) => setVerification({ ...verification, emailCode }),
        { autoComplete: "one-time-code", inputMode: "numeric" },
      )}
      {field(
        t("验证器验证码（已绑定时）"),
        verification.totpCode,
        (totpCode) => setVerification({ ...verification, totpCode }),
        { inputMode: "numeric" },
      )}
    </div>
  )
  const title = (
    <>
      {me?.blacklisted && (
        <div className="c2c-reject-banner c2c-blacklist-banner" role="alert">
          <div>
            <strong>{t("C2C 下单已受限")}：</strong>
            <span>
              {me.blacklistReason ||
                t("由于您累计超过一次 C2C 订单付款超时未确认，当前仅可查看，不可发起下单。")}
            </span>
            {me.unblockAppealStatus === "PENDING" && <span> {t("（解除申请审核中）")}</span>}
            {me.unblockAppealStatus === "REJECTED" && me.unblockReviewNote && (
              <span>
                {" "}
                {t("（上次申请未通过：")}
                {me.unblockReviewNote}
                {t("）")}
              </span>
            )}
          </div>
          {me.unblockAppealStatus !== "PENDING" && (
            <button
              type="button"
              className="c2c-deposit-btn"
              onClick={() => {
                setUnblockReason("")
                setUnblockOpen(true)
              }}
            >
              {t("申请解除")}
            </button>
          )}
        </div>
      )}
      <FloatingToast
        toast={
          error
            ? { id: error.length + 1, message: error, tone: "error" }
            : loadError
              ? { id: loadError.length + 2, message: loadError, tone: "error" }
              : notice
                ? { id: notice.length + 3, message: notice, tone: "success" }
                : null
        }
        onDismiss={() => {
          setError("")
          setLoadError("")
          setNotice("")
        }}
      />
      {pendingError && (
        <div className="c2c-panel">
          <p role="alert" className="c2c-error">
            {pendingError}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              try {
                setPending(loadPendingTrade(owner))
                setPendingError("")
              } catch {
                setPendingError(t("本地原请求仍不可用，请先恢复存储后重试。"))
              }
            }}
          >
            {t("重新读取本地请求")}
          </button>
        </div>
      )}
      {pending && (
        <div className="c2c-panel">
          <p>
            {t("原请求结果")}
            {receiptState ? `：${receiptState}` : t("待确认")}
            {t("，请先查询，勿另建订单或广告。")}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void act(() => confirmReceipt(pending), t("已查询原请求"))}
          >
            {t("查询原请求")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (operation.current) return
              void confirm({
                title: t("确认停止尚未开始的原请求？"),
                description: tf("请求：{p0}\n该操作不会取消已经接收的交易。", {
                  p0: pending.requestKey,
                }),
                confirmLabel: t("停止未开始的请求"),
                danger: true,
              }).then((ok) => {
                if (!ok) return
                void act(async () => {
                  await c2cWrite(owner, `/submissions/${pending.requestKey}/stop`, {
                    kind: pending.kind,
                    requestHash: pending.requestHash,
                  })
                  await confirmReceipt(pending)
                }, t("已查询并停止尚未开始的原请求"))
              })
            }}
          >
            {t("停止未开始的请求")}
          </button>
          {receiptState === "UNKNOWN" && (
            <>
              {verify}
              <button
                type="button"
                disabled={busy}
                onClick={() => void act(() => sendOriginal(pending))}
              >
                {t("按原请求重试")}
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
  if (runtime === false)
    return (
      <section>
        <p className="c2c-panel" role="status">
          {t("C2C 暂未开放")}
        </p>
      </section>
    )
  return (
    <section className="c2c-trading-body" ref={pageHeading} tabIndex={-1}>
      {title}
      {!workspaceReady && (workspaceErrors.length > 0 || Boolean(loadError)) && (
        <div className="c2c-panel" role="alert">
          {workspaceErrors.length ? (
            <>
              <p>{t("当前业务资料暂不可用，请刷新后继续。")}</p>
              {workspaceErrors.map((error, index) => (
                <p key={required[index]}>{error}</p>
              ))}
            </>
          ) : (
            <p>{t("读取未完成，请重试，当前数据未用于操作。")}</p>
          )}
        </div>
      )}
      <fieldset className="c2c-trading-workspace" disabled={busy || !workspaceReady}>
        {order && (
          <C2cOrderPanel
            key={order}
            owner={owner}
            orderId={order}
            busy={busy}
            close={closeOrder}
            chat={chat}
            act={act}
          />
        )}
        {!order && tab === "market" && (
          <C2cMarketTab
            owner={owner}
            side={side}
            setSide={setSide}
            busy={busy}
            clearOfferSelection={clearOfferSelection}
            marketId={marketId}
            setMarketId={setMarketId}
            catalog={catalog}
            market={market}
            minAmount={minAmount}
            setMinAmount={setMinAmount}
            maxAmount={maxAmount}
            setMaxAmount={setMaxAmount}
            method={method}
            setMethod={setMethod}
            adsLoading={adsLoading || !workspaceReady}
            ads={ads}
            adsError={adsError}
            refresh={refresh}
            available={available}
            pending={pending}
            pendingError={pendingError}
            act={act}
            choose={choose}
            adMore={adMore}
            adOffset={adOffset}
            setSelected={setSelected}
            setQuote={setQuote}
            setAdOffset={setAdOffset}
            selected={selected}
            confirmationPanel={confirmationPanel}
            setVerification={setVerification}
            quantity={quantity}
            setQuantity={setQuantity}
            payment={payment}
            setPayment={setPayment}
            accounts={accounts}
            readReady={readReady}
            live={live}
            setQuoteDeadline={setQuoteDeadline}
            quote={quote}
            quoteExpired={quoteExpired}
            verify={verify}
            operation={operation}
            submit={submit}
            field={field}
            me={me}
            onGoAccounts={() => setTab("accounts")}
          />
        )}
        {!order && tab === "orders" && (
          <C2cOrdersTab
            owner={owner}
            orders={orders}
            orderScope={orderScope}
            setOrderScope={setOrderScope}
            orderMore={orderMore}
            orderOffset={orderOffset}
            loading={loading || !workspaceReady}
            orderTrigger={orderTrigger}
            setOrder={setOrder}
            setOrders={setOrders}
            setReadReady={setReadReady}
            setOrderOffset={setOrderOffset}
            busy={busy}
            onQuickConfirmReceived={(orderId) => {
              void act(async () => {
                await confirmC2cReceived(owner, orderId)
                setOrders((prev) =>
                  prev.map((item) =>
                    item.orderId === orderId ? { ...item, buyerConfirmedReceipt: true } : item,
                  ),
                )
              }, t("已确认收到资产"))
            }}
          />
        )}
        {!order && tab === "merchant" && (
          <C2cMerchantTab
            owner={owner}
            loading={!workspaceReady && !workspaceErrors.length && !loadError}
            me={me}
            bond={bond}
            canStake={canStake}
            busy={busy}
            pending={pending}
            pendingError={pendingError}
            available={available}
            market={market}
            catalog={catalog}
            setMarketId={setMarketId}
            accounts={accounts}
            ownAds={ownAds}
            verification={verification}
            verify={verify}
            operation={operation}
            act={act}
            submit={submit}
          />
        )}
        {!order && tab === "accounts" && (
          <C2cAccountsTab
            owner={owner}
            loading={!workspaceReady && !workspaceErrors.length && !loadError}
            accounts={accounts}
            currentAccountPage={currentAccountPage}
            accountPages={accountPages}
            setAccountPage={setAccountPage}
            busy={busy}
            catalog={catalog}
            market={market}
            marketId={marketId}
            setMarketId={setMarketId}
            verification={verification}
            setVerification={setVerification}
            setError={setError}
            act={act}
            live={live}
            field={field}
          />
        )}
      </fieldset>
      {unblockOpen && (
        <div
          className="c2c-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t("申请解除限制")}
        >
          <div className="c2c-panel c2c-modal">
            <div className="c2c-modal-head">
              <h2>{t("申请解除 C2C 下单限制")}</h2>
              <button
                type="button"
                className="c2c-modal-close"
                onClick={() => setUnblockOpen(false)}
              >
                ×
              </button>
            </div>
            <form
              className="c2c-modal-form"
              onSubmit={(event) => {
                event.preventDefault()
                void act(async () => {
                  await c2cWrite(owner, "/me/unblock-appeal", { reason: unblockReason.trim() })
                  setUnblockOpen(false)
                }, t("解除申请已提交，请等待管理员审核。"))
              }}
            >
              <label className="c2c-modal-textarea">
                <span>{t("说明与承诺")}</span>
                <textarea
                  value={unblockReason}
                  onChange={(event) => setUnblockReason(event.target.value)}
                  minLength={5}
                  maxLength={1000}
                  placeholder={t("请说明超时原因并承诺后续按时付款/确认（至少 5 字）")}
                  required
                />
              </label>
              <div className="c2c-modal-actions">
                <button type="button" onClick={() => setUnblockOpen(false)}>
                  {t("取消")}
                </button>
                <button
                  type="submit"
                  className="c2c-primary"
                  disabled={busy || unblockReason.trim().length < 5}
                >
                  {t("提交申请")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {dialog}
    </section>
  )
}
function message(failure: unknown) {
  return failure instanceof Error ? failure.message : t("操作未完成，请查询后重试")
}
