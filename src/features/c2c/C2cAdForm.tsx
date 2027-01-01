import { Check, Clock, ShieldCheck } from "lucide-react"
import { useMemo, useState } from "react"
import { type C2cMarket, type c2cAccounts, c2cDecimal, type c2cMarkets } from "../../api/c2cTrading"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { t, useLocale } from "../../i18n"

const PAYMENT_WINDOWS = [900, 1800, 2700, 3600] as const

export function AdForm({
  market,
  catalog,
  selectMarket,
  accounts,
  paymentMethods,
  disabled,
  verify,
  submit,
}: {
  market: C2cMarket | undefined
  catalog: C2cMarket[]
  selectMarket: (id: string) => void
  accounts: Awaited<ReturnType<typeof c2cAccounts>>["items"]
  paymentMethods: Awaited<ReturnType<typeof c2cMarkets>>["paymentMethods"]
  disabled: boolean
  verify: React.ReactNode
  submit: (payload: Record<string, unknown>) => void
}) {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")
  const [side, setSide] = useState<"SELL" | "BUY">("SELL")
  const [price, setPrice] = useState("")
  const [quantity, setQuantity] = useState("")
  const [minFiat, setMinFiat] = useState("")
  const [maxFiat, setMaxFiat] = useState("")
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([])
  const [selectedMethods, setSelectedMethods] = useState<string[]>([])
  const [paymentWindowSeconds, setPaymentWindowSeconds] = useState<number>(
    market?.paymentWindowSeconds ?? 900,
  )
  const [minCompleted, setMinCompleted] = useState("0")
  const [terms, setTerms] = useState("")
  const [formError, setFormError] = useState("")

  const matchingMethods = useMemo(
    () => paymentMethods.filter((method) => market && method.currencies.includes(market.fiat)),
    [paymentMethods, market],
  )
  const approvedAccounts = useMemo(
    () => accounts.filter((a) => a.status === "APPROVED" && a.fiat === market?.fiat),
    [accounts, market],
  )
  const methodLabel = (code: string) =>
    t(paymentMethods.find((m) => m.code === code)?.label || code)

  const priceNum = Number(price)
  const qtyNum = Number(quantity)
  const totalFiat =
    Number.isFinite(priceNum) && priceNum > 0 && Number.isFinite(qtyNum) && qtyNum > 0
      ? priceNum * qtyNum
      : null

  const sanitizeDecimal = (raw: string) => raw.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1")

  const toggleAccount = (id: string) => {
    setFormError("")
    setSelectedAccountIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const toggleMethod = (code: string) => {
    setFormError("")
    setSelectedMethods((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
    )
  }

  const activeAccountIds = selectedAccountIds.filter((id) =>
    approvedAccounts.some((a) => a.accountId === id),
  )
  const activeMethods = selectedMethods.filter((code) =>
    matchingMethods.some((m) => m.code === code),
  )

  return (
    <form
      className="c2c-ad-composer"
      onSubmit={(event) => {
        event.preventDefault()
        if (!market || disabled) return
        setFormError("")
        if (!Number.isFinite(priceNum) || priceNum <= 0) {
          setFormError(isZh ? "请输入有效的单价" : "Enter a valid unit price.")
          return
        }
        if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
          setFormError(isZh ? "请输入有效的总数量" : "Enter a valid total quantity.")
          return
        }
        const minVal = Number(minFiat)
        const maxVal = Number(maxFiat)
        if (
          !Number.isFinite(minVal) ||
          !Number.isFinite(maxVal) ||
          minVal <= 0 ||
          maxVal < minVal
        ) {
          setFormError(isZh ? "请填写正确的单笔限额区间" : "Enter valid min and max order limits.")
          return
        }
        if (totalFiat !== null && minVal > totalFiat) {
          setFormError(
            isZh ? "单笔最低限额不能超过总法币额" : "Min limit cannot exceed total fiat value.",
          )
          return
        }
        if (side === "SELL") {
          const picked = approvedAccounts.filter((a) => activeAccountIds.includes(a.accountId))
          if (picked.length === 0) {
            setFormError(
              isZh
                ? "请至少选择一个已审核通过的收款账户"
                : "Select at least one approved payment account.",
            )
            return
          }
          submit({
            marketId: market.marketId,
            side,
            price: price.trim(),
            quantity: quantity.trim(),
            minFiat: minFiat.trim(),
            maxFiat: maxFiat.trim(),
            methodCodes: Array.from(new Set(picked.map((a) => a.methodCode))),
            paymentAccountIds: picked.map((a) => a.accountId),
            paymentWindowSeconds,
            terms: terms.trim(),
            minCompleted: Math.max(0, Math.floor(Number(minCompleted) || 0)),
          })
          return
        }
        if (activeMethods.length === 0) {
          setFormError(isZh ? "请至少选择一种付款方式" : "Select at least one payment method.")
          return
        }
        submit({
          marketId: market.marketId,
          side,
          price: price.trim(),
          quantity: quantity.trim(),
          minFiat: minFiat.trim(),
          maxFiat: maxFiat.trim(),
          methodCodes: activeMethods,
          paymentAccountIds: [],
          paymentWindowSeconds,
          terms: terms.trim(),
          minCompleted: Math.max(0, Math.floor(Number(minCompleted) || 0)),
        })
      }}
    >
      <div className="c2c-ad-composer-head">
        <div>
          <h2>{t("发布广告")}</h2>
          {market ? (
            <span className="c2c-ad-range-hint mono">
              {isZh ? "市场单笔限额" : "Market limits"}: {c2cDecimal(market.minFiat)} –{" "}
              {c2cDecimal(market.maxFiat)} {market.fiat}
            </span>
          ) : null}
        </div>
        <fieldset className="c2c-side-switch" aria-label={t("广告方向")}>
          <button
            type="button"
            className="c2c-side-buy"
            aria-pressed={side === "SELL"}
            disabled={disabled}
            onClick={() => {
              setSide("SELL")
              setFormError("")
            }}
          >
            {isZh ? "我要出售" : t("商家出售")}
          </button>
          <button
            type="button"
            className="c2c-side-sell"
            aria-pressed={side === "BUY"}
            disabled={disabled}
            onClick={() => {
              setSide("BUY")
              setFormError("")
            }}
          >
            {isZh ? "我要购买" : t("商家购买")}
          </button>
        </fieldset>
      </div>

      <fieldset className="c2c-ad-composer-body" disabled={disabled}>
        <div className="c2c-ad-grid-3">
          <div className="c2c-select-field">
            <span>{t("市场")}</span>
            <DropdownSelect
              aria-label={t("市场")}
              value={market?.marketId || ""}
              placeholder=""
              noResultsLabel=""
              onChange={(event) => {
                selectMarket(event.target.value)
                setSelectedAccountIds([])
                setSelectedMethods([])
                setFormError("")
              }}
            >
              {catalog.map((m) => (
                <option key={m.marketId} value={m.marketId}>
                  {`${m.asset} / ${m.fiat}`}
                </option>
              ))}
            </DropdownSelect>
          </div>

          <label className="c2c-ad-field">
            <span>
              {t("单价")} {market ? `(${market.fiat})` : ""}
            </span>
            <input
              name="price"
              inputMode="decimal"
              value={price}
              placeholder="0.00"
              onChange={(e) => {
                setPrice(sanitizeDecimal(e.target.value))
                setFormError("")
              }}
              required
            />
          </label>

          <label className="c2c-ad-field">
            <span>
              {t("总数量")} {market ? `(${market.asset})` : ""}
            </span>
            <input
              name="quantity"
              inputMode="decimal"
              value={quantity}
              placeholder="0.00"
              onChange={(e) => {
                setQuantity(sanitizeDecimal(e.target.value))
                setFormError("")
              }}
              required
            />
          </label>
        </div>

        <div className="c2c-ad-summary-strip">
          <div className="c2c-ad-summary-item">
            <span>{isZh ? "预计总法币额" : "Estimated total"}</span>
            <strong className="mono">
              {totalFiat !== null && market
                ? `${totalFiat.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${market.fiat}`
                : "—"}
            </strong>
          </div>
          {market ? (
            <div className="c2c-ad-summary-item">
              <span>{isZh ? "市场单笔限额" : "Market limits"}</span>
              <strong className="mono">
                {c2cDecimal(market.minFiat)} – {c2cDecimal(market.maxFiat)} {market.fiat}
              </strong>
            </div>
          ) : null}
        </div>

        <div className="c2c-ad-grid-3">
          <label className="c2c-ad-field">
            <span>
              {t("单笔最低法币金额")} {market ? `(${market.fiat})` : ""}
            </span>
            <input
              name="min"
              inputMode="decimal"
              value={minFiat}
              placeholder={market ? c2cDecimal(market.minFiat) : "100"}
              onChange={(e) => {
                setMinFiat(sanitizeDecimal(e.target.value))
                setFormError("")
              }}
              required
            />
          </label>

          <label className="c2c-ad-field">
            <span>
              {t("单笔最高法币金额")} {market ? `(${market.fiat})` : ""}
            </span>
            <input
              name="max"
              inputMode="decimal"
              value={maxFiat}
              placeholder={
                totalFiat !== null
                  ? String(Math.floor(totalFiat))
                  : market
                    ? c2cDecimal(market.maxFiat)
                    : "50000"
              }
              onChange={(e) => {
                setMaxFiat(sanitizeDecimal(e.target.value))
                setFormError("")
              }}
              required
            />
          </label>

          <label className="c2c-ad-field">
            <span>{isZh ? "对手方最低成单数" : "Min completed orders"}</span>
            <input
              name="minCompleted"
              inputMode="numeric"
              value={minCompleted}
              onChange={(e) => setMinCompleted(e.target.value.replace(/[^0-9]/g, ""))}
            />
          </label>
        </div>

        <div className="c2c-ad-picker-block">
          <div className="c2c-ad-picker-head">
            <span>
              <Clock size={13} aria-hidden="true" />
              {isZh ? "付款时限" : "Payment window"}
            </span>
          </div>
          <div className="c2c-ad-chip-row">
            {PAYMENT_WINDOWS.map((sec) => {
              const active = paymentWindowSeconds === sec
              return (
                <button
                  key={sec}
                  type="button"
                  className={`c2c-ad-chip${active ? " is-active" : ""}`}
                  aria-pressed={active}
                  onClick={() => setPaymentWindowSeconds(sec)}
                >
                  {sec / 60} {isZh ? "分钟" : "min"}
                </button>
              )
            })}
          </div>
        </div>

        <div className="c2c-ad-picker-block">
          <div className="c2c-ad-picker-head">
            <span>
              <ShieldCheck size={13} aria-hidden="true" />
              {side === "SELL"
                ? isZh
                  ? "选择收款账户（支持多选）"
                  : "Receive accounts (multi-select)"
                : isZh
                  ? "选择付款方式（支持多选）"
                  : "Payment methods (multi-select)"}
            </span>
          </div>
          {side === "SELL" ? (
            approvedAccounts.length === 0 ? (
              <p className="c2c-muted">
                {isZh
                  ? `当前 ${market?.fiat ?? ""} 暂无已审核通过的收款账户，请先在「收款账户」中添加并完成审核。`
                  : `No approved ${market?.fiat ?? ""} payment accounts yet.`}
              </p>
            ) : (
              <div className="c2c-ad-chip-row">
                {approvedAccounts.map((acc) => {
                  const active = activeAccountIds.includes(acc.accountId)
                  return (
                    <button
                      key={acc.accountId}
                      type="button"
                      className={`c2c-ad-chip${active ? " is-active" : ""}`}
                      aria-pressed={active}
                      onClick={() => toggleAccount(acc.accountId)}
                    >
                      {active ? <Check size={12} aria-hidden="true" /> : null}
                      <span>{methodLabel(acc.methodCode)}</span>
                      <small className="mono">{acc.maskedLabel}</small>
                    </button>
                  )
                })}
              </div>
            )
          ) : (
            <div className="c2c-ad-chip-row">
              {matchingMethods.map((method) => {
                const active = activeMethods.includes(method.code)
                return (
                  <button
                    key={method.code}
                    type="button"
                    className={`c2c-ad-chip${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => toggleMethod(method.code)}
                  >
                    {active ? <Check size={12} aria-hidden="true" /> : null}
                    <span>{t(method.label)}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <label className="c2c-ad-terms">
          <div className="c2c-ad-terms-head">
            <span>{t("交易条款")}</span>
            <small className="mono">{terms.length} / 2000</small>
          </div>
          <textarea
            name="terms"
            value={terms}
            maxLength={2000}
            placeholder={
              isZh
                ? "如：请务必使用本人实名账户转账，转账备注请勿填写 BTC/USDT 等敏感词。"
                : "e.g., Pay from your own verified account only. No crypto keywords in remarks."
            }
            onChange={(e) => setTerms(e.target.value)}
          />
        </label>

        {verify}

        {formError ? (
          <p className="c2c-error" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="c2c-ad-submit-row">
          <button type="submit" className="c2c-primary" disabled={disabled || !market}>
            {t("确认发布广告")}
          </button>
        </div>
      </fieldset>
    </form>
  )
}
