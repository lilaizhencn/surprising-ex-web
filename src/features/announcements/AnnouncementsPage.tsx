import { CheckCheck, Mail, Search, X } from "lucide-react"
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import {
  loadAnnouncements,
  markAllAnnouncementsRead,
  markAnnouncementRead,
} from "../../api/endpoints"
import type { ApiAnnouncement } from "../../api/types"
import { Button, EmptyStateGlyph, StateView } from "../../components/ui/Primitives"
import { t, useLocale } from "../../i18n"
import { contentLocale } from "../../i18n/locales"
import { useSession } from "../../state/session"
import { ArticleView } from "./ArticleView"
import {
  announcementCategory,
  announcementDate,
  contentError,
  pageProductLine,
} from "./presentation"

export { AnnouncementSurfaces } from "./AnnouncementSurfaces"

type Page = Awaited<ReturnType<typeof loadAnnouncements>>
const PAGE_SIZE = 12
type CategoryFilter = string
export function AnnouncementsPage() {
  const locale = contentLocale(useLocale())
  const session = useSession()
  const line = pageProductLine()
  return (
    <AnnouncementCenter
      key={`${session?.user.userId ?? "guest"}:${locale}:${line}`}
      authenticated={Boolean(session)}
      locale={locale}
      line={line}
    />
  )
}
function AnnouncementCenter({
  authenticated,
  locale,
  line,
}: {
  readonly authenticated: boolean
  readonly locale: string
  readonly line: string
}) {
  const [page, setPage] = useState<Page | null>(null)
  const [selected, setSelected] = useState<ApiAnnouncement | null>(null)
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("ALL")
  const [searchQuery, setSearchQuery] = useState("")
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [initialLoading, setInitialLoading] = useState(true)
  const [paging, setPaging] = useState(false)
  const [error, setError] = useState("")
  const [actionError, setActionError] = useState("")
  const [allBusy, setAllBusy] = useState(false)
  const [reading, setReading] = useState(new Set<string>())
  const [notice, setNotice] = useState("")
  const life = useRef<AbortController | null>(null)
  const query = useRef<AbortController | null>(null)
  const readLocks = useRef(new Set<string>())
  const allLock = useRef(false)
  const detailTitle = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const mutating = allBusy || reading.size > 0 || paging
  const initialLoad = useEffectEvent(() => {
    void load(0)
  })
  const selectedId = selected?.announcementId
  useEffect(() => {
    const abort = new AbortController()
    life.current = abort
    initialLoad()
    return () => {
      abort.abort()
      query.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (!selectedId) return
    detailTitle.current?.focus({ preventScroll: true })
    if (window.innerWidth < 760) detailTitle.current?.scrollIntoView({ block: "start" })
  }, [selectedId])
  async function load(offset = page?.offset ?? 0) {
    query.current?.abort()
    const abort = new AbortController()
    query.current = abort
    const isPaging = page !== null
    if (isPaging) {
      setPaging(true)
    } else {
      setInitialLoading(true)
      setSelected(null)
    }
    setError("")
    setActionError("")
    try {
      const result = await loadAnnouncements(
        {
          locale,
          productLine: line,
          platform: "WEB",
          placement: "CENTER",
          offset,
          limit: PAGE_SIZE,
        },
        abort.signal,
      )
      if (result.offset !== offset || result.limit !== PAGE_SIZE)
        throw new Error(
          t("The service returned an unexpected response. Please refresh and try again."),
        )
      if (!abort.signal.aborted) {
        setPage(result)
        setSelected((current) => current ?? result.announcements[0] ?? null)
      }
    } catch (reason) {
      if (!abort.signal.aborted) {
        if (isPaging) setActionError(contentError(reason))
        else setError(contentError(reason))
      }
    } finally {
      if (!abort.signal.aborted) {
        if (isPaging) setPaging(false)
        else setInitialLoading(false)
      }
    }
  }
  async function open(row: ApiAnnouncement) {
    setSelected(row)
    if (
      !authenticated ||
      row.readAt ||
      readLocks.current.has(row.announcementId) ||
      allLock.current
    )
      return
    const signal = life.current?.signal
    if (!signal || signal.aborted) return
    readLocks.current.add(row.announcementId)
    setReading(new Set(readLocks.current))
    setActionError("")
    try {
      const result = await markAnnouncementRead(row.announcementId, line, "CENTER", locale, signal)
      if (signal.aborted) return
      setPage((current) => {
        if (!current) return current
        const wasUnread = current.announcements.some(
          (item) => item.announcementId === row.announcementId && !item.readAt,
        )
        return {
          ...current,
          announcements: current.announcements.map((item) =>
            item.announcementId === row.announcementId ? result : item,
          ),
          unreadCount: Math.max(0, current.unreadCount - (wasUnread ? 1 : 0)),
        }
      })
      setSelected((current) => (current?.announcementId === row.announcementId ? result : current))
    } catch (reason) {
      if (!signal.aborted) setActionError(contentError(reason))
    } finally {
      readLocks.current.delete(row.announcementId)
      if (!signal.aborted) setReading(new Set(readLocks.current))
    }
  }
  async function markAll() {
    const signal = life.current?.signal
    if (
      !signal ||
      signal.aborted ||
      allLock.current ||
      readLocks.current.size ||
      !page?.unreadCount
    )
      return
    allLock.current = true
    setAllBusy(true)
    setActionError("")
    setNotice("")
    try {
      await markAllAnnouncementsRead(line, signal)
      if (!signal.aborted) {
        setNotice(t("All announcements marked as read."))
        await load(page.offset)
      }
    } catch (reason) {
      if (!signal.aborted) setActionError(contentError(reason))
    } finally {
      allLock.current = false
      if (!signal.aborted) setAllBusy(false)
    }
  }
  const dynamicCategories = useMemo(() => {
    const items = page?.announcements ?? []
    const seen = new Set<string>()
    for (const row of items) {
      const cat = row.category?.trim()
      if (cat) seen.add(cat)
    }
    return ["ALL", ...Array.from(seen)]
  }, [page?.announcements])

  const effectiveCategory = dynamicCategories.includes(categoryFilter) ? categoryFilter : "ALL"

  const visible = useMemo(() => {
    const items = page?.announcements ?? []
    const needle = searchQuery.trim().toLowerCase()
    return items.filter((row) => {
      if (unreadOnly && row.readAt) return false
      if (effectiveCategory !== "ALL" && row.category !== effectiveCategory) return false
      if (!needle) return true
      return (
        row.title.toLowerCase().includes(needle) ||
        row.summary.toLowerCase().includes(needle) ||
        row.body.toLowerCase().includes(needle)
      )
    })
  }, [page?.announcements, unreadOnly, effectiveCategory, searchQuery])
  const activeDetail =
    selected && visible.some((item) => item.announcementId === selected.announcementId)
      ? selected
      : (visible[0] ?? null)
  const hasAnnouncements = (page?.announcements.length ?? 0) > 0
  const hasActiveFilter = unreadOnly || searchQuery.trim() !== "" || effectiveCategory !== "ALL"
  const unreadCount = page?.unreadCount ?? 0
  const isZh = locale.toLowerCase().startsWith("zh")

  return (
    <div className="container section announcements-page">
      <div className="announcements-header">
        <h1>{t("Announcements")}</h1>
        {authenticated && unreadCount > 0 ? (
          <span className="announcement-unread-pill mono" role="status">
            {unreadCount} {t("Unread")}
          </span>
        ) : null}
      </div>

      <div className="announcement-surface">
        {hasAnnouncements || hasActiveFilter ? (
          <div className="announcement-controls">
            {dynamicCategories.length > 1 ? (
              <fieldset className="announcement-filter-pills" aria-label={t("Category")}>
                {dynamicCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`announcement-pill ${effectiveCategory === cat ? "active" : ""}`}
                    aria-pressed={effectiveCategory === cat}
                    onClick={() => setCategoryFilter(cat)}
                  >
                    {cat === "ALL" ? t("All") : t(announcementCategory(cat))}
                  </button>
                ))}
              </fieldset>
            ) : (
              <div />
            )}

            <div className="announcement-controls-right">
              <div className="announcement-search">
                <Search size={15} className="announcement-search-icon" aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={t("Search announcements…")}
                  aria-label={t("Search announcements…")}
                />
                {searchQuery ? (
                  <button
                    type="button"
                    className="announcement-search-clear"
                    aria-label={t("Clear")}
                    onClick={() => setSearchQuery("")}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              {authenticated ? (
                <div className="announcement-icon-actions">
                  <button
                    type="button"
                    className={`announcement-icon-btn ${unreadOnly ? "active" : ""}`}
                    disabled={mutating || initialLoading}
                    aria-pressed={unreadOnly}
                    aria-label={unreadOnly ? t("Show all") : t("Unread only")}
                    title={unreadOnly ? t("Show all") : t("Unread only")}
                    onClick={() => setUnreadOnly((value) => !value)}
                  >
                    <Mail size={16} aria-hidden="true" />
                    {unreadCount > 0 ? (
                      <span className="announcement-icon-dot" aria-hidden="true" />
                    ) : null}
                  </button>
                  <button
                    type="button"
                    className="announcement-icon-btn"
                    disabled={mutating || initialLoading || unreadCount === 0}
                    aria-label={t("Mark all read")}
                    title={t("Mark all read")}
                    onClick={() => void markAll()}
                  >
                    <CheckCheck size={16} aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
        {notice ? (
          <p className="content-notice" role="status">
            {notice}
          </p>
        ) : null}
        {actionError ? (
          <p role="alert" className="inline-error content-notice">
            {actionError}
          </p>
        ) : null}
        {initialLoading && !page ? (
          <div role="status" aria-busy="true">
            <StateView kind="loading" message="Loading announcements" />
            <span className="sr-only">{t("Loading announcements")}</span>
          </div>
        ) : error && !page ? (
          <StateView kind="error" message={error} retry={() => void load(0)} />
        ) : (
          <>
            {visible.length === 0 ? (
              <div className="announcement-empty-table-wrap">
                <table className="data-table announcement-empty-table">
                  <thead>
                    <tr>
                      <th>{isZh ? "分类" : "Category"}</th>
                      <th>{isZh ? "公告标题" : "Title"}</th>
                      <th>{isZh ? "发布时间" : "Published"}</th>
                      <th>{isZh ? "状态" : "Status"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td colSpan={4} className="table-empty-cell">
                        <div className="announcement-empty-state" role="status">
                          <EmptyStateGlyph />
                          {hasActiveFilter ? (
                            <p>
                              {unreadOnly
                                ? t("No unread announcements on this page.")
                                : t("No announcements match the current filter.")}
                            </p>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="announcement-layout">
                <ul
                  ref={list}
                  tabIndex={-1}
                  className={`announcement-list ${paging ? "paging" : ""}`}
                  aria-label={t("Announcements")}
                  aria-busy={paging || undefined}
                >
                  {visible.map((row) => (
                    <li key={row.announcementId}>
                      <button
                        type="button"
                        disabled={allBusy}
                        aria-current={
                          activeDetail?.announcementId === row.announcementId ? "true" : undefined
                        }
                        className={`announcement-list-item ${activeDetail?.announcementId === row.announcementId ? "active" : ""} ${row.readAt || !authenticated ? "read" : "unread"}`}
                        onClick={() => void open(row)}
                      >
                        <div className="announcement-item-meta">
                          <span
                            className="announcement-category-badge"
                            data-category={row.category}
                          >
                            {t(announcementCategory(row.category))}
                          </span>
                          <small>
                            <time dateTime={row.startsAt}>{announcementDate(row.startsAt)}</time>
                          </small>
                        </div>
                        <strong>{row.title}</strong>
                        <span>{row.summary}</span>
                        {reading.has(row.announcementId) ? (
                          <small>{t("Updating read status…")}</small>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
                <article className="announcement-detail" data-empty={!activeDetail || undefined}>
                  {activeDetail ? (
                    <>
                      <div className="announcement-detail-meta">
                        <span
                          className="announcement-category-badge"
                          data-category={activeDetail.category}
                        >
                          {t(announcementCategory(activeDetail.category))}
                        </span>
                        <small>
                          <time dateTime={activeDetail.startsAt}>
                            {announcementDate(activeDetail.startsAt)}
                          </time>
                        </small>
                      </div>
                      <h2 ref={detailTitle} tabIndex={-1}>
                        {activeDetail.title}
                      </h2>
                      {activeDetail.summary ? (
                        <p className="announcement-summary">{activeDetail.summary}</p>
                      ) : null}
                      <ArticleView
                        html={activeDetail.bodyHtml}
                        text={activeDetail.body}
                        locale={activeDetail.locale}
                      />
                      <div className="announcement-detail-actions">
                        {authenticated && !activeDetail.readAt ? (
                          <Button
                            tone="outline"
                            loading={reading.has(activeDetail.announcementId)}
                            disabled={allBusy}
                            onClick={() => void open(activeDetail)}
                          >
                            {t("Mark read")}
                          </Button>
                        ) : null}
                        <Button
                          tone="ghost"
                          onClick={() => {
                            setSelected(null)
                            requestAnimationFrame(() => list.current?.focus())
                          }}
                        >
                          {t("Back to announcements")}
                        </Button>
                      </div>
                    </>
                  ) : null}
                </article>
              </div>
            )}
            {page && (page.offset > 0 || page.hasMore) ? (
              <nav className="announcement-pagination" aria-label={t("Announcement pages")}>
                <Button
                  tone="outline"
                  disabled={mutating || page.offset === 0}
                  onClick={() => void load(Math.max(0, page.offset - PAGE_SIZE))}
                >
                  {t("Previous")}
                </Button>
                <span className="muted">
                  {t("Page")} {Math.floor(page.offset / PAGE_SIZE) + 1}
                  {unreadOnly ? " · " + t("Unread filter applies to this page.") : ""}
                </span>
                <Button
                  tone="outline"
                  disabled={mutating || !page.hasMore}
                  onClick={() => void load(page.offset + PAGE_SIZE)}
                >
                  {t("Next")}
                </Button>
              </nav>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
