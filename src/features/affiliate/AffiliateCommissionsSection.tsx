import { useMemo, useState } from "react"
import type { AffiliateEntry, AffiliatePayout } from "../../api/affiliate"
import { productLineLabels } from "../../components/layout/navigation"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { Panel } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { unitsToDecimal } from "../../lib/units"
import type { ProductLine } from "../../types/domain"
import {
  AffiliatePagination,
  AffiliatePlaceholderTable,
  AffiliateSearchInput,
  AffiliateSkeletonRows,
  formatDateTimeSec,
  fuzzyMatch,
} from "./AffiliateControls"

function formatProductLabel(line: string): string {
  const mapped = productLineLabels[line as ProductLine]
  return mapped ? t(mapped) : line
}

const statusText: Record<string, string> = {
  UNSETTLED: "待结算",
  PENDING: "待发放",
  UNKNOWN: "到账确认中",
  PAID: "已到账",
  REJECTED: "发放被拒绝，等待处理",
}

export function AffiliateCommissionsSection({
  kolEnabled,
  viewingOwn,
  loading,
  entries,
  payouts,
  scales,
  settlementHours,
  entryCursor,
  entryNext,
  onServerFirst,
  onServerNext,
}: {
  readonly kolEnabled: boolean
  readonly viewingOwn: boolean
  readonly loading: boolean
  readonly entries: readonly AffiliateEntry[]
  readonly payouts: readonly AffiliatePayout[]
  readonly scales: Readonly<Record<string, string>>
  readonly settlementHours: number
  readonly entryCursor: string
  readonly entryNext: string | null
  readonly onServerFirst: () => void
  readonly onServerNext: () => void
}) {
  const [entryQuery, setEntryQuery] = useState("")
  const [entryStatus, setEntryStatus] = useState("ALL")
  const [entryPage, setEntryPage] = useState(1)
  const [entryPageSize, setEntryPageSize] = useState(10)

  const [payoutQuery, setPayoutQuery] = useState("")
  const [payoutStatus, setPayoutStatus] = useState("ALL")
  const [payoutPage, setPayoutPage] = useState(1)
  const [payoutPageSize, setPayoutPageSize] = useState(5)

  const filteredEntries = useMemo(
    () =>
      entries.filter((row) => {
        if (entryStatus !== "ALL" && row.status !== entryStatus) return false
        return fuzzyMatch(
          entryQuery,
          row.sourceUserId,
          row.asset,
          row.productLine,
          formatProductLabel(row.productLine),
        )
      }),
    [entries, entryQuery, entryStatus],
  )

  const filteredPayouts = useMemo(
    () =>
      payouts.filter((row) => {
        if (payoutStatus !== "ALL" && row.status !== payoutStatus) return false
        return fuzzyMatch(
          payoutQuery,
          row.asset,
          row.productLine,
          formatProductLabel(row.productLine),
        )
      }),
    [payouts, payoutQuery, payoutStatus],
  )

  if (!viewingOwn) return null

  const entryTotalPages = Math.max(1, Math.ceil(filteredEntries.length / entryPageSize))
  const currentEntryPage = Math.min(entryPage, entryTotalPages)
  const visibleEntries = filteredEntries.slice(
    (currentEntryPage - 1) * entryPageSize,
    currentEntryPage * entryPageSize,
  )

  const payoutTotalPages = Math.max(1, Math.ceil(filteredPayouts.length / payoutPageSize))
  const currentPayoutPage = Math.min(payoutPage, payoutTotalPages)
  const visiblePayouts = filteredPayouts.slice(
    (currentPayoutPage - 1) * payoutPageSize,
    currentPayoutPage * payoutPageSize,
  )

  const entryHeaders = [
    t("时间"),
    t("产品 / 资产"),
    t("来源用户"),
    kolEnabled ? t("本人留存") : t("返佣金额"),
    t("状态"),
  ]
  const payoutHeaders = [t("产品 / 资产"), t("结算金额"), t("状态"), t("备注")]

  return (
    <>
      <Panel>
        <div className="affiliate-section-header">
          <div>
            <h2>{t("佣金明细")}</h2>
            <p className="affiliate-muted">{t("每笔符合条件的手续费返佣按发生时间记录。")}</p>
          </div>
          <div className="affiliate-filter-bar">
            <AffiliateSearchInput
              value={entryQuery}
              onChange={(value) => {
                setEntryQuery(value)
                setEntryPage(1)
              }}
              placeholder={t("搜索来源 UID / 币种")}
              ariaLabel={t("搜索佣金明细")}
            />
            <div className="affiliate-product-select">
              <DropdownSelect
                aria-label={t("筛选佣金状态")}
                value={entryStatus}
                onChange={(event) => {
                  setEntryStatus(event.target.value)
                  setEntryPage(1)
                }}
              >
                <option value="ALL">{t("全部状态")}</option>
                {Object.entries(statusText).map(([code, label]) => (
                  <option key={code} value={code}>
                    {t(label)}
                  </option>
                ))}
              </DropdownSelect>
            </div>
          </div>
        </div>

        {loading && entries.length === 0 ? (
          <AffiliateSkeletonRows columns={entryHeaders.length} rows={4} />
        ) : filteredEntries.length === 0 ? (
          <AffiliatePlaceholderTable headers={entryHeaders} message={t("暂无佣金明细。")} />
        ) : (
          <>
            <div className="affiliate-table">
              <table>
                <thead>
                  <tr>
                    {entryHeaders.map((header) => (
                      <th key={header}>{header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleEntries.map((row) => (
                    <tr key={row.commissionId}>
                      <td className="mono">{formatDateTimeSec(row.occurredAt)}</td>
                      <td>
                        <div className="affiliate-asset-cell">
                          <span className="affiliate-product-pill">
                            {formatProductLabel(row.productLine)}
                          </span>
                          <strong className="mono">{row.asset}</strong>
                        </div>
                      </td>
                      <td className="mono">{row.sourceUserId}</td>
                      <td className="mono">
                        {unitsToDecimal(row.retainedUnits, scales[row.asset] as string)} {row.asset}
                      </td>
                      <td>{statusText[row.status] ?? row.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <AffiliatePagination
              page={currentEntryPage}
              totalPages={entryTotalPages}
              totalItems={filteredEntries.length}
              pageSize={entryPageSize}
              onPageChange={setEntryPage}
              onPageSizeChange={(next) => {
                setEntryPageSize(next)
                setEntryPage(1)
              }}
              isServerFirst={entryCursor === "0"}
              hasServerNext={Boolean(entryNext)}
              onServerFirst={onServerFirst}
              onServerNext={onServerNext}
            />
          </>
        )}
      </Panel>

      <Panel>
        <div className="affiliate-section-header">
          <div>
            <h2>{t("结算记录")}</h2>
            <p className="affiliate-muted">
              {t("佣金确认满 ")}
              {settlementHours} {t("小时后进入结算，资金不足时保留待处理。")}
            </p>
          </div>
          <div className="affiliate-filter-bar">
            <AffiliateSearchInput
              value={payoutQuery}
              onChange={(value) => {
                setPayoutQuery(value)
                setPayoutPage(1)
              }}
              placeholder={t("搜索结算币种 / 产品线")}
              ariaLabel={t("搜索结算记录")}
            />
            <div className="affiliate-product-select">
              <DropdownSelect
                aria-label={t("筛选结算状态")}
                value={payoutStatus}
                onChange={(event) => {
                  setPayoutStatus(event.target.value)
                  setPayoutPage(1)
                }}
              >
                <option value="ALL">{t("全部状态")}</option>
                {Object.entries(statusText).map(([code, label]) => (
                  <option key={code} value={code}>
                    {t(label)}
                  </option>
                ))}
              </DropdownSelect>
            </div>
          </div>
        </div>

        {loading && payouts.length === 0 ? (
          <AffiliateSkeletonRows columns={payoutHeaders.length} rows={3} />
        ) : filteredPayouts.length === 0 ? (
          <AffiliatePlaceholderTable headers={payoutHeaders} message={t("暂无结算记录。")} />
        ) : (
          <>
            <div className="affiliate-table">
              <table>
                <thead>
                  <tr>
                    {payoutHeaders.map((header) => (
                      <th key={header}>{header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visiblePayouts.map((row) => (
                    <tr key={row.payoutId}>
                      <td>
                        {row.productLine} / {row.asset}
                      </td>
                      <td className="mono">
                        {unitsToDecimal(row.amountUnits, scales[row.asset] as string)} {row.asset}
                      </td>
                      <td>{statusText[row.status] ?? row.status}</td>
                      <td>{row.error || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <AffiliatePagination
              page={currentPayoutPage}
              totalPages={payoutTotalPages}
              totalItems={filteredPayouts.length}
              pageSize={payoutPageSize}
              onPageChange={setPayoutPage}
              onPageSizeChange={(next) => {
                setPayoutPageSize(next)
                setPayoutPage(1)
              }}
            />
          </>
        )}
      </Panel>
    </>
  )
}
