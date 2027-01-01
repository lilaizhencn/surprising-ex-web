import { type MutableRefObject, type ReactNode, useState } from "react"
import {
  accountSchema,
  type C2cMarket,
  type c2cAccounts,
  type c2cMarkets,
  c2cWrite,
  challengeC2c,
  type Verification,
} from "../../api/c2cTrading"
import { useConfirmDialog } from "../../components/ui/ConfirmDialog"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { EmptyStateGlyph } from "../../components/ui/Primitives"
import { t, tf } from "../../i18n"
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
  field,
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
  const { confirm, dialog } = useConfirmDialog()
  const [selectedMethod, setSelectedMethod] = useState("")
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
              <article key={a.accountId} className="c2c-panel c2c-account-card">
                <div className="c2c-account-card-head">
                  <h2>
                    {methodLabel(a.methodCode)} · {a.fiat}
                  </h2>
                  <span className="c2c-status-pill">{c2cStatusLabel(a.status, a.status)}</span>
                </div>
                <p className="c2c-muted">{a.maskedLabel}</p>
                <button
                  type="button"
                  disabled={busy || a.status === "DISABLED"}
                  onClick={() => {
                    void confirm({
                      title: t("确认停用收款账户？"),
                      description: tf(
                        "{p0} · {p1} · {p2}\n账户：{p3}\n相关广告可能暂停，请核对后续状态。",
                        {
                          p0: a.methodCode,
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
          className="c2c-panel c2c-account-form"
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
            if (chosenMethod?.requiresBankName && !String(data.get("bank") ?? "").trim()) {
              setError(t("该收款方式需要填写开户银行。"))
              return
            }
            void act(async () => {
              const result = accountSchema.parse(
                await c2cWrite(owner, "/payment-accounts", {
                  accountId: null,
                  revision: "0",
                  fiat: market?.fiat,
                  methodCode: String(data.get("method")),
                  details: {
                    holderName: String(data.get("holder")),
                    accountNumber: String(data.get("number")),
                    bankName: String(data.get("bank") ?? ""),
                    qrAttachmentId: null,
                  },
                  verification,
                }),
              )
              if (
                result.methodCode !== data.get("method") ||
                result.fiat !== market?.fiat ||
                result.status !== "PENDING"
              )
                throw Error(t("收款资料提交响应不匹配，请刷新并核对原账户列表。"))
              if (live.current) form.reset()
            }, t("收款资料已提交，审核通过后可使用"))
          }}
        >
          <h2>{t("添加实名收款账户")}</h2>
          <div className="c2c-account-fields">
            <div className="c2c-select-field">
              <span>{t("收款法币")}</span>
              <DropdownSelect
                aria-label={t("收款法币")}
                value={activeFiatMarketId}
                placeholder=""
                noResultsLabel=""
                onChange={(event) => setMarketId(event.target.value)}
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
                onChange={(event) => setSelectedMethod(event.target.value)}
              >
                {matchingMethods.map((m) => (
                  <option key={m.code} value={m.code}>
                    {t(m.label)}
                  </option>
                ))}
              </DropdownSelect>
            </div>
            <label>
              {t("本人姓名")}
              <input name="holder" required minLength={2} maxLength={80} autoComplete="name" />
            </label>
            <label>
              {t("收款账号")}
              <input name="number" required minLength={3} maxLength={128} autoComplete="off" />
            </label>
            {activeMethodObj?.requiresBankName && (
              <label className="c2c-account-full">
                {t("开户银行")}
                <input name="bank" required maxLength={120} />
              </label>
            )}
            <div className="c2c-account-verify c2c-account-full">
              {field(t("邮箱验证码"), verification.emailCode, (emailCode) =>
                setVerification({ ...verification, emailCode }),
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(() => challengeC2c(owner, "SECURITY_SETTINGS"), t("验证码已发送"))
                }
              >
                {t("获取设置验证码")}
              </button>
            </div>
            <div className="c2c-account-full">
              {field(t("验证器验证码（已绑定时）"), verification.totpCode, (totpCode) =>
                setVerification({ ...verification, totpCode }),
              )}
            </div>
            <button
              type="submit"
              className="c2c-primary c2c-account-full"
              disabled={busy || !market}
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
