import { Award, Check, ChevronDown, CreditCard, ShieldCheck, X } from "lucide-react"
import {
  type Dispatch,
  type MutableRefObject,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react"
import type {
  C2cAd,
  C2cMarket,
  C2cPendingTrade,
  C2cQuote,
  c2cAccounts,
  c2cMarkets,
  c2cMe,
  Verification,
} from "../../api/c2cTrading"
import { c2cDecimal, quoteSchema } from "../../api/c2cTrading"
import { request } from "../../api/client"
import { useConfirmDialog } from "../../components/ui/ConfirmDialog"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { EmptyStateGlyph } from "../../components/ui/Primitives"
import { t, tf } from "../../i18n"
import { unitsToDecimal } from "../../lib/units"
import { c2cPaymentMethodLabel, responseDeadline } from "./C2cOrderPanel"

type FieldFn = (
  label: string,
  value: string,
  update: (value: string) => void,
  extra?: React.InputHTMLAttributes<HTMLInputElement>,
) => ReactNode

export function C2cMarketTab({
  owner,
  side,
  setSide,
  busy,
  clearOfferSelection,
  marketId,
  setMarketId,
  catalog,
  market,
  minAmount,
  setMinAmount,
  maxAmount,
  setMaxAmount,
  setMethod,
  adsLoading,
  ads,
  adsError,
  refresh,
  available,
  pending,
  pendingError,
  act,
  choose,
  adMore,
  adOffset,
  setSelected,
  setQuote,
  setAdOffset,
  selected,
  confirmationPanel,
  setVerification,
  quantity,
  setQuantity,
  payment,
  setPayment,
  accounts,
  readReady,
  live,
  setQuoteDeadline,
  quote,
  quoteExpired,
  verify,
  operation,
  submit,
  field,
  me,
  onGoAccounts,
}: {
  owner: string
  me?: Awaited<ReturnType<typeof c2cMe>> | null | undefined
  onGoAccounts?: () => void
  side: "BUY" | "SELL"
  setSide: (side: "BUY" | "SELL") => void
  busy: boolean
  clearOfferSelection: () => void
  marketId: string
  setMarketId: (id: string) => void
  catalog: Awaited<ReturnType<typeof c2cMarkets>> | null | undefined
  market: C2cMarket | undefined
  minAmount: string
  setMinAmount: (v: string) => void
  maxAmount: string
  setMaxAmount: (v: string) => void
  method: string
  setMethod: (v: string) => void
  adsLoading: boolean
  ads: C2cAd[]
  adsError: string
  refresh: () => void
  available: boolean
  pending: C2cPendingTrade | null
  pendingError: string
  act: (fn: () => Promise<unknown>, ok?: string) => Promise<void>
  choose: (ad: C2cAd) => Promise<void>
  adMore: boolean
  adOffset: number
  setSelected: (ad: C2cAd | null) => void
  setQuote: (q: C2cQuote | null) => void
  setAdOffset: Dispatch<SetStateAction<number>>
  selected: C2cAd | null
  confirmationPanel: MutableRefObject<HTMLElement | null>
  setVerification: (v: Verification) => void
  quantity: string
  setQuantity: (v: string) => void
  payment: string
  setPayment: (v: string) => void
  accounts: Awaited<ReturnType<typeof c2cAccounts>>["items"]
  readReady: Record<string, boolean>
  live: MutableRefObject<boolean>
  setQuoteDeadline: (d: number) => void
  quote: C2cQuote | null
  quoteExpired: boolean
  verify: ReactNode
  operation: MutableRefObject<boolean>
  submit: (kind: "AD_PUBLISH" | "ORDER_CREATE", body: Record<string, unknown>) => Promise<void>
  field: FieldFn
}) {
  const { confirm, dialog } = useConfirmDialog()
  const [onlyPremium, setOnlyPremium] = useState(false)
  const [onlyFreezeGuarantee, setOnlyFreezeGuarantee] = useState(false)
  const [selectedMethods, setSelectedMethods] = useState<string[]>([])
  const [methodMenuOpen, setMethodMenuOpen] = useState(false)
  const methodMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!methodMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !methodMenuRef.current?.contains(event.target)) {
        setMethodMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMethodMenuOpen(false)
    }
    window.addEventListener("pointerdown", onPointerDown)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("pointerdown", onPointerDown)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [methodMenuOpen])

  const availableMethods =
    catalog?.paymentMethods.filter((m) => !market || m.currencies.includes(market.fiat)) ?? []
  const selectedMethodLabels = availableMethods
    .filter((m) => selectedMethods.includes(m.code))
    .map((m) => t(m.label))
  const methodSummary =
    selectedMethodLabels.length === 0
      ? t("全部方式")
      : selectedMethodLabels.length === 1
        ? (selectedMethodLabels[0] ?? t("全部方式"))
        : tf("已选 {p0} 项", { p0: String(selectedMethodLabels.length) })
  const sanitizeAmount = (raw: string) => raw.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1")
  const hasAmountFilter = minAmount.trim() !== "" || maxAmount.trim() !== ""

  const blacklisted = Boolean(me?.blacklisted)
  const visibleAds = ads.filter((ad) => {
    if (ad.market.marketId !== marketId || ad.side !== (side === "BUY" ? "SELL" : "BUY"))
      return false
    if (onlyPremium && !ad.merchant?.premiumVerified) return false
    if (onlyFreezeGuarantee && !ad.merchant?.freezeCompensation) return false
    if (
      selectedMethods.length > 0 &&
      !ad.methodCodes.some((code) => selectedMethods.includes(code))
    )
      return false
    const minVal = minAmount.trim() ? Number(minAmount) : null
    const maxVal = maxAmount.trim() ? Number(maxAmount) : null
    if (minVal !== null && Number.isFinite(minVal) && Number(ad.maxFiat) < minVal) return false
    if (maxVal !== null && Number.isFinite(maxVal) && Number(ad.minFiat) > maxVal) return false
    return true
  })
  return (
    <>
      <div className="c2c-filter-bar">
        <div className="c2c-filter-toolbar">
          <div className="c2c-select-field c2c-side-field">
            <span>{t("交易方向")}</span>
            <fieldset className="c2c-side-switch" aria-label={t("交易方向")}>
              <button
                type="button"
                className="c2c-side-buy"
                aria-pressed={side === "BUY"}
                disabled={busy}
                onClick={() => {
                  setSide("BUY")
                  clearOfferSelection()
                }}
              >
                {t("我要买")}
              </button>
              <button
                type="button"
                className="c2c-side-sell"
                aria-pressed={side === "SELL"}
                disabled={busy}
                onClick={() => {
                  setSide("SELL")
                  clearOfferSelection()
                }}
              >
                {t("我要卖")}
              </button>
            </fieldset>
          </div>

          <div className="c2c-select-field c2c-compact-select">
            <span>{t("币种")}</span>
            <DropdownSelect
              aria-label={t("币种")}
              value={market?.asset ?? ""}
              placeholder=""
              noResultsLabel=""
              onChange={(event) => {
                const nextAsset = event.target.value
                const currentFiat = market?.fiat ?? ""
                const next =
                  catalog?.markets.find((m) => m.asset === nextAsset && m.fiat === currentFiat) ??
                  catalog?.markets.find((m) => m.asset === nextAsset)
                if (next) {
                  setMarketId(next.marketId)
                  setMinAmount("")
                  setMaxAmount("")
                  setSelectedMethods([])
                  setMethod("")
                  clearOfferSelection()
                }
              }}
            >
              {Array.from(new Set(catalog?.markets.map((m) => m.asset) ?? [])).map((asset) => (
                <option key={asset} value={asset}>
                  {asset}
                </option>
              ))}
            </DropdownSelect>
          </div>

          <div className="c2c-select-field c2c-compact-select">
            <span>{t("法币")}</span>
            <DropdownSelect
              aria-label={t("法币")}
              value={market?.fiat ?? ""}
              placeholder=""
              noResultsLabel=""
              onChange={(event) => {
                const nextFiat = event.target.value
                const next = catalog?.markets.find(
                  (m) => m.asset === (market?.asset ?? "") && m.fiat === nextFiat,
                )
                if (next) {
                  setMarketId(next.marketId)
                  setMinAmount("")
                  setMaxAmount("")
                  setSelectedMethods([])
                  setMethod("")
                  clearOfferSelection()
                }
              }}
            >
              {Array.from(
                new Set(
                  (catalog?.markets ?? [])
                    .filter((m) => !market || m.asset === market.asset)
                    .map((m) => m.fiat),
                ),
              ).map((fiat) => (
                <option key={fiat} value={fiat}>
                  {fiat}
                </option>
              ))}
            </DropdownSelect>
          </div>

          <div className="c2c-select-field c2c-amount-field">
            <span>{t("金额区间")}</span>
            <div className="c2c-amount-box">
              <input
                aria-label={t("最小金额")}
                placeholder={t("最小")}
                value={minAmount}
                inputMode="decimal"
                maxLength={20}
                onChange={(event) => {
                  setMinAmount(sanitizeAmount(event.target.value))
                  clearOfferSelection()
                }}
              />
              <span className="c2c-range-sep" aria-hidden="true">
                –
              </span>
              <input
                aria-label={t("最大金额")}
                placeholder={t("最大")}
                value={maxAmount}
                inputMode="decimal"
                maxLength={20}
                onChange={(event) => {
                  setMaxAmount(sanitizeAmount(event.target.value))
                  clearOfferSelection()
                }}
              />
              {hasAmountFilter ? (
                <button
                  type="button"
                  className="c2c-amount-clear"
                  aria-label={t("Clear")}
                  onClick={() => {
                    setMinAmount("")
                    setMaxAmount("")
                    clearOfferSelection()
                  }}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              ) : market?.fiat ? (
                <span className="c2c-amount-unit mono">{market.fiat}</span>
              ) : null}
            </div>
          </div>

          <div className="c2c-select-field c2c-method-dropdown-wrap" ref={methodMenuRef}>
            <span>{t("支付方式")}</span>
            <button
              type="button"
              className={`c2c-method-trigger ${selectedMethods.length > 0 ? "has-selection" : ""}`}
              aria-expanded={methodMenuOpen}
              aria-haspopup="listbox"
              onClick={() => setMethodMenuOpen((open) => !open)}
            >
              <CreditCard size={14} className="c2c-method-icon" aria-hidden="true" />
              <span className="c2c-method-summary">{methodSummary}</span>
              <ChevronDown
                size={14}
                className={`c2c-method-chevron ${methodMenuOpen ? "open" : ""}`}
                aria-hidden="true"
              />
            </button>
            {methodMenuOpen ? (
              <div className="c2c-method-popover" role="listbox" aria-multiselectable="true">
                <div className="c2c-method-popover-head">
                  <span>{t("选择支付方式")}</span>
                  {selectedMethods.length > 0 ? (
                    <button
                      type="button"
                      className="c2c-method-reset"
                      onClick={() => {
                        setSelectedMethods([])
                        setMethod("")
                        clearOfferSelection()
                      }}
                    >
                      {t("重置")}
                    </button>
                  ) : null}
                </div>
                <div className="c2c-method-options">
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedMethods.length === 0}
                    className={`c2c-method-option ${selectedMethods.length === 0 ? "checked" : ""}`}
                    onClick={() => {
                      setSelectedMethods([])
                      setMethod("")
                      clearOfferSelection()
                    }}
                  >
                    <span className="c2c-checkbox-box" aria-hidden="true">
                      {selectedMethods.length === 0 ? <Check size={11} /> : null}
                    </span>
                    <span>{t("全部方式")}</span>
                  </button>
                  {availableMethods.map((m) => {
                    const checked = selectedMethods.includes(m.code)
                    return (
                      <button
                        type="button"
                        role="option"
                        key={m.code}
                        aria-selected={checked}
                        className={`c2c-method-option ${checked ? "checked" : ""}`}
                        onClick={() => {
                          const next = checked
                            ? selectedMethods.filter((c) => c !== m.code)
                            : [...selectedMethods, m.code]
                          setSelectedMethods(next)
                          setMethod(next.length === 1 ? (next[0] ?? "") : "")
                          clearOfferSelection()
                        }}
                      >
                        <span className="c2c-checkbox-box" aria-hidden="true">
                          {checked ? <Check size={11} /> : null}
                        </span>
                        <span>{t(m.label)}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <div className="c2c-select-field c2c-trust-field">
            <span>{t("商家保障")}</span>
            <fieldset className="c2c-trust-toggles" aria-label={t("商户认证筛选")}>
              <button
                type="button"
                className={`c2c-trust-toggle premium ${onlyPremium ? "active" : ""}`}
                aria-pressed={onlyPremium}
                onClick={() => {
                  setOnlyPremium((v) => !v)
                  clearOfferSelection()
                }}
              >
                <Award size={14} aria-hidden="true" />
                <span>{t("优质商户")}</span>
              </button>
              <button
                type="button"
                className={`c2c-trust-toggle freeze ${onlyFreezeGuarantee ? "active" : ""}`}
                aria-pressed={onlyFreezeGuarantee}
                onClick={() => {
                  setOnlyFreezeGuarantee((v) => !v)
                  clearOfferSelection()
                }}
              >
                <ShieldCheck size={14} aria-hidden="true" />
                <span>{t("冻结必赔")}</span>
              </button>
            </fieldset>
          </div>
        </div>
      </div>
      <div className="c2c-table-wrap">
        <table className="data-table c2c-offers-table">
          <thead>
            <tr>
              <th>{t("商家")}</th>
              <th>{t("单价")}</th>
              <th>{t("可交易数量 / 限额")}</th>
              <th>{t("支付方式")}</th>
              <th className="c2c-col-action">{t("操作")}</th>
            </tr>
          </thead>
          <tbody>
            {adsLoading && ads.length === 0 ? (
              <tr>
                <td colSpan={5} className="table-empty-cell">
                  <span className="c2c-muted">{t("加载中…")}</span>
                </td>
              </tr>
            ) : adsError ? (
              <tr>
                <td colSpan={5} className="table-empty-cell">
                  <div className="c2c-offers-empty" role="alert">
                    <p>{adsError}</p>
                    <button type="button" onClick={refresh}>
                      {t("重新查询广告")}
                    </button>
                  </div>
                </td>
              </tr>
            ) : visibleAds.length === 0 ? (
              <tr>
                <td colSpan={5} className="table-empty-cell">
                  <div className="c2c-offers-empty" role="status" aria-label={t("自选交易")}>
                    <EmptyStateGlyph />
                  </div>
                </td>
              </tr>
            ) : (
              visibleAds.map((ad) => (
                <tr key={ad.adId}>
                  <td>
                    <div className="c2c-offer-merchant-head">
                      <strong>
                        {ad.merchant?.nickname || tf("商家 {p0}", { p0: ad.makerUserId })}
                      </strong>
                      {(ad.merchant?.premiumVerified || ad.merchant?.freezeCompensation) && (
                        <div className="c2c-merchant-badges">
                          {ad.merchant?.premiumVerified && (
                            <span className="c2c-badge c2c-badge-premium">{t("优质商户")}</span>
                          )}
                          {ad.merchant?.freezeCompensation && (
                            <span className="c2c-badge c2c-badge-freeze">{t("冻结必赔")}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="mono">
                    <strong className="c2c-offer-price">
                      {c2cDecimal(ad.price)} {ad.market.fiat}
                    </strong>
                  </td>
                  <td className="mono">
                    <div>
                      {ad.availableQuantity} {ad.market.asset}
                    </div>
                    <small className="c2c-muted">
                      {c2cDecimal(ad.minFiat)} – {c2cDecimal(ad.maxFiat)} {ad.market.fiat}
                    </small>
                  </td>
                  <td>
                    <div className="c2c-method-tags">
                      {ad.methodCodes.map((code) => (
                        <span key={code} className="c2c-method-tag">
                          {t(catalog?.paymentMethods.find((m) => m.code === code)?.label || code)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="c2c-col-action">
                    <button
                      type="button"
                      className="c2c-primary"
                      disabled={
                        busy ||
                        blacklisted ||
                        ad.makerUserId === owner ||
                        !!pending ||
                        !!pendingError ||
                        adsLoading ||
                        !available
                      }
                      onClick={() => void act(() => choose(ad), t("请确认数量和收款方式"))}
                    >
                      {ad.makerUserId === owner
                        ? t("本人广告")
                        : ad.side === "SELL"
                          ? t("购买")
                          : t("出售")}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {(adMore || adOffset > 0) && (
        <nav className="c2c-action-row" aria-label={t("广告分页")}>
          <button
            type="button"
            disabled={adsLoading || adOffset === 0}
            onClick={() => {
              setSelected(null)
              setQuote(null)
              setAdOffset((value) => Math.max(0, value - 20))
            }}
          >
            {t("上一页")}
          </button>
          <span>
            {t("第 ")}
            {adOffset / 20 + 1} {t(" 页")}
          </span>
          <button
            type="button"
            disabled={adsLoading || !adMore}
            onClick={() => {
              setSelected(null)
              setQuote(null)
              setAdOffset((value) => value + 20)
            }}
          >
            {t("下一页")}
          </button>
        </nav>
      )}
      {selected && (
        <section
          className="c2c-panel c2c-trade-confirmation"
          aria-label={t("确认交易")}
          ref={confirmationPanel}
          tabIndex={-1}
        >
          <h2>
            {t("确认")}
            {selected.side === "SELL" ? t("购买") : t("出售")} {selected.market.asset}
          </h2>
          <p>
            {t("商家：")}
            {selected.merchant?.nickname || selected.makerUserId} {t(" · 广告")}{" "}
            <code>{selected.adId}</code>
          </p>
          <button
            type="button"
            onClick={() => {
              setSelected(null)
              setQuote(null)
              setVerification({ emailCode: "", totpCode: "" })
            }}
          >
            {t("取消本次选择")}
          </button>
          {field(
            t("交易数量"),
            quantity,
            (value) => {
              setQuantity(value)
              setQuote(null)
            },
            { inputMode: "decimal", maxLength: 80 },
          )}
          <div className="c2c-select-field">
            <span>{t("收款方式")}</span>
            <DropdownSelect
              aria-label={t("收款方式")}
              value={payment}
              onChange={(event) => {
                setPayment(event.target.value)
                setQuote(null)
              }}
            >
              <option value="">{t("请选择")}</option>
              {selected.side === "SELL"
                ? selected.paymentOptions?.map((a) => {
                    const label = t(
                      catalog?.paymentMethods.find((m) => m.code === a.methodCode)?.label ||
                        a.methodCode,
                    )
                    return (
                      <option key={a.accountId} value={a.accountId}>
                        {`${label} ${a.maskedLabel}`}
                      </option>
                    )
                  })
                : accounts
                    .filter(
                      (a) =>
                        a.status === "APPROVED" &&
                        a.fiat === selected.market.fiat &&
                        selected.methodCodes.includes(a.methodCode),
                    )
                    .map((a) => {
                      const label = t(
                        catalog?.paymentMethods.find((m) => m.code === a.methodCode)?.label ||
                          a.methodCode,
                      )
                      return (
                        <option key={a.accountId} value={a.accountId}>
                          {`${label} ${a.maskedLabel}`}
                        </option>
                      )
                    })}
            </DropdownSelect>
            {selected.side === "BUY" &&
              accounts.filter(
                (a) =>
                  a.status === "APPROVED" &&
                  a.fiat === selected.market.fiat &&
                  selected.methodCodes.includes(a.methodCode),
              ).length === 0 && (
                <div className="c2c-reject-banner" role="alert">
                  <span>{t("您尚未设置并审核通过支持该交易方式的收款账户，请先设置。")}</span>
                  {onGoAccounts && (
                    <button type="button" className="c2c-deposit-btn" onClick={onGoAccounts}>
                      {t("去设置收款方式")}
                    </button>
                  )}
                </div>
              )}
          </div>
          <button
            type="button"
            disabled={
              busy ||
              !quantity ||
              !payment ||
              !!pending ||
              !!pendingError ||
              !available ||
              (selected.side === "BUY" && !readReady["accounts"])
            }
            onClick={() =>
              void act(async () => {
                if (!/^\d+(\.\d+)?$/.test(quantity) || !/[1-9]/.test(quantity))
                  throw Error(t("请输入大于零的交易数量"))
                const started = performance.now()
                const value = await request("/api/v1/c2c/quotes", quoteSchema, {
                  method: "POST",
                  expectedUserId: owner,
                  body: {
                    adId: selected.adId,
                    amountType: "CRYPTO",
                    amount: quantity,
                    paymentAccountId: payment,
                  },
                })
                if (
                  value.ownerUserId !== owner ||
                  value.adId !== selected.adId ||
                  value.paymentAccountId !== payment ||
                  value.market.marketId !== selected.market.marketId
                )
                  throw Error(t("报价与当前广告或收款方式不匹配"))
                if (live.current) {
                  setQuote(value)
                  setQuoteDeadline(responseDeadline(value.expiresAt, value.serverTime, started))
                }
              }, t("报价已生成，请核对费用和实收数量"))
            }
          >
            {t("获取报价")}
          </button>
          {quote && (
            <>
              <p>
                {selected.side === "SELL" ? t("应付") : t("应收")} {c2cDecimal(quote.fiatAmount)}{" "}
                {quote.market.fiat} {t(" · 数量 ")}
                {quote.quantity} {quote.market.asset}
              </p>
              <p>
                {t("手续费 ")}
                {unitsToDecimal(quote.buyerFeeUnits, quote.market.assetScale)} {t(" · 买方实收")}{" "}
                {unitsToDecimal(quote.buyerReceivesUnits, quote.market.assetScale)}{" "}
                {quote.market.asset}
              </p>
              <p>
                {t("报价有效至 ")}
                {new Date(quote.expiresAt).toLocaleTimeString()}
              </p>
              {quoteExpired && (
                <p role="status" className="c2c-warning">
                  {t("报价已到期，请重新获取报价后确认。")}
                </p>
              )}
              {selected.side === "BUY" && verify}
              <button
                type="button"
                className="c2c-primary"
                disabled={
                  busy || !quote.valid || quoteExpired || !!pending || !!pendingError || !available
                }
                onClick={() => {
                  if (operation.current) return
                  const chosenOption =
                    selected.side === "SELL"
                      ? selected.paymentOptions?.find((a) => a.accountId === payment)
                      : accounts.find((a) => a.accountId === payment)
                  const methodLabel = chosenOption
                    ? `${c2cPaymentMethodLabel(chosenOption.methodCode)} ${chosenOption.maskedLabel}`
                    : payment
                  const badges = [
                    selected.merchant?.premiumVerified ? t("优质商户") : "",
                    selected.merchant?.freezeCompensation ? t("冻结必赔") : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")
                  const windowMins = Math.max(
                    1,
                    Math.round(selected.market.paymentWindowSeconds / 60),
                  )
                  void confirm({
                    title: t("确认下单并遵守交易规则"),
                    description: tf(
                      "商户：{p0}{p1}\n收付款方式：{p2}\n金额：{p3} {p4}（数量：{p5} {p6}）\n付款有效期：{p7} 分钟\n\n重要提醒：请在有效期内完成付款并点击确认；未及时付款或未点击确认导致超时，将冻结相关币种；若累计超过一次超时违约，将被系统拉黑（禁止 C2C 下单，仅可查看）。",
                      {
                        p0: selected.merchant?.nickname || selected.makerUserId,
                        p1: badges ? `（${badges}）` : "",
                        p2: methodLabel,
                        p3: quote.fiatAmount,
                        p4: quote.market.fiat,
                        p5: quote.quantity,
                        p6: quote.market.asset,
                        p7: String(windowMins),
                      },
                    ),
                    confirmLabel: t("我已知晓，确认下单"),
                  }).then((ok) => {
                    if (ok) void act(() => submit("ORDER_CREATE", { quoteId: quote.quoteId }))
                  })
                }}
              >
                {t("确认下单")}
              </button>
            </>
          )}
        </section>
      )}
      {dialog}
    </>
  )
}
