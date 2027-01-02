import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Shield,
  TrendingUp,
  Wallet,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  loadNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../../api/endpoints"
import type { ApiNotification } from "../../api/types"
import { FloatingToast, type FloatingToastData } from "../../components/ui/FloatingToast"
import { Button, StateView } from "../../components/ui/Primitives"
import { t, useLocale } from "../../i18n"
import { useSession } from "../../state/session"
import "./NotificationsPage.css"

const PAGE_SIZE = 10

export function NotificationsPage() {
  const session = useSession()
  return session ? (
    <AccountNotifications key={String(session.user.userId)} />
  ) : (
    <div className="container section notifications-page">
      <div className="notifications-guest">
        <StateView kind="empty" message="Sign in to view account notifications." />
        <a className="button button-primary" href="/auth/login">
          {t("Go to login")}
        </a>
      </div>
    </div>
  )
}

function formatCompactTime(raw?: string | null): string {
  if (!raw) return "—"
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return raw
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function AccountNotifications() {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")
  const [rows, setRows] = useState<ApiNotification[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [toast, setToast] = useState<FloatingToastData | null>(null)
  const [busy, setBusy] = useState("")
  const [reload, setReload] = useState(0)
  const [categoryFilter, setCategoryFilter] = useState("ALL")
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [page, setPage] = useState(1)
  const writing = useRef(false)
  const pendingNavigationReads = useRef(new Set<string>())
  const lifetime = useRef<AbortController | null>(null)

  const notify = useCallback((message: string, tone: FloatingToastData["tone"] = "error") => {
    setToast({ id: Date.now(), message, tone })
  }, [])

  useEffect(() => {
    const abort = new AbortController()
    lifetime.current = abort
    return () => abort.abort()
  }, [])

  useEffect(() => {
    const abort = new AbortController()
    setRows(null)
    setLoading(true)
    setError("")
    void loadNotifications(false, abort.signal)
      .then(
        (value) => {
          if (!abort.signal.aborted) setRows(value)
        },
        (reason) => {
          if (!abort.signal.aborted) {
            const msg = readError(reason)
            setError(msg)
            notify(msg, "error")
          }
        },
      )
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false)
      })
    return () => abort.abort()
  }, [reload, notify])

  const unreadCount = useMemo(() => rows?.filter((row) => !row.readAt).length ?? 0, [rows])

  const availableCategories = useMemo(() => {
    if (!rows?.length) return []
    return Array.from(new Set(rows.map((row) => row.category)))
  }, [rows])

  const visibleRows = useMemo(() => {
    if (!rows) return []
    return rows.filter((row) => {
      if (unreadOnly && row.readAt) return false
      if (categoryFilter !== "ALL" && row.category !== categoryFilter) return false
      return true
    })
  }, [rows, unreadOnly, categoryFilter])

  const totalCount = visibleRows.length
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pagedRows = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE
    return visibleRows.slice(start, start + PAGE_SIZE)
  }, [visibleRows, currentPage])

  const mark = async (id?: string) => {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || writing.current || loading) return
    writing.current = true
    setBusy(id ?? "all")
    try {
      if (id) {
        const updated = await markNotificationRead(id, signal)
        if (!signal.aborted) {
          setRows(
            (current) =>
              current?.map((item) => (item.notificationId === id ? updated : item)) ?? null,
          )
          window.dispatchEvent(new Event("surprising-notifications-updated"))
          notify(isZh ? "已标为已读" : "Marked as read", "success")
        }
      } else {
        await markAllNotificationsRead(signal)
        if (!signal.aborted) {
          const readAt = new Date().toISOString()
          setRows(
            (current) => current?.map((item) => (item.readAt ? item : { ...item, readAt })) ?? null,
          )
          window.dispatchEvent(new Event("surprising-notifications-updated"))
          notify(isZh ? "已全部标为已读" : "All notifications marked as read", "success")
        }
      }
    } catch (reason) {
      if (!signal.aborted) notify(readError(reason), "error")
    } finally {
      writing.current = false
      if (!signal.aborted) setBusy("")
    }
  }

  const markOnNavigate = (id: string): Promise<void> => {
    if (pendingNavigationReads.current.has(id)) return Promise.resolve()
    pendingNavigationReads.current.add(id)
    const optimisticReadAt = new Date().toISOString()
    setRows(
      (current) =>
        current?.map((item) =>
          item.notificationId === id && !item.readAt ? { ...item, readAt: optimisticReadAt } : item,
        ) ?? null,
    )
    return markNotificationReadBeforeNavigation(id, {
      onCompletedWhileMounted: () => {
        if (!lifetime.current?.signal.aborted) {
          setRows(
            (current) =>
              current?.map((item) =>
                item.notificationId === id && !item.readAt
                  ? { ...item, readAt: optimisticReadAt }
                  : item,
              ) ?? null,
          )
        }
      },
    }).finally(() => {
      pendingNavigationReads.current.delete(id)
    })
  }

  return (
    <div className="container section notifications-page">
      <FloatingToast toast={toast} onDismiss={() => setToast(null)} />

      <div className="notifications-toolbar">
        <div className="notifications-filters">
          <div className="notifications-filter-pills">
            <button
              type="button"
              className={`notif-pill${categoryFilter === "ALL" ? " is-active" : ""}`}
              aria-pressed={categoryFilter === "ALL"}
              onClick={() => {
                setCategoryFilter("ALL")
                setPage(1)
              }}
            >
              {t("All")}
            </button>
            {availableCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`notif-pill${categoryFilter === cat ? " is-active" : ""}`}
                aria-pressed={categoryFilter === cat}
                onClick={() => {
                  setCategoryFilter(cat)
                  setPage(1)
                }}
              >
                {categoryLabel(cat, isZh)}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`notif-pill${unreadOnly ? " is-active" : ""}`}
            aria-pressed={unreadOnly}
            onClick={() => {
              setUnreadOnly((value) => !value)
              setPage(1)
            }}
          >
            {unreadOnly ? t("Show all") : t("Unread only")}
            {unreadCount > 0 ? <span className="notif-pill-count mono">{unreadCount}</span> : null}
          </button>
        </div>

        <div className="notifications-actions">
          <Button
            tone="outline"
            disabled={loading || !unreadCount || Boolean(busy)}
            loading={busy === "all"}
            onClick={() => void mark()}
          >
            <CheckCheck size={15} aria-hidden="true" />
            {t("Mark all read")}
          </Button>
        </div>
      </div>

      <div className="notifications-table-wrap">
        <table className="data-table notifications-table">
          <thead>
            <tr>
              <th>{isZh ? "类型" : "Type"}</th>
              <th>{isZh ? "通知内容" : "Notification"}</th>
              <th>{isZh ? "时间" : "Time"}</th>
              <th>{isZh ? "状态" : "Status"}</th>
              <th className="notifications-col-actions">{isZh ? "操作" : "Actions"}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="table-empty-cell">
                  <span className="notifications-loading-text" role="status">
                    {t("Loading notifications")}
                  </span>
                </td>
              </tr>
            ) : error ? (
              <tr>
                <td colSpan={5} className="table-empty-cell">
                  <div className="notifications-error-cell">
                    <span>{error}</span>
                    <Button tone="outline" onClick={() => setReload((v) => v + 1)}>
                      {t("Retry")}
                    </Button>
                  </div>
                </td>
              </tr>
            ) : pagedRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="table-empty-cell">
                  <div className="orders-empty-icon-box" aria-hidden="true">
                    <span className="orders-empty-icon-circle">
                      <Inbox size={20} />
                    </span>
                  </div>
                </td>
              </tr>
            ) : (
              pagedRows.map((row) => {
                const routeLabel = row.route ? resolveNotificationRouteLabel(row.route) : null
                const routeUrl = row.route ? resolveNotificationUrl(row.route, row.routeParams) : ""
                const isUnread = !row.readAt
                const isMarking = busy === row.notificationId
                return (
                  <tr
                    key={row.notificationId}
                    className={`notif-row${isUnread ? " is-unread" : ""}`}
                  >
                    <td className="notif-col-type">
                      <span className="notif-cat-chip" data-category={row.category}>
                        <CategoryIcon category={row.category} />
                        <span>{categoryLabel(row.category, isZh)}</span>
                      </span>
                    </td>
                    <td className="notif-col-content">
                      <div className="notif-title-line">
                        {isUnread ? <span className="notif-unread-dot" aria-hidden="true" /> : null}
                        <strong className="notif-title">{row.title}</strong>
                      </div>
                      {row.body ? <p className="notif-body">{row.body}</p> : null}
                    </td>
                    <td className="notif-col-time mono">
                      <time dateTime={row.createdAt}>{formatCompactTime(row.createdAt)}</time>
                    </td>
                    <td className="notif-col-status">
                      <span className={`notif-status-pill ${isUnread ? "is-unread" : "is-read"}`}>
                        {isUnread ? t("Unread") : t("Read")}
                      </span>
                    </td>
                    <td className="notifications-col-actions">
                      <div className="notif-row-actions">
                        {isUnread ? (
                          <button
                            type="button"
                            className="notif-action-btn"
                            disabled={Boolean(busy)}
                            onClick={() => void mark(row.notificationId)}
                          >
                            <Check size={13} aria-hidden="true" />
                            <span>{isMarking ? "…" : t("Mark read")}</span>
                          </button>
                        ) : null}
                        {routeLabel && routeUrl ? (
                          <a
                            href={routeUrl}
                            className="notif-action-link"
                            onClick={(event) => {
                              if (!isUnread) return
                              event.preventDefault()
                              void Promise.race([
                                markOnNavigate(row.notificationId),
                                new Promise((resolve) => setTimeout(resolve, 400)),
                              ]).finally(() => {
                                window.location.assign(routeUrl)
                              })
                            }}
                          >
                            <span>{t(routeLabel)}</span>
                            <ArrowUpRight size={13} aria-hidden="true" />
                          </a>
                        ) : !isUnread ? (
                          <span className="notif-action-muted">—</span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="notifications-pagination">
        <span className="notifications-page-info mono">
          {isZh
            ? `共 ${totalCount} 条 · 第 ${currentPage} / ${totalPages} 页`
            : `${totalCount} total · Page ${currentPage} of ${totalPages}`}
        </span>
        <div className="notifications-page-controls">
          <button
            type="button"
            className="notif-page-btn"
            disabled={currentPage <= 1}
            aria-label={isZh ? "上一页" : "Previous page"}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <span className="notif-page-current mono">
            {currentPage} / {totalPages}
          </span>
          <button
            type="button"
            className="notif-page-btn"
            disabled={currentPage >= totalPages}
            aria-label={isZh ? "下一页" : "Next page"}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )
}

function CategoryIcon({ category }: { readonly category: string }) {
  switch (category) {
    case "SECURITY":
      return <Shield size={13} aria-hidden="true" />
    case "RISK":
      return <AlertTriangle size={13} aria-hidden="true" />
    case "C2C":
      return <ArrowLeftRight size={13} aria-hidden="true" />
    case "TRADING":
    case "TRADE":
    case "MARKET":
      return <TrendingUp size={13} aria-hidden="true" />
    case "FUNDING":
    case "WALLET":
      return <Wallet size={13} aria-hidden="true" />
    default:
      return <Bell size={13} aria-hidden="true" />
  }
}

function categoryLabel(value: string, isZh: boolean) {
  const map: Record<string, { zh: string; en: string }> = {
    SYSTEM: { zh: "系统", en: "System" },
    SECURITY: { zh: "安全", en: "Security" },
    ACCOUNT: { zh: "账户", en: "Account" },
    TRADING: { zh: "交易", en: "Trading" },
    TRADE: { zh: "交易", en: "Trading" },
    FUNDING: { zh: "资金", en: "Funding" },
    MARKET: { zh: "行情预警", en: "Market Alert" },
    RISK: { zh: "风控预警", en: "Risk Alert" },
    COMPLIANCE: { zh: "合规认证", en: "Compliance" },
    WALLET: { zh: "钱包", en: "Wallet" },
    C2C: { zh: "C2C 订单", en: "C2C Order" },
  }
  const entry = map[value.toUpperCase()]
  if (entry) return isZh ? entry.zh : entry.en
  return value
}

export function resolveNotificationRouteLabel(route: string): string | null {
  const normalized = route.split("?")[0]?.replace(/\/+$/, "") || "/"
  if (normalized === "/notifications") return null
  if (
    normalized === "/security" ||
    normalized.startsWith("/security/") ||
    normalized === "/account/security"
  ) {
    return "Security Center"
  }
  if (normalized === "/assets" || normalized.startsWith("/assets/")) return "Assets"
  if (normalized === "/orders" || normalized.startsWith("/orders/")) return "Orders"
  if (normalized === "/c2c" || normalized.startsWith("/c2c/")) return "C2C"
  if (normalized === "/trade" || normalized.startsWith("/trade/")) return "Trade"
  if (normalized === "/announcements") return "Announcements"
  if (normalized === "/api") return "API"
  return "Account"
}

function resolveNotificationUrl(route: string, rawParams?: unknown): string {
  if (!rawParams) return route
  let params: Record<string, string> = {}
  if (typeof rawParams === "string") {
    try {
      const decoded = JSON.parse(rawParams) as Record<string, unknown>
      if (decoded && typeof decoded === "object") {
        params = Object.fromEntries(Object.entries(decoded).map(([k, v]) => [k, String(v)]))
      }
    } catch {
      return route
    }
  } else if (rawParams && typeof rawParams === "object") {
    params = Object.fromEntries(
      Object.entries(rawParams as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
    )
  }
  const queryString = new URLSearchParams(params).toString()
  return queryString ? `${route}?${queryString}` : route
}

function readError(reason: unknown): string {
  return reason instanceof Error
    ? reason.message
    : t("Notification service unavailable. Please retry later.")
}

export function markNotificationReadBeforeNavigation(
  id: string,
  options?: {
    markRead?: (notificationId: string) => Promise<unknown>
    onUpdated?: () => void
    onCompletedWhileMounted?: () => void
  },
): Promise<void> {
  const markRead =
    options?.markRead ?? ((notificationId: string) => markNotificationRead(notificationId))
  const onUpdated =
    options?.onUpdated ??
    (() => {
      window.dispatchEvent(new Event("surprising-notifications-updated"))
    })
  return markRead(id).then(
    () => {
      onUpdated()
      options?.onCompletedWhileMounted?.()
    },
    () => {},
  )
}
