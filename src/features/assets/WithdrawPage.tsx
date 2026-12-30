import { ArrowUpRight, CheckCircle2, CircleAlert, Copy, RefreshCw, ShieldCheck } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ApiError } from "../../api/client"
import {
  createWithdrawal,
  issueSecurityChallenge,
  loadAssetScales,
  loadBalances,
  loadMfaStatus,
  loadRuntimeProducts,
  loadWithdrawalSubmission,
  quoteWithdrawal,
} from "../../api/endpoints"
import { type FundingAsset, loadFundingAssets } from "../../api/funding"
import type { ApiWithdrawalSubmission, AuthSession } from "../../api/types"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { Button, Field, Panel, StateView } from "../../components/ui/Primitives"
import { StandardDialog } from "../../components/ui/StandardDialog"
import { t, useLocale } from "../../i18n"
import { decimalToUnits, signedUnitsToDecimal } from "../../lib/units"
import { isParentOperatingAccount, loadSession, useSession } from "../../state/session"
import { KycExpiredBlocker, useKycExpirationStatus } from "../compliance/KycExpirationGuard"
import { FundingAssetSelect } from "./FundingAssetSelect"
import { WithdrawalHistory } from "./WithdrawalHistory"
import { withdrawalAmount } from "./withdrawalAmount"
import {
  clearWithdrawalIntent,
  confirmedWithdrawalIntent,
  readWithdrawalIntent,
  saveWithdrawalIntent,
  type WithdrawalIntent,
  withdrawalIntentChanged,
  withdrawalIntentKey,
  withdrawalRecorded,
  withWithdrawalLock,
} from "./withdrawalIntent"
import "./WithdrawPage.css"

type Row = Readonly<Record<string, unknown>>
type Read<T> = { key: string; value?: T; error?: string }
type Recovery = { intent: WithdrawalIntent | null; error: string }
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : t("Funding service unavailable. Please retry later.")

export function WithdrawPage() {
  const session = useSession()
  return session ? (
    <WithdrawalForm key={String(session.user.userId)} session={session} />
  ) : (
    <div className="container section withdraw-page">
      <Panel>
        <h1>{t("Withdraw Crypto")}</h1>
        <p>{t("Sign in to access custody and account funding services.")}</p>
        <a className="button button-primary" href="/auth/login">
          {t("Go to login")}
        </a>
      </Panel>
    </div>
  )
}

function pickDefaultWithdrawNetwork(networks: readonly FundingAsset["networks"][number][]): string {
  if (!networks.length) return ""
  const preferred = networks.find((row) => row.isDefault && !row.maintenanceMode)
  if (preferred) return preferred.networkCode
  if (networks.length === 1) return networks[0]?.networkCode ?? ""
  return networks.find((row) => !row.maintenanceMode)?.networkCode ?? networks[0]?.networkCode ?? ""
}

function comparePositiveDecimals(left: string, right: string): number {
  const split = (value: string) => {
    const [whole = "0", frac = ""] = value.trim().split(".")
    return [whole.replace(/^0+/, "") || "0", frac.replace(/0+$/, "")] as const
  }
  const [lw, lf] = split(left)
  const [rw, rf] = split(right)
  if (lw.length !== rw.length) return lw.length > rw.length ? 1 : -1
  if (lw !== rw) return lw > rw ? 1 : -1
  const maxLen = Math.max(lf.length, rf.length)
  const lp = lf.padEnd(maxLen, "0")
  const rp = rf.padEnd(maxLen, "0")
  if (lp === rp) return 0
  return lp > rp ? 1 : -1
}

const MEMO_NETWORKS = new Set(["XRP", "XLM", "TON", "EOS", "ATOM", "HBAR", "STX", "ALGO", "CRO"])
const MEMO_ASSETS = new Set(["XRP", "XLM", "TON", "EOS", "ATOM", "HBAR", "STX", "CRO"])

function WithdrawalForm({ session }: { readonly session: AuthSession }) {
  const locale = useLocale()
  const isZh = locale.startsWith("zh")
  const kycState = useKycExpirationStatus(session)
  const userId = String(session.user.userId)
  const [requestedAsset] = useState(
    () => new URLSearchParams(window.location.search).get("asset")?.toUpperCase() ?? "",
  )
  const [selection, setSelection] = useState({ asset: requestedAsset, network: "" })
  const [address, setAddress] = useState("")
  const [memo, setMemo] = useState("")
  const [amount, setAmount] = useState("")
  const [emailCode, setEmailCode] = useState("")
  const [totpCode, setTotpCode] = useState("")
  const [catalog, setCatalog] = useState<Read<readonly FundingAsset[]> | null>(null)
  const [cash, setCash] = useState<Read<{
    rows: readonly Row[]
    scales: Readonly<Record<string, string>>
  }> | null>(null)
  const [revision, setRevision] = useState(0)
  const [recovery, setRecovery] = useState<Recovery>(() => readRecovery(userId))
  const pending = recovery.intent
  const recorded = pending ? withdrawalRecorded(pending) : false
  const rejected =
    pending?.rejected || ["REJECTED", "REFUNDED"].includes(pending?.receipt?.status ?? "")
  const [review, setReview] = useState<WithdrawalIntent | null>(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const receiptHeading = useRef<HTMLHeadingElement | null>(null)
  const alive = useRef(true)
  const quoteController = useRef<AbortController | null>(null)
  const reviewOpener = useRef<HTMLElement | null>(null)
  const outcomeController = useRef<AbortController | null>(null)
  const [message, setMessage] = useState("")
  const [challengeBusy, setChallengeBusy] = useState(false)
  const challengeFlight = useRef(false)
  const [challengeStatus, setChallengeStatus] = useState<{
    ok: boolean
    text: string
  } | null>(null)
  const token = session.sessionKey
  const readScope = `${token}:${revision}`
  const assets = catalog?.key === readScope ? (catalog.value ?? []) : []
  const asset = pending?.asset ?? selection.asset
  const selectedAsset = assets.find((row) => row.asset === asset)
  const network = selectedAsset?.networks.find((row) => row.networkCode === selection.network)
  const balances = cash?.key === readScope ? cash.value : undefined
  const scale = balances?.scales[asset]
  const balance = balances?.rows.find((row) => row["asset"] === asset)
  const rawAvailable = balance?.["availableUnits"]
  let availableUnits: string | null = null
  try {
    if (balances && scale)
      availableUnits =
        typeof rawAvailable === "string" || typeof rawAvailable === "number"
          ? String(rawAvailable)
          : balance
            ? /^0*(?:\.0*)?$/.test(String(balance["free"]))
              ? "0"
              : decimalToUnits(String(balance["free"]), scale)
            : "0"
  } catch {
    /* Missing or malformed cash must not become a zero balance. */
  }
  const available =
    availableUnits !== null && scale ? signedUnitsToDecimal(availableUnits, scale) : "—"
  const catalogError = catalog?.key === readScope ? catalog.error : ""
  const cashError = cash?.key === readScope ? cash.error : ""

  useEffect(() => {
    alive.current = true
    const sync = () => setRecovery(readRecovery(userId))
    const storage = (event: StorageEvent) => {
      if (event.key === withdrawalIntentKey(userId) || event.key === null) sync()
    }
    window.addEventListener("storage", storage)
    window.addEventListener(withdrawalIntentChanged, sync)
    return () => {
      alive.current = false
      quoteController.current?.abort()
      outcomeController.current?.abort()
      window.removeEventListener("storage", storage)
      window.removeEventListener(withdrawalIntentChanged, sync)
    }
  }, [userId])

  useEffect(() => {
    const controller = new AbortController()
    setCatalog({ key: readScope })
    void loadFundingAssets("withdraw", controller.signal).then(
      (rows) => {
        if (controller.signal.aborted) return
        setCatalog({ key: readScope, value: rows })
        setSelection((current) => {
          const row = current.asset ? rows.find((row) => row.asset === current.asset) : rows[0]
          const currentNetwork = row?.networks.find(
            (network) => network.networkCode === current.network,
          )
          return {
            asset: row?.asset ?? current.asset,
            network:
              currentNetwork?.networkCode ??
              (!current.network && row ? pickDefaultWithdrawNetwork(row.networks) : ""),
          }
        })
      },
      (error) => {
        if (!controller.signal.aborted) setCatalog({ key: readScope, error: errorText(error) })
      },
    )
    return () => controller.abort()
  }, [readScope])

  useEffect(() => {
    const controller = new AbortController()
    setCash({ key: readScope })
    void loadRuntimeProducts(controller.signal)
      .then(async (products) => {
        if (controller.signal.aborted) return
        if (!products.includes("SPOT")) {
          setCash({
            key: readScope,
            error: t("The SPOT funding account is not enabled for withdrawals."),
          })
          return
        }
        const [rows, scales] = await Promise.all([
          loadBalances("SPOT", "FUNDING", controller.signal),
          loadAssetScales(controller.signal),
        ])
        if (!controller.signal.aborted) setCash({ key: readScope, value: { rows, scales } })
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          const fallback =
            error instanceof ApiError && error.status === 404
              ? t("The SPOT funding account is not enabled for withdrawals.")
              : errorText(error)
          setCash({ key: readScope, error: fallback })
        }
      })
    return () => controller.abort()
  }, [readScope])

  useEffect(() => {
    if (recovery.error || (pending && review && pending.reference !== review.reference))
      setReview(null)
  }, [pending, review, recovery.error])
  useEffect(() => {
    if (pending && !busy && !review) {
      receiptHeading.current?.focus({ preventScroll: true })
      receiptHeading.current?.scrollIntoView({ block: "start" })
    }
  }, [pending, busy, review])
  async function copyReference(reference: string) {
    try {
      await navigator.clipboard.writeText(reference)
      setMessage(t("Copied"))
    } catch {
      setMessage(t("Copy failed. Copy the reference manually."))
    }
  }

  async function openReview() {
    reviewOpener.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setMessage("")
    const controller = new AbortController()
    quoteController.current = controller
    try {
      if (
        !selectedAsset ||
        !network ||
        !scale ||
        availableUnits === null ||
        catalogError ||
        cashError ||
        recovery.error
      )
        throw new Error(t("Wait for the asset, network and available balance to load."))
      if (network.maintenanceMode) {
        throw new Error(
          isZh
            ? "当前所选网络正在节点维护中，暂不支持提现，请切换其他可用网络。"
            : "Selected network is currently under maintenance. Please switch to another network.",
        )
      }
      const normalizedAddress = address.trim()
      const normalizedMemo = memo.trim()
      if (!normalizedAddress || normalizedAddress.length > 160)
        throw new Error(t("Enter a recipient address of up to 160 characters."))
      if (network.memoRequired && !normalizedMemo) {
        throw new Error(
          isZh
            ? `该网络 (${network.displayName}) 提现必须填写 Memo / Tag。`
            : `Memo / Tag is required for ${network.displayName} withdrawals.`,
        )
      }
      if (network.addressRegex) {
        try {
          if (!new RegExp(network.addressRegex).test(normalizedAddress)) {
            throw new Error(
              isZh
                ? `提现地址格式与所选 ${network.displayName} (${network.networkCode}) 网络不匹配，请仔细核对。`
                : `Address format does not match ${network.displayName} (${network.networkCode}) network rules.`,
            )
          }
        } catch (err) {
          if (err instanceof Error && !(err instanceof SyntaxError)) throw err
        }
      }
      if (!/^\d{6}$/.test(emailCode.trim()) || !/^\d{6}$/.test(totpCode.trim()))
        throw new Error(t("Enter the six-digit email and authenticator codes."))
      const normalizedAmount = withdrawalAmount(
        amount,
        scale,
        network.minWithdrawal,
        availableUnits,
      )
      if (
        network.maxWithdrawal &&
        comparePositiveDecimals(normalizedAmount, network.maxWithdrawal) > 0
      ) {
        throw new Error(
          isZh
            ? `超过当前网络单笔最大提现限额 (${network.maxWithdrawal} ${asset})。`
            : `Amount exceeds maximum single withdrawal limit (${network.maxWithdrawal} ${asset}).`,
        )
      }
      const quote = await quoteWithdrawal(
        network.networkCode,
        asset,
        normalizedAmount,
        controller.signal,
      )
      if (controller.signal.aborted || !alive.current) return
      const gross = BigInt(decimalToUnits(quote.amount, scale))
      const received = BigInt(decimalToUnits(quote.receivedAmount, scale))
      const fee = /^0*(?:\.0*)?$/.test(quote.fee) ? 0n : BigInt(decimalToUnits(quote.fee, scale))
      if (
        quote.asset !== asset ||
        quote.chain !== network.networkCode ||
        gross !== BigInt(decimalToUnits(normalizedAmount, scale)) ||
        gross !== fee + received
      )
        throw new Error(t("The withdrawal quote is invalid. Refresh before continuing."))
      setReview({
        userId,
        reference: `withdraw-${crypto.randomUUID()}`,
        asset,
        network: network.networkCode,
        address: normalizedAddress,
        ...(normalizedMemo ? { memo: normalizedMemo } : {}),
        amount: quote.amount,
        fee: quote.fee,
        receivedAmount: quote.receivedAmount,
        networkRevision: quote.networkRevision,
        createdAt: new Date().toISOString(),
      })
    } catch (error) {
      if (alive.current && !controller.signal.aborted) setMessage(errorText(error))
    } finally {
      if (quoteController.current === controller) quoteController.current = null
      inFlight.current = false
      if (alive.current) setBusy(false)
    }
  }

  async function refreshOutcome() {
    setRevision((value) => value + 1)
    if (!pending || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      const controller = new AbortController()
      outcomeController.current = controller
      const response = await loadWithdrawalSubmission(pending.reference, controller.signal)
      if (
        !alive.current ||
        controller.signal.aborted ||
        String(loadSession()?.user.userId) !== userId
      )
        return
      await withWithdrawalLock(userId, async () => {
        if (readWithdrawalIntent(userId)?.reference !== pending.reference) return
        saveWithdrawalIntent(confirmedWithdrawalIntent(pending, response))
      })
      if (alive.current) setMessage("")
    } catch (error) {
      if (alive.current) setMessage(errorText(error))
    } finally {
      outcomeController.current = null
      inFlight.current = false
      if (alive.current) {
        setBusy(false)
        setRecovery(readRecovery(userId))
      }
    }
  }

  async function send(intent: WithdrawalIntent, retry: boolean) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setMessage("")
    let firstAttempt = false
    let didSend = false
    try {
      if (!retry && (!/^\d{6}$/.test(emailCode.trim()) || !/^\d{6}$/.test(totpCode.trim())))
        throw new Error(t("Enter the six-digit email and authenticator codes."))
      await withWithdrawalLock(userId, async () => {
        if (String(loadSession()?.user.userId) !== userId)
          throw new Error(t("Your session has expired. Please sign in again."))
        const saved = readWithdrawalIntent(userId)
        if (
          retry
            ? saved?.reference !== intent.reference || (saved && withdrawalRecorded(saved))
            : saved !== null
        )
          throw new Error(t("Another withdrawal is already recorded. Review the original request."))
        if (!retry) {
          saveWithdrawalIntent(intent)
          firstAttempt = true
        }
        let response: ApiWithdrawalSubmission
        try {
          didSend = true
          response = await createWithdrawal(
            intent.network,
            intent.asset,
            intent.address,
            intent.amount,
            intent.reference,
            emailCode.trim(),
            totpCode.trim(),
            intent.networkRevision,
            intent.memo,
          )
        } catch (error) {
          // A first, explicitly rejected HTTP request is different from a failed replay of an unknown result.
          if (
            firstAttempt &&
            error instanceof ApiError &&
            [400, 403, 422, 423, 428].includes(error.status) &&
            error.payload !== null
          )
            saveWithdrawalIntent({ ...intent, rejected: true })
          throw error
        }
        saveWithdrawalIntent(confirmedWithdrawalIntent(intent, response))
        if (alive.current) {
          setEmailCode("")
          setTotpCode("")
          setRevision((value) => value + 1)
        }
      })
    } catch (error) {
      if (alive.current) setMessage(errorText(error))
    } finally {
      inFlight.current = false
      if (alive.current) {
        if (didSend) {
          setEmailCode("")
          setTotpCode("")
        }
        setReview(null)
        setBusy(false)
        setRecovery(readRecovery(userId))
      }
    }
  }

  async function startNew() {
    if (!pending || inFlight.current) return
    setBusy(true)
    inFlight.current = true
    try {
      await withWithdrawalLock(userId, async () => clearWithdrawalIntent(pending))
      setAddress("")
      setAmount("")
      setEmailCode("")
      setTotpCode("")
      setMessage("")
    } catch (error) {
      setMessage(errorText(error))
    } finally {
      inFlight.current = false
      setBusy(false)
      setRecovery(readRecovery(userId))
    }
  }

  async function sendCode() {
    if (challengeFlight.current) return
    challengeFlight.current = true
    setChallengeBusy(true)
    setChallengeStatus(null)
    try {
      await issueSecurityChallenge("WITHDRAWAL")
      if (alive.current)
        setChallengeStatus({
          ok: true,
          text: t("Verification code sent. Complete verification before it expires."),
        })
    } catch (error) {
      if (alive.current) {
        const friendly =
          error instanceof ApiError && [400, 429].includes(error.status)
            ? error.message
            : t("Failed to send verification code. Please try again later.")
        setChallengeStatus({ ok: false, text: friendly })
      }
    } finally {
      challengeFlight.current = false
      if (alive.current) setChallengeBusy(false)
    }
  }

  const security = (
    <Panel className="withdraw-security">
      <div className="withdraw-panel-title">
        <span className="withdraw-step">3</span>
        <h2>{t("Security verification")}</h2>
      </div>
      <div className="grid-2">
        <Field label={t("Email code")}>
          <div className="funding-code-inline">
            <input
              aria-label={t("Email code")}
              value={emailCode}
              onChange={(event) => setEmailCode(event.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
            />
            <Button
              tone="outline"
              className="funding-code-send-btn"
              loading={challengeBusy}
              onClick={() => void sendCode()}
            >
              {t("Send code")}
            </Button>
          </div>
        </Field>
        <Field label={t("Authenticator code")}>
          <input
            aria-label={t("Authenticator code")}
            value={totpCode}
            onChange={(event) => setTotpCode(event.target.value)}
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
          />
        </Field>
      </div>
      {challengeStatus ? (
        <p
          role={challengeStatus.ok ? "status" : "alert"}
          className={`funding-code-feedback ${challengeStatus.ok ? "is-ok" : "is-error"}`}
        >
          {challengeStatus.text}
        </p>
      ) : null}
    </Panel>
  )

  const [withdrawRestrictedUntil, setWithdrawRestrictedUntil] = useState<string | null>(null)
  const [holdNowMs, setHoldNowMs] = useState(() => Date.now())

  useEffect(() => {
    const controller = new AbortController()
    void loadMfaStatus(controller.signal)
      .then((status) => {
        if (!controller.signal.aborted) {
          setWithdrawRestrictedUntil(status.withdrawalsRestrictedUntil ?? null)
        }
      })
      .catch(() => {
        // best-effort check; server still enforces on submit
      })
    return () => controller.abort()
  }, [readScope])

  const holdUntilMs = withdrawRestrictedUntil ? Date.parse(withdrawRestrictedUntil) : Number.NaN
  const holdRemainingMs =
    Number.isFinite(holdUntilMs) && holdUntilMs > holdNowMs ? holdUntilMs - holdNowMs : 0
  const securityHoldActive = holdRemainingMs > 0
  useEffect(() => {
    if (!securityHoldActive) return
    const timer = window.setInterval(() => setHoldNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [securityHoldActive])

  const withdrawCatalogLoading = catalog?.key !== readScope && !catalogError
  const withdrawUnavailable = Boolean(
    catalogError || (!withdrawCatalogLoading && assets.length === 0),
  )

  return (
    <div className="container section withdraw-page">
      {!isParentOperatingAccount(session) ? (
        <Panel>
          <p>
            {t(
              "Switch back to the main account to withdraw on-chain. Sub-accounts cannot withdraw directly.",
            )}
          </p>
        </Panel>
      ) : kycState.expired ? (
        <KycExpiredBlocker action="withdraw" expiresAt={kycState.expiresAt} />
      ) : (
        <>
          {securityHoldActive ? (
            <div className="security-hold-banner" role="alert">
              <CircleAlert size={16} aria-hidden="true" />
              <span>
                {t("Withdrawals are temporarily restricted for 24 hours after a security change.")}{" "}
                <strong className="mono">{formatHoldRemaining(holdRemainingMs)}</strong>
              </span>
            </div>
          ) : null}
          <div className="withdraw-layout">
            <div className="withdraw-main">
              {recovery.error ? (
                <Panel>
                  <StateView
                    kind="error"
                    message={recovery.error}
                    retry={() => setRecovery(readRecovery(userId))}
                  />
                </Panel>
              ) : pending ? (
                <Panel
                  className={`withdraw-receipt ${rejected ? "rejected" : recorded ? "recorded" : "unconfirmed"}`}
                >
                  <div className="withdraw-receipt-title">
                    {recorded && !rejected ? (
                      <CheckCircle2 size={25} aria-hidden="true" />
                    ) : (
                      <CircleAlert size={25} aria-hidden="true" />
                    )}
                    <div>
                      <h2 ref={receiptHeading} tabIndex={-1}>
                        {t(
                          pending.rejected ||
                            pending.receipt?.status === "REJECTED" ||
                            pending.receipt?.status === "REFUNDED"
                            ? "Withdrawal request rejected"
                            : withdrawalRecorded(pending)
                              ? "Withdrawal request recorded"
                              : "Withdrawal result needs confirmation",
                        )}
                      </h2>
                      <p>
                        {t(
                          withdrawalRecorded(pending)
                            ? "A recorded request does not mean the blockchain transfer is complete."
                            : "Keep this reference. Retrying sends the original request, using the same details and reference.",
                        )}
                      </p>
                    </div>
                  </div>
                  <WithdrawalDetails intent={pending} />
                  <div className="withdraw-reference">
                    <span>{t("Request reference")}</span>
                    <code>{pending.reference}</code>
                    <Button
                      tone="ghost"
                      aria-label={t("Copy request reference")}
                      onClick={() => void copyReference(pending.reference)}
                    >
                      <Copy size={16} aria-hidden="true" />
                    </Button>
                  </div>
                  <p role="status" className="withdraw-status">
                    {t("Submission status")}:{" "}
                    <strong>
                      {pending.rejected
                        ? t("Request rejected")
                        : (pending.receipt?.status ?? t("Not confirmed"))}
                    </strong>
                  </p>
                  <div className="withdraw-receipt-actions">
                    <Button tone="outline" onClick={() => void refreshOutcome()} disabled={busy}>
                      <RefreshCw size={16} aria-hidden="true" />
                      {t("Refresh records")}
                    </Button>
                    {withdrawalRecorded(pending) ? (
                      <Button
                        key="start-new-withdrawal"
                        onClick={() => void startNew()}
                        loading={busy}
                      >
                        {t("Start a new withdrawal")}
                      </Button>
                    ) : null}
                  </div>
                </Panel>
              ) : (
                <>
                  <Panel>
                    <div className="withdraw-panel-title">
                      <span className="withdraw-step">1</span>
                      <h2>{t("Recipient and network")}</h2>
                    </div>
                    {withdrawUnavailable ? (
                      <div className="funding-friendly-banner" role="status">
                        <CircleAlert size={16} aria-hidden="true" />
                        <span>
                          {catalogError
                            ? t(
                                "Withdrawal service is temporarily unavailable. Please try again later.",
                              )
                            : t("On-chain withdrawal channels are not enabled yet.")}
                        </span>
                        {catalogError ? (
                          <button
                            type="button"
                            className="funding-banner-retry"
                            onClick={() => setRevision((value) => value + 1)}
                          >
                            <RefreshCw size={13} aria-hidden="true" />
                            {t("Retry")}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    <fieldset
                      disabled={busy || withdrawUnavailable || withdrawCatalogLoading}
                      className="withdraw-fields"
                    >
                      {!selectedAsset && asset && assets.length > 0 ? (
                        <p role="status" className="withdraw-network-note">
                          {t(
                            "This asset is not enabled for withdrawals. Select an available asset.",
                          )}
                        </p>
                      ) : null}
                      <div className="grid-2">
                        <Field label={t("Asset")}>
                          <FundingAssetSelect
                            assets={assets}
                            value={asset}
                            disabled={withdrawUnavailable || withdrawCatalogLoading}
                            onChange={(value) => {
                              const next = assets.find((row) => row.asset === value)
                              setSelection({
                                asset: value,
                                network: next ? pickDefaultWithdrawNetwork(next.networks) : "",
                              })
                              setAmount("")
                              setAddress("")
                              setMessage("")
                            }}
                          />
                        </Field>
                        <Field label={t("Network")}>
                          <DropdownSelect
                            aria-label={t("Network")}
                            value={selection.network}
                            disabled={
                              withdrawUnavailable || withdrawCatalogLoading || !selectedAsset
                            }
                            onChange={(event) => {
                              setSelection((current) => ({
                                ...current,
                                network: event.target.value,
                              }))
                              setMessage("")
                            }}
                          >
                            <option value="">{t("Select network")}</option>
                            {selectedAsset?.networks.map((row) => (
                              <option key={row.networkCode} value={row.networkCode}>
                                {`${row.displayName} (${row.networkCode})${row.tokenStandard && row.tokenStandard !== "NATIVE" ? ` · ${row.tokenStandard}` : ""}${row.isDefault ? (isZh ? " · 推荐" : " · Recommended") : ""}${row.maintenanceMode ? (isZh ? " · 维护中" : " · Maintenance") : ""}`}
                              </option>
                            ))}
                          </DropdownSelect>
                        </Field>
                      </div>
                      <Field label={t("Recipient address")}>
                        <input
                          value={address}
                          onChange={(event) => setAddress(event.target.value)}
                          aria-label={t("Recipient wallet address")}
                          placeholder={t("Enter or paste wallet address")}
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          maxLength={160}
                        />
                      </Field>
                      {network?.memoRequired ||
                      MEMO_NETWORKS.has(network?.networkCode.toUpperCase() ?? "") ||
                      MEMO_ASSETS.has(asset.toUpperCase()) ? (
                        <Field
                          label={
                            asset.toUpperCase() === "XRP"
                              ? `${t("Destination Tag")}${network?.memoRequired ? ` (${t("Required")})` : ` (${t("Optional")})`}`
                              : `${t("Memo / Tag")}${network?.memoRequired ? ` (${t("Required")})` : ` (${t("Optional")})`}`
                          }
                        >
                          <input
                            value={memo}
                            onChange={(event) => setMemo(event.target.value)}
                            aria-label={t("Memo / Tag")}
                            placeholder={
                              asset.toUpperCase() === "XRP"
                                ? t("Enter numeric Destination Tag")
                                : t("Enter Memo / Tag / Comment if required by recipient")
                            }
                            autoComplete="off"
                            spellCheck={false}
                            maxLength={128}
                          />
                        </Field>
                      ) : null}
                      {network?.maintenanceMode ? (
                        <p role="alert" className="funding-callout funding-callout-warn">
                          {isZh
                            ? `${network.displayName} (${network.networkCode}) 当前正处于维护挂起状态，请切换其他可用网络后再试。`
                            : `${network.displayName} (${network.networkCode}) is currently under maintenance.`}
                        </p>
                      ) : null}
                      {network?.specialTips ? (
                        <p role="note" className="funding-callout funding-callout-info">
                          {network.specialTips}
                        </p>
                      ) : null}
                      {network?.memoRequired ? (
                        <p className="withdraw-network-note">
                          <CircleAlert size={16} aria-hidden="true" />
                          {isZh
                            ? "该网络在部分接收方地址可能要求附带 Memo / Tag，请确认目标平台要求。"
                            : "Memo/Tag may be required by receiving venues on this network."}
                        </p>
                      ) : null}
                    </fieldset>
                  </Panel>
                  <Panel>
                    <div className="withdraw-panel-title">
                      <span className="withdraw-step">2</span>
                      <h2>{t("Withdrawal amount")}</h2>
                    </div>
                    <div className="withdraw-available">
                      <span>{t("Available")}</span>
                      <strong className="mono">
                        {available} {asset}
                      </strong>
                      <Button
                        tone="ghost"
                        disabled={busy}
                        aria-label={t("Refresh balance")}
                        onClick={() => setRevision((value) => value + 1)}
                      >
                        <RefreshCw size={16} aria-hidden="true" />
                      </Button>
                    </div>
                    {cashError ? (
                      <div className="funding-friendly-banner" role="status">
                        <CircleAlert size={16} aria-hidden="true" />
                        <span>{cashError}</span>
                      </div>
                    ) : null}
                    <Field label={`${t("Amount")} (${asset || "—"})`}>
                      <div className="number-input">
                        <input
                          value={amount}
                          disabled={busy}
                          onChange={(event) => setAmount(event.target.value)}
                          inputMode="decimal"
                          aria-label={t("Withdrawal amount")}
                          placeholder="0.00"
                        />
                        <span>{asset}</span>
                      </div>
                      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                        {[25, 50, 75, 100].map((pct) => (
                          <Button
                            key={pct}
                            tone="ghost"
                            disabled={
                              busy ||
                              !availableUnits ||
                              !scale ||
                              !/^[1-9][0-9]*$/.test(availableUnits)
                            }
                            onClick={() => {
                              if (!availableUnits || !scale) return
                              const bi = BigInt(availableUnits)
                              const next = pct === 100 ? bi : (bi * BigInt(pct)) / 100n
                              setAmount(signedUnitsToDecimal(next.toString(), scale))
                            }}
                          >
                            {pct === 100 ? "MAX" : `${pct}%`}
                          </Button>
                        ))}
                      </div>
                    </Field>
                    <dl className="withdraw-limits">
                      <div>
                        <dt>{t("Minimum withdrawal")}</dt>
                        <dd className="mono">
                          {network ? `${network.minWithdrawal} ${asset}` : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("Platform withdrawal fee")}</dt>
                        <dd className="mono">
                          {network ? `${network.withdrawalFee} ${asset}` : "—"}
                        </dd>
                      </div>
                      {network?.maxWithdrawal ? (
                        <div>
                          <dt>{isZh ? "单笔提现上限" : "Single limit"}</dt>
                          <dd className="mono">{`${network.maxWithdrawal} ${asset}`}</dd>
                        </div>
                      ) : null}
                      {network?.estimatedArrivalMinutes && network.estimatedArrivalMinutes > 0 ? (
                        <div>
                          <dt>{isZh ? "预计到账耗时" : "Estimated arrival"}</dt>
                          <dd className="mono">
                            {isZh
                              ? `约 ${network.estimatedArrivalMinutes} 分钟`
                              : `~${network.estimatedArrivalMinutes} min`}
                          </dd>
                        </div>
                      ) : null}
                    </dl>
                    <p className="muted">
                      {t(
                        "Final fees, limits and withdrawal eligibility are confirmed by the service.",
                      )}
                    </p>
                  </Panel>
                </>
              )}
              {!recovery.error && (!pending || !withdrawalRecorded(pending)) ? (
                <fieldset className="withdraw-fields" disabled={busy}>
                  {security}
                  <Panel className="withdraw-submit">
                    {message ? (
                      <p role="alert" className="negative">
                        {message}
                      </p>
                    ) : null}
                    <Button
                      key={pending ? "retry-original-withdrawal" : "review-new-withdrawal"}
                      loading={busy}
                      disabled={
                        securityHoldActive ||
                        (!pending &&
                          (!selectedAsset ||
                            !network ||
                            !scale ||
                            availableUnits === null ||
                            !!catalogError ||
                            !!cashError))
                      }
                      onClick={() => (pending ? void send(pending, true) : void openReview())}
                    >
                      {t(pending ? "Retry original withdrawal" : "Review withdrawal")}
                      <ArrowUpRight size={16} aria-hidden="true" />
                    </Button>
                    <p>
                      {t(
                        "Withdrawals use the SPOT funding balance. Product balances must be transferred first.",
                      )}
                    </p>
                  </Panel>
                </fieldset>
              ) : message ? (
                <p className="withdraw-notice" role="status">
                  {message}
                </p>
              ) : null}
              <WithdrawalHistory
                asset={asset}
                refreshVersion={revision}
                onRefresh={() => setRevision((value) => value + 1)}
                busy={busy}
                assets={assets}
              />
            </div>
            <aside className="withdraw-side">
              <Panel>
                <ShieldCheck size={24} aria-hidden="true" />
                <h2>{t("Before you withdraw")}</h2>
                <ol>
                  <li>{t("Check the asset, network and recipient address.")}</li>
                  <li>{t("Review the minimum amount and configured fee.")}</li>
                  <li>{t("Keep the request reference until the result is confirmed.")}</li>
                </ol>
                <a
                  className="route-link"
                  href={`/assets/transfer?asset=${encodeURIComponent(asset)}&from=SPOT`}
                >
                  {t("Transfer funds to the funding account")}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              </Panel>
            </aside>
          </div>
          {review ? (
            <StandardDialog
              returnFocus={reviewOpener.current}
              title={t("Review withdrawal")}
              subtitle={t("Check the complete recipient address and network before confirming.")}
              onClose={() => setReview(null)}
              closeDisabled={busy}
              className="withdraw-review"
            >
              <WithdrawalDetails intent={review} />
              <p className="muted">
                {t(
                  "The platform fee is included in the total debit. Blockchain Gas is accounted separately.",
                )}
              </p>
              <p className="withdraw-network-note">
                {t("The transfer cannot be reversed after it is broadcast.")}
              </p>
              <div className="withdraw-dialog-actions">
                <Button tone="outline" onClick={() => setReview(null)} disabled={busy}>
                  {t("Back")}
                </Button>
                <Button loading={busy} onClick={() => void send(review, false)}>
                  {t("Confirm withdrawal")}
                </Button>
              </div>
            </StandardDialog>
          ) : null}
        </>
      )}
    </div>
  )
}

function WithdrawalDetails({ intent }: { readonly intent: WithdrawalIntent }) {
  return (
    <dl className="withdraw-details">
      <div>
        <dt>{t("Asset")}</dt>
        <dd>{intent.asset}</dd>
      </div>
      <div>
        <dt>{t("Network")}</dt>
        <dd>{intent.network}</dd>
      </div>
      <div>
        <dt>{t("Total debit")}</dt>
        <dd className="mono">
          {intent.amount} {intent.asset}
        </dd>
      </div>
      <div>
        <dt>{t("Platform withdrawal fee")}</dt>
        <dd className="mono">
          {intent.fee} {intent.asset}
        </dd>
      </div>
      <div>
        <dt>{t("Recipient receives")}</dt>
        <dd className="mono">
          {intent.receivedAmount} {intent.asset}
        </dd>
      </div>
      <div className="withdraw-wide">
        <dt>{t("Recipient address")}</dt>
        <dd className="mono">{intent.address}</dd>
      </div>
    </dl>
  )
}
function formatHoldRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`
}
function readRecovery(userId: string): Recovery {
  try {
    return { intent: readWithdrawalIntent(userId), error: "" }
  } catch {
    return {
      intent: null,
      error: t(
        "The saved withdrawal reference cannot be read. Check the original request before submitting again.",
      ),
    }
  }
}
