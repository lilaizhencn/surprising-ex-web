import { Check, QrCode, RefreshCw, Send, Trash2, Upload } from "lucide-react"
import { type MutableRefObject, type ReactNode, useEffect, useRef, useState } from "react"
import { uploadC2cPaymentQr } from "../../api/c2c"
import {
  accountSchema,
  type C2cMarket,
  type c2cAccounts,
  type c2cMarkets,
  c2cWrite,
  challengeC2c,
  type Verification,
} from "../../api/c2cTrading"
import { loadMfaStatus } from "../../api/endpoints"
import { useConfirmDialog } from "../../components/ui/ConfirmDialog"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { EmptyStateGlyph } from "../../components/ui/Primitives"
import { t, tf, useLocale } from "../../i18n"
import { c2cStatusLabel } from "./C2cOrderPanel"

type FieldFn = (
  label: string,
  value: string,
  update: (value: string) => void,
  extra?: React.InputHTMLAttributes<HTMLInputElement>,
) => ReactNode

export function C2cAccountsTab({
  owner,
  loading = false,
  accounts,
  currentAccountPage,
  accountPages,
  setAccountPage,
  busy,
  catalog,
  market,
  marketId,
  setMarketId,
  verification,
  setVerification,
  setError,
  act,
  live,
}: {
  owner: string
  loading?: boolean
  accounts: Awaited<ReturnType<typeof c2cAccounts>>["items"]
  currentAccountPage: number
  accountPages: number
  setAccountPage: (page: number) => void
  busy: boolean
  catalog: Awaited<ReturnType<typeof c2cMarkets>> | null | undefined
  market: C2cMarket | undefined
  marketId: string
  setMarketId: (id: string) => void
  verification: Verification
  setVerification: (v: Verification) => void
  setError: (msg: string) => void
  act: (fn: () => Promise<unknown>, ok?: string) => Promise<void>
  live: MutableRefObject<boolean>
  field: FieldFn
}) {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")
  const { confirm, dialog } = useConfirmDialog()
  const [selectedMethod, setSelectedMethod] = useState("")
  const [mfaEnabled, setMfaEnabled] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [sendingCode, setSendingCode] = useState(false)
  const [qrAttachmentId, setQrAttachmentId] = useState<string | null>(null)
  const [qrPreviewUrl, setQrPreviewUrl] = useState("")
  const [qrUploading, setQrUploading] = useState(false)
  const qrInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const abort = new AbortController()
    void loadMfaStatus(abort.signal)
      .then((res) => {
        if (!abort.signal.aborted) setMfaEnabled(Boolean(res.enabled))
      })
      .catch(() => {})
    return () => abort.abort()
  }, [owner])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown > 0])

  useEffect(() => {
    return () => {
      if (qrPreviewUrl) URL.revokeObjectURL(qrPreviewUrl)
    }
  }, [qrPreviewUrl])

  const uniqueFiatMarkets = Array.from(
    new Map((catalog?.markets ?? []).map((row) => [row.fiat, row])).values(),
  )
  const activeFiatMarketId =
    uniqueFiatMarkets.find((m) => m.fiat === market?.fiat)?.marketId ??
    uniqueFiatMarkets[0]?.marketId ??
    marketId
  const matchingMethods =
    catalog?.paymentMethods.filter((m) => market && m.currencies.includes(market.fiat)) ?? []
  const methodLabel = (code: string) =>
    t(catalog?.paymentMethods.find((m) => m.code === code)?.label || code)
  const activeMethod = matchingMethods.some((m) => m.code === selectedMethod)
    ? selectedMethod
    : (matchingMethods[0]?.code ?? "")
  const activeMethodObj = matchingMethods.find((m) => m.code === activeMethod)
  const activeMethodName = activeMethodObj ? t(activeMethodObj.label) : ""

  const accountNumberLabel =
    activeMethod === "BANK_TRANSFER"
      ? isZh
        ? "银行卡号"
        : "Bank card number"
      : activeMethod === "ALIPAY"
        ? isZh
          ? "支付宝账号"
          : "Alipay account"
        : activeMethod === "WECHAT"
          ? isZh
            ? "微信号 / 绑定手机号"
            : "WeChat ID / Phone"
          : t("收款账号")

  const clearQr = () => {
    if (qrPreviewUrl) URL.revokeObjectURL(qrPreviewUrl)
    setQrPreviewUrl("")
    setQrAttachmentId(null)
    if (qrInputRef.current) qrInputRef.current.value = ""
  }

  const handleQrFile = async (file: File) => {
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setError(
        isZh
          ? "请上传 5 MB 以内的 JPG / PNG 收款二维码图片"
          : "Upload a JPG or PNG QR image up to 5 MB.",
      )
      return
    }
    setQrUploading(true)
    setError("")
    try {
      const id = crypto.randomUUID()
      const uploaded = await uploadC2cPaymentQr(owner, id, file)
      if (!live.current) return
      if (qrPreviewUrl) URL.revokeObjectURL(qrPreviewUrl)
      setQrPreviewUrl(URL.createObjectURL(file))
      setQrAttachmentId(uploaded.attachmentId)
    } catch (reason) {
      if (live.current) {
        setError(
          reason instanceof Error
            ? reason.message
            : isZh
              ? "二维码上传失败，请重试"
              : "QR upload failed.",
        )
      }
    } finally {
      if (live.current) setQrUploading(false)
    }
  }

  const handleSendCode = async () => {
    if (busy || sendingCode || cooldown > 0) return
    setSendingCode(true)
    try {
      await act(() => challengeC2c(owner, "SECURITY_SETTINGS"), t("验证码已发送"))
      if (live.current) setCooldown(60)
    } finally {
      if (live.current) setSendingCode(false)
    }
  }

  return (
    <>
      <div className="c2c-accounts-workspace">
        <div className="c2c-accounts-list">
          <div className="c2c-offers">
            {loading && accounts.length === 0 ? (
              [0, 1].map((slot) => (
                <div key={slot} className="c2c-panel c2c-skeleton-card" aria-hidden="true">
                  <span className="skeleton c2c-skel-line w-40" />
                  <span className="skeleton c2c-skel-line w-70" />
                </div>
              ))
            ) : accounts.length === 0 ? (
              <div className="c2c-offers-empty" role="status" aria-label={t("收款账户")}>
                <EmptyStateGlyph />
              </div>
            ) : null}
            {accounts.slice(currentAccountPage * 8, (currentAccountPage + 1) * 8).map((a) => (
              <article key={a.accountId} className="c2c-account-card">
                <div className="c2c-account-card-head">
                  <h2>
                    {methodLabel(a.methodCode)} · {a.fiat}
                  </h2>
                  <span className="c2c-status-pill">{c2cStatusLabel(a.status, a.status)}</span>
                </div>
                <p className="c2c-muted mono">{a.maskedLabel}</p>
                <div className="c2c-account-card-foot">
                  <button
                    type="button"
                    className="c2c-account-disable-btn"
                    disabled={busy || a.status === "DISABLED"}
                    onClick={() => {
                      void confirm({
                        title: t("确认停用收款账户？"),
                        description: tf(
                          "{p0} · {p1} · {p2}\n账户：{p3}\n相关广告可能暂停，请核对后续状态。",
                          {
                            p0: methodLabel(a.methodCode),
                            p1: a.fiat,
                            p2: a.maskedLabel,
                            p3: a.accountId,
                          },
                        ),
                        confirmLabel: t("停用账户"),
                        danger: true,
                      }).then((ok) => {
                        if (!ok) return
                        void act(() =>
                          c2cWrite(owner, `/payment-accounts/${a.accountId}/disable`, {
                            revision: a.revision,
                            verification,
                          }),
                        )
                      })
                    }}
                  >
                    {t("停用账户")}
                  </button>
                </div>
              </article>
            ))}
          </div>
          {accounts.length > 8 && (
            <nav className="c2c-action-row" aria-label={t("收款账户分页")}>
              <button
                type="button"
                disabled={currentAccountPage === 0}
                onClick={() => setAccountPage(Math.max(0, currentAccountPage - 1))}
              >
                {t("上一页")}
              </button>
              <span>
                {t("第 ")}
                {currentAccountPage + 1} / {accountPages} {t(" 页")}
              </span>
              <button
                type="button"
                disabled={currentAccountPage >= accountPages - 1}
                onClick={() => setAccountPage(currentAccountPage + 1)}
              >
                {t("下一页")}
              </button>
            </nav>
          )}
        </div>

        <form
          className="c2c-account-form"
          onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const data = new FormData(form)
            const chosenMethod = catalog?.paymentMethods.find(
              (row) => row.code === data.get("method"),
            )
            if (!market || !chosenMethod?.currencies.includes(market.fiat)) {
              setError(t("当前法币暂无可用收款方式，请选择其他市场。"))
              return
            }
            const bankMain = String(data.get("bank") ?? "").trim()
            const bankBranch = String(data.get("branch") ?? "").trim()
            if (chosenMethod.requiresBankName && !bankMain) {
              setError(t("该收款方式需要填写开户银行。"))
              return
            }
            const fullBankName = bankBranch ? `${bankMain} · ${bankBranch}` : bankMain
            void act(async () => {
              const result = accountSchema.parse(
                await c2cWrite(owner, "/payment-accounts", {
                  accountId: null,
                  revision: "0",
                  fiat: market.fiat,
                  methodCode: String(data.get("method")),
                  details: {
                    holderName: String(data.get("holder")).trim(),
                    accountNumber: String(data.get("number")).trim(),
                    bankName: chosenMethod.requiresBankName ? fullBankName : "",
                    qrAttachmentId: chosenMethod.supportsQr ? qrAttachmentId : null,
                  },
                  verification: {
                    emailCode: verification.emailCode.trim(),
                    totpCode: mfaEnabled ? verification.totpCode.trim() : "",
                  },
                }),
              )
              if (
                result.methodCode !== data.get("method") ||
                result.fiat !== market.fiat ||
                result.status !== "PENDING"
              )
                throw Error(t("收款资料提交响应不匹配，请刷新并核对原账户列表。"))
              if (live.current) {
                form.reset()
                clearQr()
              }
            }, t("收款资料已提交，审核通过后可使用"))
          }}
        >
          <div className="c2c-account-form-head">
            <h2>{t("添加实名收款账户")}</h2>
          </div>

          <div className="c2c-account-fields">
            <div className="c2c-select-field">
              <span>{t("收款法币")}</span>
              <DropdownSelect
                aria-label={t("收款法币")}
                value={activeFiatMarketId}
                placeholder=""
                noResultsLabel=""
                onChange={(event) => {
                  setMarketId(event.target.value)
                  clearQr()
                }}
              >
                {uniqueFiatMarkets.map((row) => (
                  <option key={row.marketId} value={row.marketId}>
                    {row.fiat}
                  </option>
                ))}
              </DropdownSelect>
            </div>

            <div className="c2c-select-field">
              <span>{t("收款方式")}</span>
              <input type="hidden" name="method" value={activeMethod} />
              <DropdownSelect
                aria-label={t("收款方式")}
                value={activeMethod}
                placeholder=""
                noResultsLabel=""
                onChange={(event) => {
                  setSelectedMethod(event.target.value)
                  clearQr()
                }}
              >
                {matchingMethods.map((m) => (
                  <option key={m.code} value={m.code}>
                    {t(m.label)}
                  </option>
                ))}
              </DropdownSelect>
            </div>

            <label className="c2c-acc-input-field">
              <span>{t("本人姓名")}</span>
              <input
                name="holder"
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
                placeholder={isZh ? "须与实名认证姓名一致" : "Must match verified KYC name"}
              />
            </label>

            <label className="c2c-acc-input-field">
              <span>{accountNumberLabel}</span>
              <input
                name="number"
                required
                minLength={3}
                maxLength={128}
                autoComplete="off"
                placeholder={isZh ? `请输入${accountNumberLabel}` : "Account number"}
              />
            </label>

            {activeMethodObj?.requiresBankName ? (
              <>
                <label className="c2c-acc-input-field">
                  <span>{t("开户银行")}</span>
                  <input
                    name="bank"
                    required
                    maxLength={80}
                    placeholder={isZh ? "如：中国工商银行" : "e.g. ICBC / Chase"}
                  />
                </label>
                <label className="c2c-acc-input-field">
                  <span>{isZh ? "开户支行（选填）" : "Branch (optional)"}</span>
                  <input
                    name="branch"
                    maxLength={80}
                    placeholder={isZh ? "如：北京朝阳支行" : "Branch name"}
                  />
                </label>
              </>
            ) : null}

            {activeMethodObj?.supportsQr ? (
              <div className="c2c-qr-upload-block c2c-account-full">
                <div className="c2c-qr-head">
                  <span>
                    <QrCode size={13} aria-hidden="true" />
                    {isZh
                      ? `${activeMethodName}收款二维码（选填，推荐上传）`
                      : `${activeMethodName} QR Code (optional)`}
                  </span>
                  {qrAttachmentId ? (
                    <span className="c2c-qr-ready-tag">
                      <Check size={11} aria-hidden="true" />
                      {isZh ? "已上传" : "Uploaded"}
                    </span>
                  ) : null}
                </div>
                <input
                  ref={qrInputRef}
                  type="file"
                  className="c2c-hidden-file-input"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy || qrUploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void handleQrFile(f)
                    e.target.value = ""
                  }}
                />
                {qrPreviewUrl ? (
                  <div className="c2c-qr-preview-row">
                    <img src={qrPreviewUrl} alt={isZh ? "收款二维码" : "Payment QR"} />
                    <div className="c2c-qr-preview-actions">
                      <button
                        type="button"
                        className="c2c-qr-action-btn"
                        disabled={busy || qrUploading}
                        onClick={() => qrInputRef.current?.click()}
                      >
                        <RefreshCw size={12} aria-hidden="true" />
                        {qrUploading
                          ? isZh
                            ? "上传中…"
                            : "Uploading…"
                          : isZh
                            ? "替换"
                            : "Replace"}
                      </button>
                      <button
                        type="button"
                        className="c2c-qr-action-btn is-danger"
                        disabled={busy || qrUploading}
                        onClick={clearQr}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        {isZh ? "移除" : "Remove"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="c2c-qr-drop-btn"
                    disabled={busy || qrUploading}
                    onClick={() => qrInputRef.current?.click()}
                  >
                    <Upload size={15} aria-hidden="true" />
                    <span>
                      {qrUploading
                        ? isZh
                          ? "上传中…"
                          : "Uploading…"
                        : isZh
                          ? `点击上传${activeMethodName}收款码`
                          : `Upload ${activeMethodName} QR code`}
                    </span>
                    <small>JPG / PNG · ≤5 MB</small>
                  </button>
                )}
              </div>
            ) : null}

            <div className="c2c-acc-input-field c2c-account-full">
              <span>{t("邮箱验证码")}</span>
              <div className="c2c-code-row">
                <input
                  value={verification.emailCode}
                  inputMode="numeric"
                  maxLength={12}
                  placeholder={isZh ? "请输入邮箱验证码" : "Email verification code"}
                  onChange={(e) => setVerification({ ...verification, emailCode: e.target.value })}
                />
                <button
                  type="button"
                  className="c2c-send-code-btn"
                  disabled={busy || sendingCode || cooldown > 0}
                  onClick={() => void handleSendCode()}
                >
                  <Send size={13} aria-hidden="true" />
                  <span>
                    {cooldown > 0
                      ? `${cooldown}s`
                      : sendingCode
                        ? isZh
                          ? "发送中…"
                          : "Sending…"
                        : isZh
                          ? "发送验证码"
                          : "Send code"}
                  </span>
                </button>
              </div>
            </div>

            {mfaEnabled ? (
              <label className="c2c-acc-input-field c2c-account-full">
                <span>{isZh ? "身份验证器验证码 (2FA)" : "Authenticator code (2FA)"}</span>
                <input
                  value={verification.totpCode}
                  inputMode="numeric"
                  maxLength={8}
                  placeholder={isZh ? "请输入 6 位动态验证码" : "6-digit code"}
                  onChange={(e) => setVerification({ ...verification, totpCode: e.target.value })}
                />
              </label>
            ) : null}

            <button
              type="submit"
              className="c2c-primary c2c-account-full"
              disabled={busy || qrUploading || !market || !activeMethod}
            >
              {t("提交实名收款审核")}
            </button>
          </div>
        </form>
      </div>
      {dialog}
    </>
  )
}
