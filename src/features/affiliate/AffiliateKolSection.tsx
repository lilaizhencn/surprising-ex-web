import type { AffiliateInvitation, AffiliateMember, AffiliateOverview } from "../../api/affiliate"
import { Button, Field, Panel } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { invitationLink } from "./invitation"

export function AffiliateKolSection({
  owner,
  kolEnabled,
  viewingOwn,
  data,
  target,
  share,
  selected,
  created,
  busy,
  onTargetChange,
  onShareChange,
  onSaveCooperation,
  onCopy,
  onReviewInvite,
}: {
  readonly owner: string
  readonly kolEnabled: boolean
  readonly viewingOwn: boolean
  readonly data: AffiliateOverview
  readonly target: string
  readonly share: string
  readonly selected: AffiliateMember | null
  readonly created: AffiliateInvitation | null
  readonly busy: boolean
  readonly onTargetChange: (next: string) => void
  readonly onShareChange: (next: string) => void
  readonly onSaveCooperation: () => void
  readonly onCopy: (text: string, label: string) => void
  readonly onReviewInvite: (code: string) => void
}) {
  if (!kolEnabled) return null

  return (
    <>
      <Panel>
        <h2>{t("当前合作分配")}</h2>
        <p className="affiliate-muted">
          {t("平台顶层比例 ")}
          {data.rootRatePpm / 10000}%。
          {data.teamPath.length
            ? t("你邀请的用户产生的佣金，还将沿以下合作路径分配。")
            : t("你目前直接获得对应邀请分支的平台佣金。")}
        </p>
        {!data.teamActive && (
          <p role="status">{t("顶层团队已暂停，新团队佣金暂不分配，历史记录保留。")}</p>
        )}
        {data.teamPath.length > 0 && (
          <details>
            <summary>
              {t("查看我的合作路径（")}
              {data.teamPath.length} {t(" 层）")}
            </summary>
            <div className="affiliate-path">
              {data.teamPath.map((edge) => (
                <p key={edge.childId}>
                  {t("UID ")}
                  {edge.parentId} → UID {edge.childId}
                  {t("：上级额度的")} {edge.sharePpm / 10000}%
                </p>
              ))}
            </div>
          </details>
        )}
      </Panel>

      {viewingOwn && (
        <Panel>
          <h2>{t("KOL 合作管理")}</h2>
          <div className="affiliate-kol-grid">
            <Field label={t("合作用户 UID（留空生成合作链接）")}>
              <input
                aria-label={t("合作用户 UID")}
                className="affiliate-compact-input"
                inputMode="numeric"
                value={target}
                onChange={(event) => onTargetChange(event.target.value)}
              />
            </Field>
            <Field label={t("下级获得上级佣金的比例（%）")}>
              <input
                aria-label={t("下级分配比例")}
                className="affiliate-compact-input"
                inputMode="decimal"
                value={share}
                onChange={(event) => onShareChange(event.target.value)}
              />
            </Field>
            <Button loading={busy} onClick={onSaveCooperation}>
              {selected?.teamParentId ? t("保存分配比例") : t("生成合作邀请")}
            </Button>
          </div>
          {created && (
            <div className="affiliate-created-link">
              <Field label={t("合作邀请链接")}>
                <input
                  readOnly
                  className="affiliate-compact-input mono"
                  value={invitationLink(created.code)}
                  aria-label={t("合作邀请链接")}
                />
              </Field>
              <Button
                tone="outline"
                onClick={() => onCopy(invitationLink(created.code), "合作邀请链接已复制")}
              >
                {t("复制合作链接")}
              </Button>
            </div>
          )}
        </Panel>
      )}

      {viewingOwn && data.invitations.length > 0 && (
        <Panel>
          <h2>{t("待接受的合作邀请")}</h2>
          {data.invitations.map((invite) => (
            <div className="affiliate-invitation" key={invite.code}>
              <span>
                {t("邀请人 ")}
                {invite.inviterId} → {invite.targetUserId ?? "持链接的新合作用户"} ·{" "}
                {Number(invite.sharePpm) / 10000}
                {t("% · 有效至")} {new Date(invite.expiresAt ?? "").toLocaleString()}
              </span>
              {invite.inviterId === owner ? (
                <Button
                  tone="outline"
                  onClick={() => onCopy(invitationLink(invite.code), "链接已复制")}
                >
                  {t("复制链接")}
                </Button>
              ) : (
                <Button disabled={busy} onClick={() => onReviewInvite(invite.code)}>
                  {t("查看并接受")}
                </Button>
              )}
            </div>
          ))}
        </Panel>
      )}
    </>
  )
}
