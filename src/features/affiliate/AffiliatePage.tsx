import { useCallback, useEffect, useRef, useState } from "react"
import {
  type AffiliateEntry,
  type AffiliateInvitation,
  type AffiliateMember,
  type AffiliateOverview,
  type AffiliatePayout,
  affiliateApi,
  percentPpm,
} from "../../api/affiliate"
import { loadAssetScales } from "../../api/endpoints"
import { Button, Panel } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { loadSession, useSession } from "../../state/session"
import { TradeToast } from "../trading/TradePageOverlays"
import { AffiliateBalancesSection } from "./AffiliateBalancesSection"
import { AffiliateCommissionsSection } from "./AffiliateCommissionsSection"
import { AffiliateHeroSection } from "./AffiliateHeroSection"
import { AffiliateKolSection } from "./AffiliateKolSection"
import { AffiliateMembersSection } from "./AffiliateMembersSection"
import { clearInvitation, invitationCode } from "./invitation"
import "./affiliate.css"

const errorText = (error: unknown) => (error instanceof Error ? error.message : "请求失败，请重试")

export function AffiliatePage() {
  const session = useSession()
  const owner = String(session?.user.userId ?? "")
  const [data, setData] = useState<AffiliateOverview | null>(null)
  const [access, setAccess] = useState({ owner: "", kolEnabled: false })
  const [members, setMembers] = useState<AffiliateMember[]>([])
  const [entries, setEntries] = useState<AffiliateEntry[]>([])
  const [scales, setScales] = useState<Record<string, string>>({})
  const [payouts, setPayouts] = useState<AffiliatePayout[]>([])
  const [preview, setPreview] = useState<AffiliateInvitation | null>(null)
  const [code, setCode] = useState(invitationCode)
  const [subject, setSubject] = useState("")
  const [line, setLine] = useState("")
  const [memberCursor, setMemberCursor] = useState("0")
  const [entryCursor, setEntryCursor] = useState("0")
  const [memberNext, setMemberNext] = useState<string | null>(null)
  const [entryNext, setEntryNext] = useState<string | null>(null)
  const [target, setTarget] = useState("")
  const [share, setShare] = useState("50")
  const [selected, setSelected] = useState<AffiliateMember | null>(null)
  const [created, setCreated] = useState<AffiliateInvitation | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null)
  const [revision, setRevision] = useState(0)
  const queryScope = useRef("")

  const showToast = useCallback((message: string, error = false) => {
    setToast(message ? { message, error } : null)
  }, [])
  const clearToast = useCallback(() => setToast(null), [])

  useEffect(() => {
    if (!code.trim()) {
      setPreview(null)
      return
    }
    const controller = new AbortController()
    setPreview(null)
    void affiliateApi
      .preview(code.trim(), controller.signal)
      .then(setPreview)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) showToast(errorText(reason), true)
      })
    return () => controller.abort()
  }, [code, showToast])

  useEffect(() => {
    if (!owner) return
    const controller = new AbortController()
    setLoading(true)
    const scope = `${owner}:${line}:${subject}`
    if (queryScope.current !== scope) {
      setData(null)
      queryScope.current = scope
    }
    void Promise.all([
      affiliateApi.overview(line, undefined, controller.signal).then(async (self) => {
        if (self.profile.userId !== owner) throw new Error("邀请资料与当前用户不匹配")
        const branch = self.profile.kolEnabled && subject && subject !== owner ? subject : undefined
        const [overview, page] = await Promise.all([
          branch ? affiliateApi.overview(line, branch, controller.signal) : Promise.resolve(self),
          affiliateApi.members(
            branch,
            !self.profile.kolEnabled && subject ? "0" : memberCursor,
            controller.signal,
          ),
        ])
        return { self, overview, page }
      }),
      affiliateApi.entries(line, entryCursor, controller.signal),
      affiliateApi.payouts(controller.signal),
      loadAssetScales(controller.signal),
    ])
      .then(([{ self, overview, page }, history, payments, assetScales]) => {
        if (controller.signal.aborted) return
        for (const row of [
          ...overview.balances,
          ...history.items,
          ...payments.items,
          ...page.items.flatMap((member) => member.contributions),
        ]) {
          const scale = assetScales[row.asset]
          if (!scale || !/^10*$/.test(scale))
            throw new Error(`币种 ${row.asset} 的精度尚未就绪，请刷新重试`)
        }
        setScales(assetScales)
        setAccess({ owner, kolEnabled: self.profile.kolEnabled })
        if (!self.profile.kolEnabled) {
          setSubject("")
          setSelected(null)
          setCreated(null)
          setTarget("")
          setShare("50")
          if (subject) setMemberCursor("0")
        }
        setData(overview)
        setMembers(page.items)
        setMemberNext(page.nextCursor)
        setEntries(history.items)
        setEntryNext(history.nextCursor)
        setPayouts(payments.items)
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          showToast(errorText(reason), true)
          setAccess({ owner, kolEnabled: false })
          setData(null)
          setMembers([])
          setSelected(null)
          setCreated(null)
          setTarget("")
          setShare("50")
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [owner, line, subject, memberCursor, entryCursor, revision, showToast])

  async function act(operation: () => Promise<unknown>, message: string) {
    if (busy) return
    setBusy(true)
    try {
      await operation()
      if (String(loadSession()?.user.userId ?? "") !== owner) return
      showToast(message, false)
      setRevision((value) => value + 1)
    } catch (reason) {
      if (String(loadSession()?.user.userId ?? "") === owner) showToast(errorText(reason), true)
    } finally {
      setBusy(false)
    }
  }

  function handleCopy(text: string, label: string) {
    if (!text) {
      showToast(label, false)
      return
    }
    void navigator.clipboard
      .writeText(text)
      .then(() => showToast(label, false))
      .catch((reason: unknown) => showToast(errorText(reason), true))
  }

  const kolEnabled = access.owner === owner && access.kolEnabled
  const viewingOwn = !kolEnabled || !subject || subject === owner

  return (
    <main className="container section affiliate-page">
      {toast && <TradeToast message={toast.message} error={toast.error} onClose={clearToast} />}

      <div className="affiliate-heading">
        <div>
          <h1>{kolEnabled ? t("邀请与合作") : t("邀请返佣")}</h1>
          <p className="affiliate-muted">
            {kolEnabled
              ? t("邀请好友，查看交易贡献与佣金。团队按约定比例逐级分配。")
              : t("邀请好友注册并交易，获取专属短邀请码、注册链接与高清邀请函。")}
          </p>
        </div>
        {owner && (
          <Button
            tone="outline"
            disabled={loading}
            onClick={() => setRevision((value) => value + 1)}
          >
            {t("刷新")}
          </Button>
        )}
      </div>

      <AffiliateHeroSection
        owner={owner}
        kolEnabled={kolEnabled}
        viewingOwn={viewingOwn}
        data={data}
        code={code}
        preview={preview}
        busy={busy}
        onCodeChange={(next) => setCode(next)}
        onClearSubject={() => {
          setSubject("")
          setMemberCursor("0")
          setSelected(null)
        }}
        onCopy={handleCopy}
        onAccept={async (trimmed) => {
          await act(async () => {
            await affiliateApi.accept(trimmed)
            clearInvitation()
            setCode("")
            setPreview(null)
          }, "邀请已接受，后续符合条件的手续费将自动核算")
        }}
        onError={(message) => showToast(message, true)}
      />

      {!owner ? (
        <Panel>
          <p className="affiliate-muted">
            {t(
              "每位注册用户都可以邀请好友。登录后查看你的专属短邀请码、注册链接、邀请函及返佣明细。",
            )}
          </p>
        </Panel>
      ) : (
        <>
          <AffiliateBalancesSection
            kolEnabled={kolEnabled}
            loading={loading}
            line={line}
            balances={data?.balances ?? []}
            scales={scales}
            onLineChange={(next) => {
              setLine(next)
              setEntryCursor("0")
            }}
          />

          <AffiliateMembersSection
            kolEnabled={kolEnabled}
            viewingOwn={viewingOwn}
            loading={loading}
            members={members}
            scales={scales}
            memberCursor={memberCursor}
            memberNext={memberNext}
            onSelectSubject={(userId) => {
              setSubject(userId)
              setMemberCursor("0")
              setSelected(null)
            }}
            onSelectMemberForShare={(member) => {
              setSelected(member)
              setTarget(member.userId)
              setShare(member.sharePpm === null ? "50" : String(member.sharePpm / 10000))
            }}
            onServerFirst={() => setMemberCursor("0")}
            onServerNext={() => memberNext && setMemberCursor(memberNext)}
          />

          {data && (
            <AffiliateKolSection
              owner={owner}
              kolEnabled={kolEnabled}
              viewingOwn={viewingOwn}
              data={data}
              target={target}
              share={share}
              selected={selected}
              created={created}
              busy={busy}
              onTargetChange={(next) => {
                setTarget(next)
                setSelected(null)
              }}
              onShareChange={setShare}
              onSaveCooperation={() =>
                void act(
                  async () => {
                    const ppm = percentPpm(share)
                    if (selected?.teamParentId) {
                      await affiliateApi.share(selected.userId, ppm)
                      setSelected(null)
                      setTarget("")
                      setCreated(null)
                    } else setCreated(await affiliateApi.invite(target, ppm))
                  },
                  selected?.teamParentId
                    ? "未来分配比例已更新，历史佣金保持原结果"
                    : "合作邀请已创建，接受后生效",
                )
              }
              onCopy={handleCopy}
              onReviewInvite={(inviteCode) => {
                setCode(inviteCode)
                window.scrollTo({ top: 0, behavior: "smooth" })
              }}
            />
          )}

          <AffiliateCommissionsSection
            kolEnabled={kolEnabled}
            viewingOwn={viewingOwn}
            loading={loading}
            entries={entries}
            payouts={payouts}
            scales={scales}
            settlementHours={data?.settings.settlementHours ?? 24}
            entryCursor={entryCursor}
            entryNext={entryNext}
            onServerFirst={() => setEntryCursor("0")}
            onServerNext={() => entryNext && setEntryCursor(entryNext)}
          />
        </>
      )}
    </main>
  )
}
