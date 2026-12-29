import { Mail, Phone, Send } from "lucide-react"
import { useMemo, useState } from "react"
import type { AffiliateMember } from "../../api/affiliate"
import { productLineLabels } from "../../components/layout/navigation"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { Button, Panel } from "../../components/ui/Primitives"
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
  const [friendQuery, setFriendQuery] = useState("")
  const [roleFilter, setRoleFilter] = useState<"ALL" | "TEAM" | "DIRECT">("ALL")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)

  const filtered = useMemo(
    () =>
      members.filter((member) => {
        if (roleFilter === "TEAM" && !member.teamParentId) return false
        if (roleFilter === "DIRECT" && member.teamParentId) return false
        return fuzzyMatch(
          friendQuery,
          member.userId,
          member.username,
          member.email,
          member.phone,
          member.telegram,
        )
      }),
    [members, friendQuery, roleFilter],
  )

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const headers = [
    t("好友账号"),
    t("邀请时间"),
    ...(kolEnabled ? [t("直接邀请"), t("合作身份"), t("分配比例")] : []),
    kolEnabled ? t("对本级的贡献") : t("为我产生的返佣"),
    ...(kolEnabled ? [t("操作")] : []),
  ]

  return (
    <Panel className="affiliate-data-panel">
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
            wide
            value={friendQuery}
            onChange={(value) => {
              setFriendQuery(value)
              setPage(1)
            }}
            placeholder={t("搜索邮箱 / 手机号 / UID / Telegram")}
            ariaLabel={t("搜索好友")}
          />
          {kolEnabled && (
            <div className="affiliate-product-select">
              <DropdownSelect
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
              </DropdownSelect>
            </div>
          )}
        </div>
      </div>

      {loading && members.length === 0 ? (
        <AffiliateSkeletonRows columns={headers.length} rows={3} />
      ) : filtered.length === 0 ? (
        <AffiliatePlaceholderTable headers={headers} />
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
                    <td>
                      <div className="affiliate-friend-cell">
                        <div className="affiliate-friend-primary">
                          <strong>{member.username || `UID ${member.userId}`}</strong>
                          <span className="affiliate-uid-pill mono">UID {member.userId}</span>
                        </div>
                        {member.email || member.phone || member.telegram ? (
                          <div className="affiliate-friend-contacts">
                            {member.email ? (
                              <span className="affiliate-contact-chip">
                                <Mail size={11} aria-hidden="true" />
                                {member.email}
                              </span>
                            ) : null}
                            {member.phone ? (
                              <span className="affiliate-contact-chip mono">
                                <Phone size={11} aria-hidden="true" />
                                {member.phone}
                              </span>
                            ) : null}
                            {member.telegram ? (
                              <span className="affiliate-contact-chip">
                                <Send size={11} aria-hidden="true" />
                                {member.telegram.startsWith("@")
                                  ? member.telegram
                                  : `@${member.telegram}`}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </td>
                    <td className="mono">{formatDateTimeSec(member.acceptedAt)}</td>
                    {kolEnabled && (
                      <>
                        <td className="mono">{member.directInviteCount}</td>
                        <td>
                          <span
                            className={`affiliate-role-pill${member.teamParentId ? " team" : ""}`}
                          >
                            {member.teamParentId ? t("团队下级") : t("普通邀请用户")}
                          </span>
                        </td>
                        <td className="mono">
                          {member.sharePpm === null ? "—" : `${member.sharePpm / 10000}%`}
                        </td>
                      </>
                    )}
                    <td>
                      {member.contributions.length === 0 ? (
                        <span className="affiliate-muted">—</span>
                      ) : (
                        <div className="affiliate-contrib-list">
                          {member.contributions.map((row) => (
                            <span
                              className="affiliate-contrib-item mono"
                              key={`${row.productLine}:${row.asset}`}
                            >
                              <span className="affiliate-product-pill">
                                {formatProductLabel(row.productLine)}
                              </span>
                              <strong>
                                {unitsToDecimal(row.retainedUnits, scales[row.asset] as string)}{" "}
                                {row.asset}
                              </strong>
                            </span>
                          ))}
                        </div>
                      )}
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
