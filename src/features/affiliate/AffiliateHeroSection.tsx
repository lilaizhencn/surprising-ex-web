import { Check, Copy, Download, QrCode, Sparkles, X } from "lucide-react"
import QRCode from "qrcode"
import { useEffect, useState } from "react"
import type { AffiliateInvitation, AffiliateOverview } from "../../api/affiliate"
import { Button, Field, Panel } from "../../components/ui/Primitives"
import { t, tf } from "../../i18n"
import { clearInvitation, registrationInviteLink } from "./invitation"
import { downloadInvitationPoster, renderInvitationPoster } from "./posterGenerator"

export function AffiliateHeroSection({
  owner,
  kolEnabled,
  viewingOwn,
  data,
  code,
  preview,
  busy,
  onCodeChange,
  onClearSubject,
  onCopy,
  onAccept,
  onError,
}: {
  readonly owner: string
  readonly kolEnabled: boolean
  readonly viewingOwn: boolean
  readonly data: AffiliateOverview | null
  readonly code: string
  readonly preview: AffiliateInvitation | null
  readonly busy: boolean
  readonly onCodeChange: (next: string) => void
  readonly onClearSubject: () => void
  readonly onCopy: (text: string, label: string) => void
  readonly onAccept: (code: string) => Promise<void>
  readonly onError: (message: string) => void
}) {
  const [qrThumb, setQrThumb] = useState("")
  const [posterUrl, setPosterUrl] = useState("")
  const [posterOpen, setPosterOpen] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [copiedKey, setCopiedKey] = useState("")

  const inviteCode = data?.profile.inviteCode ?? ""
  const exclusiveLink = inviteCode ? registrationInviteLink(inviteCode) : ""
  const rebateRatePercent = data ? data.rootRatePpm / 10000 : 0
  const registrationQuery = `invite=${encodeURIComponent(code)}&redirect=%2Faffiliate`

  useEffect(() => {
    if (!exclusiveLink) {
      setQrThumb("")
      return
    }
    let active = true
    void QRCode.toDataURL(exclusiveLink, {
      width: 140,
      margin: 1,
      color: { dark: "#0a0d1a", light: "#ffffff" },
    }).then((url) => {
      if (active) setQrThumb(url)
    })
    return () => {
      active = false
    }
  }, [exclusiveLink])

  async function handleOpenPoster() {
    if (!inviteCode || !data) return
    try {
      const url = await renderInvitationPoster({
        inviteCode,
        rebateRatePercent,
        userId: data.profile.userId,
      })
      setPosterUrl(url)
      setPosterOpen(true)
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "生成邀请函失败")
    }
  }

  async function handleDownloadPoster() {
    if (!inviteCode || !data || downloading) return
    setDownloading(true)
    try {
      await downloadInvitationPoster({
        inviteCode,
        rebateRatePercent,
        userId: data.profile.userId,
      })
      onCopy("", "专属邀请函已下载")
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "下载邀请函失败")
    } finally {
      setDownloading(false)
    }
  }

  function triggerCopy(value: string, key: string, label: string) {
    setCopiedKey(key)
    onCopy(value, label)
    window.setTimeout(() => setCopiedKey((current) => (current === key ? "" : current)), 1800)
  }

  return (
    <>
      {owner && data && (
        <div className="affiliate-hero-grid">
          <Panel className="affiliate-hero-card">
            <div className="affiliate-hero-top">
              <div>
                <span className="affiliate-badge-gold">
                  <Sparkles size={13} aria-hidden="true" />
                  {viewingOwn
                    ? kolEnabled
                      ? t("KOL 专属推广名片")
                      : t("我的专属邀请权益")
                    : tf("成员 UID {p0}", { p0: data.profile.userId })}
                </span>
                <h2 className="affiliate-hero-title">
                  {viewingOwn
                    ? t("邀请好友交易，共享返佣红利")
                    : tf("成员 UID {p0} 推广概览", { p0: data.profile.userId })}
                </h2>
              </div>
              {!viewingOwn && (
                <Button tone="outline" onClick={onClearSubject}>
                  {t("返回我的团队")}
                </Button>
              )}
            </div>

            {viewingOwn && (
              <div className="affiliate-share-box">
                <div className="affiliate-share-row">
                  <div className="affiliate-share-field">
                    <span className="affiliate-field-label">{t("专属短邀请码")}</span>
                    <div className="affiliate-copy-pill">
                      <code className="affiliate-code-value mono">{inviteCode}</code>
                      <button
                        type="button"
                        className="affiliate-icon-btn"
                        onClick={() => triggerCopy(inviteCode, "code", "邀请码已复制")}
                        aria-label={t("复制邀请码")}
                      >
                        {copiedKey === "code" ? <Check size={14} /> : <Copy size={14} />}
                        <span>{copiedKey === "code" ? t("已复制") : t("复制")}</span>
                      </button>
                    </div>
                  </div>

                  <div className="affiliate-share-field affiliate-share-link-field">
                    <span className="affiliate-field-label">{t("专属注册链接")}</span>
                    <div className="affiliate-copy-pill">
                      <input
                        readOnly
                        className="affiliate-link-input mono"
                        value={exclusiveLink}
                        aria-label={t("专属邀请链接")}
                      />
                      <button
                        type="button"
                        className="affiliate-icon-btn"
                        onClick={() => triggerCopy(exclusiveLink, "link", "专属注册链接已复制")}
                      >
                        {copiedKey === "link" ? <Check size={14} /> : <Copy size={14} />}
                        <span>{copiedKey === "link" ? t("已复制") : t("复制链接")}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="affiliate-poster-actions">
                  <Button onClick={() => void handleDownloadPoster()} loading={downloading}>
                    <Download size={15} />
                    {t("下载专属邀请函")}
                  </Button>
                  <Button tone="outline" onClick={() => void handleOpenPoster()}>
                    <QrCode size={15} />
                    {t("预览邀请函与二维码")}
                  </Button>
                </div>
              </div>
            )}

            <div className="affiliate-kpi-grid">
              <div className="affiliate-kpi">
                <span>{kolEnabled ? t("平台顶层比例") : t("邀请返佣比例")}</span>
                <strong className="mono">{rebateRatePercent}%</strong>
              </div>
              <div className="affiliate-kpi">
                <span>{t("直接邀请")}</span>
                <strong className="mono">{data.counts.directInviteCount}</strong>
              </div>
              {kolEnabled && (
                <div className="affiliate-kpi">
                  <span>{t("团队邀请")}</span>
                  <strong className="mono">{data.counts.teamInviteCount}</strong>
                </div>
              )}
              <div className="affiliate-kpi">
                <span>{t("结算状态")}</span>
                <strong>{data.profile.autoSettlement ? t("自动结算") : t("手动结算")}</strong>
              </div>
            </div>
          </Panel>

          {viewingOwn && qrThumb && (
            <Panel className="affiliate-qr-card">
              <div className="affiliate-qr-frame">
                <img src={qrThumb} alt={t("专属邀请二维码")} />
              </div>
              <div className="affiliate-qr-caption">
                <strong>{t("扫码直达专属注册")}</strong>
                <span>{t("好友扫码即可自动绑定你的短邀请码")}</span>
              </div>
            </Panel>
          )}
        </div>
      )}

      <Panel className="affiliate-bind-panel">
        <div className="affiliate-bind-row">
          <div>
            <h2>{t("接受邀请")}</h2>
            <p className="affiliate-muted">
              {t("输入好友的短邀请码或合作邀请码，确认后即可绑定邀请关系。")}
            </p>
          </div>
          <div className="affiliate-bind-controls">
            <Field label={t("邀请码")}>
              <input
                aria-label={t("邀请码")}
                className="affiliate-compact-input mono"
                placeholder={t("输入 8 位邀请码")}
                value={code}
                maxLength={64}
                onChange={(event) => onCodeChange(event.target.value)}
              />
            </Field>
            {owner ? (
              <Button
                disabled={!preview || busy || (preview.cooperation && !kolEnabled)}
                onClick={() =>
                  void onAccept(code.trim()).then(() => {
                    clearInvitation()
                  })
                }
              >
                {t("确认接受邀请")}
              </Button>
            ) : (
              <div className="affiliate-actions">
                <a className="button button-primary" href={`/auth/register?${registrationQuery}`}>
                  {t("注册并接受邀请")}
                </a>
                <a className="button button-outline" href={`/auth/login?${registrationQuery}`}>
                  {t("已有账户，登录接受")}
                </a>
              </div>
            )}
          </div>
        </div>
        {preview && (
          <div className="affiliate-preview-banner">
            {preview.cooperation && !kolEnabled ? (
              <span>{t("该邀请暂不可用，请联系邀请人。")}</span>
            ) : (
              <span>
                {t("邀请人 UID ")}
                {preview.inviterId} ·{" "}
                {preview.cooperation
                  ? tf("团队合作：你获得所在分支上级佣金的 {p0}%", {
                      p0: Number(preview.sharePpm) / 10000,
                    })
                  : t("普通邀请")}
                {preview.cooperation && " · 加入后，你本人交易不再给团队上级返佣。"}
              </span>
            )}
            <a
              className="button button-outline"
              href={`surprising://affiliate?invite=${encodeURIComponent(code.trim())}`}
            >
              {t("在 App 中打开邀请")}
            </a>
          </div>
        )}
      </Panel>

      {posterOpen && posterUrl && (
        <div
          className="affiliate-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t("专属邀请函预览")}
        >
          <div className="affiliate-modal">
            <div className="affiliate-modal-head">
              <h3>{t("专属邀请函预览")}</h3>
              <button
                type="button"
                className="affiliate-modal-close"
                aria-label={t("关闭")}
                onClick={() => setPosterOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="affiliate-poster-preview">
              <img src={posterUrl} alt={t("专属邀请函")} />
            </div>
            <div className="affiliate-modal-foot">
              <Button tone="outline" onClick={() => setPosterOpen(false)}>
                {t("关闭")}
              </Button>
              <Button onClick={() => void handleDownloadPoster()} loading={downloading}>
                <Download size={15} />
                {t("保存高清邀请函 (.png)")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
