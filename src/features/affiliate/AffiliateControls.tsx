import { ChevronLeft, ChevronRight, ChevronsLeft, Search } from "lucide-react"
import { Button } from "../../components/ui/Primitives"
import { t } from "../../i18n"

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
  message,
  rows = 3,
}: {
  readonly headers: readonly string[]
  readonly message: string
  readonly rows?: number
}) {
  return (
    <div className="affiliate-placeholder-wrap">
      <div className="affiliate-table affiliate-placeholder-table" aria-hidden="true">
        <table>
          <thead>
            <tr>
              {headers.map((header) => (
                <th key={header}>{header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }, (_, rowIndex) => (
              <tr key={rowIndex}>
                {headers.map((header) => (
                  <td key={header}>
                    <span className="affiliate-placeholder-cell">—</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="affiliate-placeholder-overlay">{message}</div>
    </div>
  )
}

export function AffiliateSearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  readonly value: string
  readonly onChange: (next: string) => void
  readonly placeholder: string
  readonly ariaLabel: string
}) {
  return (
    <div className="affiliate-search-box">
      <Search size={14} aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
      />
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
        <select
          className="affiliate-compact-select"
          aria-label={t("每页条数")}
          value={pageSize}
          onChange={(event) => onPageSizeChange(Number(event.target.value))}
        >
          {[5, 10, 20].map((size) => (
            <option key={size} value={size}>
              {size} / {t("页")}
            </option>
          ))}
        </select>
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
