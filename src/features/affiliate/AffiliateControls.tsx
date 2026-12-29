import { ChevronLeft, ChevronRight, ChevronsLeft, Inbox, Search, X } from "lucide-react"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { Button } from "../../components/ui/Primitives"
import { t } from "../../i18n"

/** Case-insensitive fuzzy match supporting direct substring and subsequence matching. */
export function fuzzyMatch(rawQuery: string, ...fields: Array<string | null | undefined>): boolean {
  const normalized = rawQuery.trim().toLowerCase().replace(/^@+/, "")
  if (!normalized) return true
  const tokens = normalized.split(/\s+/).filter(Boolean)
  const haystack = fields
    .filter((value): value is string => Boolean(value))
    .map((value) => value.toLowerCase().replace(/^@+/, ""))
    .join(" ")
  if (!haystack) return false
  return tokens.every((token) => {
    if (haystack.includes(token)) return true
    let idx = 0
    for (let i = 0; i < haystack.length && idx < token.length; i += 1) {
      if (haystack[i] === token[idx]) idx += 1
    }
    return idx === token.length
  })
}

export function formatDateTimeSec(value: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value || "—"
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function AffiliateSkeletonRows({
  columns,
  rows = 3,
}: {
  readonly columns: number
  readonly rows?: number
}) {
  return (
    <div className="affiliate-table" aria-hidden="true">
      <table>
        <tbody>
          {Array.from({ length: rows }, (_, rowIndex) => (
            <tr key={rowIndex}>
              {Array.from({ length: columns }, (__, colIndex) => (
                <td key={colIndex}>
                  <span
                    className="affiliate-skeleton-bar"
                    style={{ width: `${55 + ((rowIndex * 17 + colIndex * 23) % 38)}%` }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function AffiliatePlaceholderTable({
  headers,
}: {
  readonly headers: readonly string[]
  readonly message?: string
  readonly rows?: number
}) {
  return (
    <div className="affiliate-empty-table-wrap">
      <div className="affiliate-table affiliate-empty-header-only">
        <table>
          <thead>
            <tr>
              {headers.map((header) => (
                <th key={header}>{header}</th>
              ))}
            </tr>
          </thead>
        </table>
      </div>
      <div className="affiliate-empty-icon-box" aria-hidden="true">
        <span className="affiliate-empty-icon-circle">
          <Inbox size={22} />
        </span>
      </div>
    </div>
  )
}

export function AffiliateSearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  wide = false,
}: {
  readonly value: string
  readonly onChange: (next: string) => void
  readonly placeholder: string
  readonly ariaLabel: string
  readonly wide?: boolean
}) {
  return (
    <div className={`affiliate-search-box${wide ? " wide" : ""}`}>
      <Search size={14} className="affiliate-search-icon" aria-hidden="true" />
      <input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
      />
      {value ? (
        <button
          type="button"
          className="affiliate-search-clear"
          aria-label={t("Clear")}
          onClick={() => onChange("")}
        >
          <X size={13} />
        </button>
      ) : null}
    </div>
  )
}

export function AffiliatePagination({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  hasServerNext,
  onServerFirst,
  onServerNext,
  isServerFirst,
}: {
  readonly page: number
  readonly totalPages: number
  readonly totalItems: number
  readonly pageSize: number
  readonly onPageChange: (next: number) => void
  readonly onPageSizeChange: (next: number) => void
  readonly hasServerNext?: boolean
  readonly onServerFirst?: () => void
  readonly onServerNext?: () => void
  readonly isServerFirst?: boolean
}) {
  return (
    <div className="affiliate-pagination">
      <span className="affiliate-pagination-meta">
        {t("共")} {totalItems} {t("条")} · {t("第")} {page}/{Math.max(1, totalPages)} {t("页")}
      </span>
      <div className="affiliate-pagination-controls">
        <div className="affiliate-pagesize-select">
          <DropdownSelect
            aria-label={t("每页条数")}
            value={String(pageSize)}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
          >
            {[5, 10, 20].map((size) => (
              <option key={size} value={String(size)}>
                {size} / {t("页")}
              </option>
            ))}
          </DropdownSelect>
        </div>
        <Button
          tone="outline"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label={t("上一页")}
        >
          <ChevronLeft size={14} />
        </Button>
        <Button
          tone="outline"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label={t("下一页")}
        >
          <ChevronRight size={14} />
        </Button>
        {onServerFirst && (
          <Button tone="ghost" disabled={isServerFirst} onClick={onServerFirst}>
            <ChevronsLeft size={14} />
            {t("首页")}
          </Button>
        )}
        {onServerNext && (
          <Button tone="outline" disabled={!hasServerNext} onClick={onServerNext}>
            {t("加载更多")}
          </Button>
        )}
      </div>
    </div>
  )
}
