import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  CheckCheck,
  Shield,
  TrendingUp,
  Wallet,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  loadNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../../api/endpoints"
import type { ApiNotification } from "../../api/types"
import { Button, Panel, StateView } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { useSession } from "../../state/session"

export function NotificationsPage() {
  const session = useSession()
  return session ? (
    <AccountNotifications key={String(session.user.userId)} />
  ) : (
    <div className="container section notifications-page">
      <Panel>
        <StateView kind="empty" message="Sign in to view account notifications." />
        <a className="button button-primary" href="/auth/login">
          {t("Go to login")}
        </a>
      </Panel>
    </div>
  )
}

function AccountNotifications() {
  const [rows, setRows] = useState<ApiNotification[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [actionError, setActionError] = useState("")
  const [busy, setBusy] = useState("")
  const [reload, setReload] = useState(0)
  const [categoryFilter, setCategoryFilter] = useState("ALL")
  const [unreadOnly, setUnreadOnly] = useState(false)
  const writing = useRef(false)
  const pendingNavigationReads = useRef(new Set<string>())
  const lifetime = useRef<AbortController | null>(null)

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
    setActionError("")
    void loadNotifications(false, abort.signal)
      .then(
        (value) => {
          if (!abort.signal.aborted) setRows(value)
        },
        (reason) => {
          if (!abort.signal.aborted) setError(readError(reason))
        },
      )
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false)
      })
    return () => abort.abort()
  }, [reload])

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

  const mark = async (id?: string) => {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || writing.current || loading) return
    writing.current = true
    setBusy(id ?? "all")
    setActionError("")
    try {
      if (id) {
        const updated = await markNotificationRead(id, signal)
        if (!signal.aborted) {
          setRows(
            (current) =>
              current?.map((item) => (item.notificationId === id ? updated : item)) ?? null,
          )
          window.dispatchEvent(new Event("surprising-notifications-updated"))
        }
      } else {
        await markAllNotificationsRead(signal)
        if (!signal.aborted) {
          const readAt = new Date().toISOString()
          setRows(
            (current) => current?.map((item) => (item.readAt ? item : { ...item, readAt })) ?? null,
          )
          window.dispatchEvent(new Event("surprising-notifications-updated"))
        }
      }
    } catch (reason) {
      if (!signal.aborted) setActionError(readError(reason))
    } finally {
      writing.current = false
      if (!signal.aborted) setBusy("")
    }
  }

  const markOnNavigate = (id: string) => {
    if (pendingNavigationReads.current.has(id)) return
    pendingNavigationReads.current.add(id)
    const optimisticReadAt = new Date().toISOString()
    setRows(
      (current) =>
        current?.map((item) =>
          item.notificationId === id && !item.readAt ? { ...item, readAt: optimisticReadAt } : item,
        ) ?? null,
    )
    void markNotificationReadBeforeNavigation(id, {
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
      <div className="page-heading notifications-header">
        <div>
          <span className="eyebrow">AETERN · {t("Notifications")}</span>
          <div className="notifications-title-row">
            <h1>{t("Notifications")}</h1>
            {unreadCount > 0 ? (
              <span className="notifications-unread-badge" role="status">
                {unreadCount} {t("Unread")}
              </span>
            ) : null}
          </div>
        </div>
        <Button
          tone="outline"
          disabled={loading || !unreadCount || Boolean(busy)}
          loading={busy === "all"}
          onClick={() => void mark()}
        >
          <CheckCheck size={16} aria-hidden="true" />
          {t("Mark all read")}
        </Button>
      </div>

      {actionError ? (
        <p className="inline-error content-notice" role="alert">
          {actionError}
        </p>
      ) : null}

      <Panel>
        {!loading && !error && rows && rows.length > 0 ? (
          <div className="notifications-controls">
            <fieldset className="announcement-filter-pills" aria-label={t("Notifications")}>
              <button
                type="button"
                className={`announcement-pill ${categoryFilter === "ALL" ? "active" : ""}`}
                aria-pressed={categoryFilter === "ALL"}
                onClick={() => setCategoryFilter("ALL")}
              >
                {t("All")}
              </button>
              {availableCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`announcement-pill ${categoryFilter === cat ? "active" : ""}`}
                  aria-pressed={categoryFilter === cat}
                  onClick={() => setCategoryFilter(cat)}
                >
                  {t(categoryLabel(cat))}
                </button>
              ))}
            </fieldset>
            <button
              type="button"
              className={`announcement-pill ${unreadOnly ? "active" : ""}`}
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly((value) => !value)}
            >
              {unreadOnly ? t("Show all") : t("Unread only")}
            </button>
          </div>
        ) : null}

        {loading ? (
          <div role="status" aria-busy="true">
            <StateView kind="loading" message="Loading notifications" />
            <span className="sr-only">{t("Loading notifications")}</span>
          </div>
        ) : error ? (
          <StateView kind="error" message={error} retry={() => setReload((value) => value + 1)} />
        ) : !rows?.length ? (
          <StateView kind="empty" message="No notifications yet." />
        ) : visibleRows.length === 0 ? (
          <StateView kind="empty" message="No notifications yet." />
        ) : (
          <>
            <div className="notification-list">
              {visibleRows.map((row) => {
                const routeLabel = row.route ? resolveNotificationRouteLabel(row.route) : null
                const routeUrl = row.route ? resolveNotificationUrl(row.route, row.routeParams) : ""
                const isUnread = !row.readAt
                const isMarking = busy === row.notificationId
                return (
                  <article
                    key={row.notificationId}
                    className={`notification-card ${isUnread ? "is-unread" : "is-read"}`}
                  >
                    <div
                      className="notification-icon"
                      data-category={row.category}
                      aria-hidden="true"
                    >
                      <CategoryIcon category={row.category} />
                    </div>
                    <div className="notification-main">
                      <div className="notification-header-row">
                        <div className="notification-title-group">
                          {isUnread ? (
                            <span className="notification-dot" aria-hidden="true" />
                          ) : null}
                          <span className="notification-category-tag" data-category={row.category}>
                            {t(categoryLabel(row.category))}
                          </span>
                          <h2>{row.title}</h2>
                        </div>
                        <time className="notification-time" dateTime={row.createdAt}>
                          {new Date(row.createdAt).toLocaleString()}
                        </time>
                      </div>
                      <p className="notification-body">{row.body}</p>
                      <div className="notification-footer">
                        <div className="notification-status">
                          {isUnread ? (
                            <button
                              type="button"
                              className="notification-mark-btn"
                              disabled={Boolean(busy)}
                              onClick={() => void mark(row.notificationId)}
                            >
                              <Check size={14} aria-hidden="true" />
                              {isMarking ? t("Updating read status…") : t("Mark read")}
                            </button>
                          ) : (
                            <span className="notification-read-label">
                              <Check size={14} aria-hidden="true" />
                              {t("Read")}
                            </span>
                          )}
                        </div>
                        {routeLabel && routeUrl ? (
                          <a
                            href={routeUrl}
                            className="notification-route-link"
                            onClick={() => {
                              if (isUnread) markOnNavigate(row.notificationId)
                            }}
                          >
                            {t(routeLabel)}
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
            {rows.length === 100 ? (
              <p className="muted content-limit-note">
                {t("Showing the latest 100 notifications in this view.")}
              </p>
            ) : null}
          </>
        )}
      </Panel>
    </div>
  )
}

function CategoryIcon({ category }: { readonly category: string }) {
  switch (category) {
    case "SECURITY":
      return <Shield size={18} />
    case "RISK":
      return <AlertTriangle size={18} />
    case "TRADING":
    case "TRADE":
    case "MARKET":
      return <TrendingUp size={18} />
    case "FUNDING":
    case "WALLET":
      return <Wallet size={18} />
    default:
      return <Bell size={18} />
  }
}

function categoryLabel(value: string) {
  return (
    (
      {
        SYSTEM: "System",
        SECURITY: "Security",
        ACCOUNT: "Account",
        TRADING: "Trading",
        TRADE: "Trading",
        FUNDING: "Funding",
        MARKET: "Market Alert",
        RISK: "Risk Alert",
        WALLET: "Wallet",
        C2C: "C2C Order",
      } as Record<string, string>
    )[value] ?? value
  )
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
