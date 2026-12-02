import { useMemo, useState } from "react"
import type { AffiliateMember } from "../../api/affiliate"
import { Button, Panel } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { unitsToDecimal } from "../../lib/units"
import {
  AffiliatePagination,
  AffiliatePlaceholderTable,
  AffiliateSearchInput,
  AffiliateSkeletonRows,
} from "./AffiliateControls"

export function AffiliateMembersSection({
  kolEnabled,
  viewingOwn,
  loading,
  members,
  scales,
  memberCursor,
  memberNext,
  onSelectSubject,
  onSelectMemberForShare,
  onServerFirst,
  onServerNext,
}: {
  readonly kolEnabled: boolean
  readonly viewingOwn: boolean
  readonly loading: boolean
  readonly members: readonly AffiliateMember[]
  readonly scales: Readonly<Record<string, string>>
  readonly memberCursor: string
  readonly memberNext: string | null
  readonly onSelectSubject: (userId: string) => void
  readonly onSelectMemberForShare: (member: AffiliateMember) => void
  readonly onServerFirst: () => void
  readonly onServerNext: () => void
}) {
  const [uidQuery, setUidQuery] = useState("")
  const [roleFilter, setRoleFilter] = useState<"ALL" | "TEAM" | "DIRECT">("ALL")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)

  const filtered = useMemo(() => {
    const query = uidQuery.trim().toLowerCase()
    return members.filter((member) => {
      if (query && !member.userId.toLowerCase().includes(query)) return false
      if (roleFilter === "TEAM" && !member.teamParentId) return false
      if (roleFilter === "DIRECT" && member.teamParentId) return false
      return true
    })
  }, [members, uidQuery, roleFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const headers = [
    t("UID"),
    t("邀请时间"),
    ...(kolEnabled ? [t("直接邀请"), t("合作身份"), t("分配比例")] : []),
    kolEnabled ? t("对本级的贡献") : t("为我产生的返佣"),
    ...(kolEnabled ? [t("操作")] : []),
  ]

  return (
    <Panel>
      <div className="affiliate-section-header">
        <div>
          <h2>{kolEnabled ? t("邀请用户与团队成员") : t("我邀请的好友")}</h2>
          <p className="affiliate-muted">
            {kolEnabled
              ? t(
                  "点击成员查看其邀请和贡献。成为合作下级需要对方接受；比例以对应分支的上级佣金为基数。",
                )
              : t("按好友查看已确认返佣，分别列出产品和币种；未到账金额以结算状态为准。")}
          </p>
        </div>
        <div className="affiliate-filter-bar">
          <AffiliateSearchInput
            value={uidQuery}
            onChange={(value) => {
              setUidQuery(value)
              setPage(1)
            }}
            placeholder={t("搜索好友 UID")}
            ariaLabel={t("搜索好友 UID")}
          />
          {kolEnabled && (
            <select
              className="affiliate-compact-select"
              aria-label={t("筛选合作身份")}
              value={roleFilter}
              onChange={(event) => {
                setRoleFilter(event.target.value as "ALL" | "TEAM" | "DIRECT")
                setPage(1)
              }}
            >
              <option value="ALL">{t("全部成员")}</option>
              <option value="TEAM">{t("团队下级")}</option>
              <option value="DIRECT">{t("普通邀请用户")}</option>
            </select>
          )}
        </div>
      </div>

      {loading && members.length === 0 ? (
        <AffiliateSkeletonRows columns={headers.length} rows={3} />
      ) : filtered.length === 0 ? (
        <AffiliatePlaceholderTable
          headers={headers}
          message={kolEnabled ? t("这个分支还没有邀请用户。") : t("你还没有邀请好友。")}
        />
      ) : (
        <>
          <div className={`affiliate-table${kolEnabled ? "" : " affiliate-basic-members"}`}>
            <table>
              <thead>
                <tr>
                  {headers.map((header) => (
                    <th key={header}>{header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((member) => (
                  <tr key={member.userId}>
                    <td className="mono">{member.userId}</td>
                    <td>{new Date(member.acceptedAt).toLocaleString()}</td>
                    {kolEnabled && (
                      <>
                        <td className="mono">{member.directInviteCount}</td>
                        <td>{member.teamParentId ? t("团队下级") : t("普通邀请用户")}</td>
                        <td className="mono">
                          {member.sharePpm === null ? "—" : `${member.sharePpm / 10000}%`}
                        </td>
                      </>
                    )}
                    <td>
                      {member.contributions.length === 0
                        ? kolEnabled
                          ? t("暂无交易贡献")
                          : t("暂无已确认返佣")
                        : member.contributions.map((row) => (
                            <p key={`${row.productLine}:${row.asset}`}>
                              {row.productLine} / {row.asset}：
                              {kolEnabled && (
                                <>
                                  {t("手续费")}{" "}
                                  {unitsToDecimal(row.feeUnits, scales[row.asset] as string)}{" "}
                                  {t("· 获得")}{" "}
                                  {unitsToDecimal(row.receivedUnits, scales[row.asset] as string)}{" "}
                                  {t("· 留存")}{" "}
                                </>
                              )}
                              {unitsToDecimal(row.retainedUnits, scales[row.asset] as string)}
                            </p>
                          ))}
                    </td>
                    {kolEnabled && (
                      <td>
                        <div className="affiliate-actions">
                          {member.teamParentId && (
                            <Button tone="ghost" onClick={() => onSelectSubject(member.userId)}>
                              {t("查看贡献")}
                            </Button>
                          )}
                          {viewingOwn && (
                            <Button tone="outline" onClick={() => onSelectMemberForShare(member)}>
                              {member.teamParentId ? t("调整比例") : t("邀请成为下级")}
                            </Button>
                          )}
                        </div>
                      </td>
                    )}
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
            isServerFirst={memberCursor === "0"}
            hasServerNext={Boolean(memberNext)}
            onServerFirst={onServerFirst}
            onServerNext={onServerNext}
          />
        </>
      )}
    </Panel>
  )
}
