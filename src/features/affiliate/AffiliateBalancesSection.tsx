import { useMemo, useState } from "react"
import type { AffiliateOverview } from "../../api/affiliate"
import { productLineLabels } from "../../components/layout/navigation"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { Panel } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { unitsToDecimal } from "../../lib/units"
import { PRODUCT_LINES, type ProductLine } from "../../types/domain"
import {
  AffiliatePagination,
  AffiliatePlaceholderTable,
  AffiliateSearchInput,
  AffiliateSkeletonRows,
  fuzzyMatch,
} from "./AffiliateControls"

function formatProductLabel(line: string): string {
  const mapped = productLineLabels[line as ProductLine]
  return mapped ? t(mapped) : line
}

export function AffiliateBalancesSection({
  kolEnabled,
  loading,
  line,
  balances,
  scales,
  onLineChange,
}: {
  readonly kolEnabled: boolean
  readonly loading: boolean
  readonly line: string
  readonly balances: AffiliateOverview["balances"]
  readonly scales: Readonly<Record<string, string>>
  readonly onLineChange: (next: string) => void
}) {
  const [assetQuery, setAssetQuery] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)

  const filtered = useMemo(
    () =>
      balances.filter((row) =>
        fuzzyMatch(assetQuery, row.asset, row.productLine, formatProductLabel(row.productLine)),
      ),
    [balances, assetQuery],
  )

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const headers = [
    t("产品 / 资产"),
    ...(kolEnabled
      ? [t("团队费用贡献"), t("直接费用贡献"), t("获得额度"), t("下级分配"), t("本人留存")]
      : [t("累计返佣")]),
    t("待结算"),
    t("在途"),
    t("已到账"),
  ]

  return (
    <Panel className="affiliate-data-panel">
      <div className="affiliate-section-header">
        <div>
          <h2>{kolEnabled ? t("贡献与收益") : t("我的返佣")}</h2>
          <p className="affiliate-muted">
            {kolEnabled
              ? t("收益按产品线与币种分别展示。获得额度包含分给下级的份额，可结算的是本人留存。")
              : t("返佣按产品线与币种分别展示，包含历史记录；待结算和到账确认中的金额尚未到账。")}
          </p>
        </div>
        <div className="affiliate-filter-bar">
          <AffiliateSearchInput
            value={assetQuery}
            onChange={(value) => {
              setAssetQuery(value)
              setPage(1)
            }}
            placeholder={t("搜索币种或产品线")}
            ariaLabel={t("搜索返佣资产")}
          />
          <div className="affiliate-product-select">
            <DropdownSelect
              aria-label={t("产品线")}
              value={line}
              onChange={(event) => {
                onLineChange(event.target.value)
                setPage(1)
              }}
            >
              <option value="">{t("全部产品")}</option>
              {Object.values(PRODUCT_LINES).map((product) => (
                <option key={product} value={product}>
                  {formatProductLabel(product)}
                </option>
              ))}
            </DropdownSelect>
          </div>
        </div>
      </div>

      {loading && balances.length === 0 ? (
        <AffiliateSkeletonRows columns={headers.length} rows={3} />
      ) : filtered.length === 0 ? (
        <AffiliatePlaceholderTable headers={headers} />
      ) : (
        <>
          <div className="affiliate-table">
            <table>
              <thead>
                <tr>
                  {headers.map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={`${row.productLine}:${row.asset}`}>
                    <td>
                      <div className="affiliate-asset-cell">
                        <span className="affiliate-product-pill">
                          {formatProductLabel(row.productLine)}
                        </span>
                        <strong className="mono">{row.asset}</strong>
                      </div>
                    </td>
                    {[
                      ...(kolEnabled
                        ? [
                            row.teamFeeUnits,
                            row.directFeeUnits,
                            row.receivedUnits,
                            row.delegatedUnits,
                            row.retainedUnits,
                          ]
                        : [row.retainedUnits]),
                      row.pendingUnits,
                      row.inFlightUnits,
                      row.paidUnits,
                    ].map((value, index) => (
                      <td key={`${index}:${value}`} className="mono">
                        {unitsToDecimal(value, scales[row.asset] as string)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AffiliatePagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next)
              setPage(1)
            }}
          />
        </>
      )}
    </Panel>
  )
}
