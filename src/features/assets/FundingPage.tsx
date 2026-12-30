import { AlertCircle, ArrowDownUp, Inbox, RefreshCw } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  createTransfer,
  issueSecurityChallenge,
  loadAssetScales,
  loadBalances,
  loadTransferHistory,
} from "../../api/endpoints"
import { productLineLabels } from "../../components/layout/navigation"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { AssetIcon, Button, Field, Panel, StateView } from "../../components/ui/Primitives"
import { t, tf } from "../../i18n"
import { decimalToUnits, isPositiveDecimal, signedUnitsToDecimal } from "../../lib/units"
import { currentAccountUserId, operatingAccountCapabilities, useSession } from "../../state/session"
import type { ProductLine } from "../../types/domain"
import { PRODUCT_LINES } from "../../types/domain"
import { productAccounts } from "./assetPortfolio"
import { DepositPage } from "./DepositPage"
import { WithdrawPage } from "./WithdrawPage"
import "./WithdrawPage.css"

type RecordRow = Readonly<Record<string, unknown>>
type RequestState = "idle" | "loading" | "success" | "error"

export function FundingPage({ mode }: { readonly mode: "deposit" | "withdraw" | "transfer" }) {
  return mode === "deposit" ? (
    <DepositPage />
  ) : mode === "withdraw" ? (
    <WithdrawPage />
  ) : (
    <FundingForm />
  )
}

function FundingForm() {
  const session = useSession()
  const [requestedAsset] = useState(
    () => new URLSearchParams(window.location.search).get("asset")?.toUpperCase() ?? "",
  )
  const [asset, setAsset] = useState(requestedAsset || "BTC")
  const [amount, setAmount] = useState("")
  const [emailCode, setEmailCode] = useState("")
  const [totpCode, setTotpCode] = useState("")
  const [source, setSource] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    const fromParam = params.get("from")
    const toParam = params.get("to")
    if (fromParam && transferAccounts.includes(fromParam)) return fromParam
    if (toParam && transferAccounts.includes(toParam))
      return toParam === "FUNDING" ? "SPOT" : "FUNDING"
    return "FUNDING"
  })
  const [target, setTarget] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    const toParam = params.get("to")
    if (toParam && transferAccounts.includes(toParam) && toParam !== source) return toParam
    return source === "FUNDING" ? "SPOT" : "FUNDING"
  })
  const [balanceRead, setBalanceRead] = useState<{
    scope: string
    rows: readonly RecordRow[]
    error: string
    loading: boolean
  } | null>(null)
  const activeAccountId = currentAccountUserId(session)
  const balanceScope = `${activeAccountId ?? ""}:${source}`
  const balances = balanceRead?.scope === balanceScope ? balanceRead.rows : []
  const balanceLoading = balanceRead?.scope !== balanceScope || balanceRead.loading
  const balanceError = balanceRead?.scope === balanceScope ? balanceRead.error : ""
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState("")
  const [precisionError, setPrecisionError] = useState("")
  const submitting = useRef(false)
  const submission = useRef<{ signature: string; key: string } | null>(null)
  const [transferRecords, setTransferRecords] = useState<readonly RecordRow[]>([])
  const [assetScales, setAssetScales] = useState<Readonly<Record<string, string>>>({})
  const [state, setState] = useState<RequestState>("idle")
  const [message, setMessage] = useState("")
  const [challengeLoading, setChallengeLoading] = useState(false)
  const [challengeMessage, setChallengeMessage] = useState("")

  useEffect(() => {
    if (!session) return
    const abort = new AbortController()
    const account = source
    const line =
      (Object.keys(productAccounts) as ProductLine[]).find(
        (line) => productAccounts[line] === account,
      ) ?? PRODUCT_LINES.spot
    setBalanceRead({ scope: balanceScope, rows: [], error: "", loading: true })
    void loadBalances(line, account, abort.signal).then(
      (rows) => {
        if (!abort.signal.aborted)
          setBalanceRead({ scope: balanceScope, rows, error: "", loading: false })
      },
      (reason) => {
        if (!abort.signal.aborted)
          setBalanceRead({
            scope: balanceScope,
            rows: [],
            error: readError(reason),
            loading: false,
          })
      },
    )
    return () => abort.abort()
  }, [balanceScope, source, session, refreshVersion])

  useEffect(() => {
    const abort = new AbortController()
    setAssetScales({})
    setPrecisionError("")
    void loadAssetScales(abort.signal).then(
      (rows) => {
        if (!abort.signal.aborted) setAssetScales(rows)
      },
      (reason) => {
        if (!abort.signal.aborted) setPrecisionError(readError(reason))
      },
    )
    return () => abort.abort()
  }, [refreshVersion])

  useEffect(() => {
    if (!session) return
    const abort = new AbortController()
    setTransferRecords([])
    setHistoryLoading(true)
    setHistoryError("")
    const read = loadAllTransferHistory(asset, abort.signal)
    void read.then(
      (rows) => {
        if (abort.signal.aborted) return
        setTransferRecords(rows)
        setHistoryLoading(false)
      },
      (reason) => {
        if (!abort.signal.aborted) {
          setHistoryError(readError(reason))
          setHistoryLoading(false)
        }
      },
    )
    return () => abort.abort()
  }, [asset, session, refreshVersion])

  const available = useMemo(() => {
    if (balanceLoading || balanceError) return "—"
    const balance = balances.find((row) => text(row, "asset").toUpperCase() === asset)
    const units = valueAt(balance, "availableUnits")
    const scale = assetScales[asset]
    if (!scale) return "—"
    if (!balance) return "0"
    if (typeof units === "string" || typeof units === "number")
      return signedUnitsToDecimal(units, scale)
    return text(balance, "free") || "—"
  }, [asset, assetScales, balances, balanceLoading, balanceError])

  const availableUnits = useMemo(() => {
    if (balanceLoading || balanceError) return null
    const balance = balances.find((row) => text(row, "asset").toUpperCase() === asset)
    const scale = assetScales[asset]
    if (!scale || !balance) return null
    const raw = valueAt(balance, "availableUnits")
    if (typeof raw === "string" || typeof raw === "number") {
      try {
        const bi = BigInt(String(raw))
        return bi > 0n ? { units: bi, scale } : null
      } catch {
        return null
      }
    }
    return null
  }, [asset, assetScales, balances, balanceLoading, balanceError])

  function fillPercent(pct: number) {
    if (!availableUnits) return
    const nextUnits =
      pct === 100 ? availableUnits.units : (availableUnits.units * BigInt(pct)) / 100n
    setAmount(signedUnitsToDecimal(nextUnits.toString(), availableUnits.scale))
    setMessage("")
  }
  function requestKey() {
    const signature = JSON.stringify([session?.user.userId, source, target, asset, amount])
    if (submission.current?.signature !== signature)
      submission.current = { signature, key: `transfer-${crypto.randomUUID()}` }
    return submission.current.key
  }

  const submit = async () => {
    if (submitting.current) return
    if (!session) {
      setState("error")
      setMessage(t("Please sign in before funding operations."))
      return
    }
    const capabilities = operatingAccountCapabilities(session)
    if (!capabilities.canTransfer) {
      setState("error")
      setMessage(
        capabilities.isFrozen
          ? t("This sub-account is frozen. Fund operations are disabled.")
          : t("This sub-account is read-only. Fund operations are disabled."),
      )
      return
    }
    if (!assetScales[asset] || balanceLoading || balanceError || precisionError) return
    if (!isPositiveDecimal(amount) || source === target) {
      setState("error")
      setMessage(
        source === target
          ? t("Source and destination accounts must differ.")
          : t("Enter a valid transfer amount."),
      )
      return
    }
    submitting.current = true
    setState("loading")
    try {
      const key = requestKey()
      const scale = assetScales[asset]
      if (!scale) throw new Error(t("Asset precision is unavailable. Transfer not submitted."))
      const response = await createTransfer(
        source,
        target,
        asset,
        decimalToUnits(amount, scale),
        key,
        emailCode.trim(),
        totpCode.trim(),
      )
      const accepted = requestStatusAccepted(response.status)
      setState(accepted ? "success" : "error")
      setMessage(
        accepted
          ? `${t("Transfer request accepted")}: ${response.status}`
          : `${t("Transfer not confirmed")}: ${response.status}`,
      )
      if (accepted && !response.status.includes("UNKNOWN")) {
        submission.current = null
        setAmount("")
        setEmailCode("")
        setTotpCode("")
      }
      setRefreshVersion((value) => value + 1)
    } catch (reason: unknown) {
      setState("error")
      setMessage(readError(reason))
    } finally {
      submitting.current = false
    }
  }

  if (!session)
    return (
      <div className="container section funding-page">
        <Panel>
          <StateView
            kind="error"
            message="Sign in to continue. Funding operations never use demo success states."
          />
          <a className="route-link" href="/auth/login">
            {t("Go to login")}
          </a>
        </Panel>
      </div>
    )

  const submitDisabled =
    balanceLoading || Boolean(balanceError) || !assetScales[asset] || Boolean(precisionError)

  return (
    <div className="container section funding-page transfer-page">
      <div className="funding-two-col">
        <fieldset
          className="stack funding-form-fields"
          disabled={state === "loading"}
          aria-busy={state === "loading"}
        >
          <Panel>
            <div className="deposit-panel-title">
              <span className="deposit-step">1</span>
              <h2>{t("Transfer accounts")}</h2>
            </div>
            <div className="transfer-route-grid">
              <Field label={t("From")}>
                <DropdownSelect
                  aria-label={t("Source account")}
                  value={source}
                  onChange={(event) => {
                    const next = event.target.value
                    if (next === target) setTarget(source)
                    setSource(next)
                    setAmount("")
                    setMessage("")
                  }}
                >
                  {transferAccounts.map((account) => (
                    <option key={account} value={account}>
                      {accountLabel(account)}
                    </option>
                  ))}
                </DropdownSelect>
              </Field>
              <button
                type="button"
                className="transfer-swap-btn"
                aria-label={t("Swap accounts")}
                title={t("Swap accounts")}
                onClick={() => {
                  const current = source
                  setSource(target)
                  setTarget(current)
                  setAmount("")
                  setMessage("")
                }}
              >
                <ArrowDownUp size={16} />
              </button>
              <Field label={t("To")}>
                <DropdownSelect
                  aria-label={t("Destination account")}
                  value={target}
                  onChange={(event) => {
                    const next = event.target.value
                    if (next === source) setSource(target)
                    setTarget(next)
                    setMessage("")
                  }}
                >
                  {transferAccounts.map((account) => (
                    <option key={account} value={account}>
                      {accountLabel(account)}
                    </option>
                  ))}
                </DropdownSelect>
              </Field>
            </div>
            <Field label={t("Asset")}>
              <DropdownSelect
                aria-label={t("Asset")}
                value={asset}
                onChange={(event) => setAsset(event.target.value)}
                renderOption={(option) => (
                  <span className="ledger-asset-option">
                    <AssetIcon asset={option.value} />
                    {option.label}
                  </span>
                )}
              >
                {[
                  ...new Set(
                    [
                      asset,
                      ...Object.keys(assetScales),
                      ...balances.map((row) => text(row, "asset").toUpperCase()),
                    ].filter(Boolean),
                  ),
                ]
                  .sort()
                  .map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
              </DropdownSelect>
            </Field>
            <div className="transfer-available-row" role="status">
              <span>
                {t("Available:")} <strong className="mono">{available}</strong> {asset}
              </span>
              <button
                type="button"
                className="funding-banner-retry"
                disabled={balanceLoading}
                onClick={() => setRefreshVersion((value) => value + 1)}
              >
                <RefreshCw size={12} aria-hidden="true" />
                {t("Refresh")}
              </button>
            </div>
            {balanceError || precisionError ? (
              <div className="funding-friendly-banner" role="status">
                <AlertCircle size={15} aria-hidden="true" />
                <span>{balanceError || precisionError}</span>
              </div>
            ) : null}
            <Field label={`${t("Amount")} (${asset})`}>
              <div className="number-input">
                <input
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  inputMode="decimal"
                  placeholder="0.00"
                  aria-label={tf("Transfer amount in {p0}", { p0: asset })}
                />
                <span>{asset}</span>
              </div>
              <div className="transfer-pct-row">
                {[25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className="transfer-pct-chip"
                    disabled={!availableUnits}
                    onClick={() => fillPercent(pct)}
                  >
                    {pct === 100 ? "MAX" : `${pct}%`}
                  </button>
                ))}
              </div>
            </Field>
          </Panel>
          <Panel>
            <div className="deposit-panel-title">
              <span className="deposit-step">2</span>
              <h2>{t("Security verification")}</h2>
            </div>
            <div className="grid-2">
              <Field label={t("Email code")}>
                <div className="funding-code-inline">
                  <input
                    value={emailCode}
                    onChange={(event) => setEmailCode(event.target.value)}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                  />
                  <Button
                    tone="outline"
                    className="funding-code-send-btn"
                    loading={challengeLoading}
                    onClick={() => void sendChallenge("LARGE_TRANSFER")}
                  >
                    {t("Send code")}
                  </Button>
                </div>
              </Field>
              <Field label={t("Authenticator code")}>
                <input
                  value={totpCode}
                  onChange={(event) => setTotpCode(event.target.value)}
                  inputMode="numeric"
                  autoComplete="off"
                />
              </Field>
            </div>
            {challengeMessage ? (
              <p role="status" className="funding-callout funding-callout-info">
                {challengeMessage}
              </p>
            ) : null}
            {message ? (
              <div
                className={`funding-submit-msg ${state === "error" ? "is-error" : "is-success"}`}
                role="status"
              >
                {message}
              </div>
            ) : null}
            <div className="transfer-submit-row">
              <Button
                className="funding-primary-btn"
                loading={state === "loading"}
                disabled={submitDisabled}
                onClick={() => void submit()}
              >
                {t("Confirm transfer")}
              </Button>
            </div>
          </Panel>
        </fieldset>
        <RecordPanel
          title={t("Transfer history")}
          records={transferRecords}
          scales={assetScales}
          loading={historyLoading}
          error={historyError}
        />
      </div>
    </div>
  )

  function sendChallenge(sceneCode: "WITHDRAWAL" | "LARGE_TRANSFER") {
    setChallengeLoading(true)
    setChallengeMessage("")
    return issueSecurityChallenge(sceneCode)
      .then(() =>
        setChallengeMessage(t("Verification code sent. Complete verification before it expires.")),
      )
      .catch((reason: unknown) => setChallengeMessage(readError(reason)))
      .finally(() => setChallengeLoading(false))
  }
}

function RecordPanel({
  title,
  records,
  scales,
  loading,
  error,
}: {
  readonly loading: boolean
  readonly error: string
  readonly title: string
  readonly scales: Readonly<Record<string, string>>
  readonly records: readonly RecordRow[]
}) {
  return (
    <Panel className="funding-history-panel">
      <h2>{title}</h2>
      {error ? (
        <div className="funding-friendly-banner" role="alert">
          <AlertCircle size={15} aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t("Asset")}</th>
              <th>{t("Transfer route")}</th>
              <th>{t("Amount")}</th>
              <th>{t("Status")}</th>
              <th>{t("Created")}</th>
            </tr>
          </thead>
          <tbody>
            {loading && records.length === 0 ? (
              [0, 1, 2, 3].map((idx) => (
                <tr key={idx}>
                  <td colSpan={5}>
                    <span className="ledger-skeleton-bar" style={{ width: "74%" }} />
                  </td>
                </tr>
              ))
            ) : records.length === 0 ? (
              <tr>
                <td colSpan={5} className="funding-empty-cell">
                  <span className="funding-empty-icon-circle" aria-hidden="true">
                    <Inbox size={20} />
                  </span>
                </td>
              </tr>
            ) : (
              records.map((record, index) => (
                <tr
                  key={
                    text(record, "id") ||
                    (text(record, "transferId")
                      ? [
                          text(record, "transferId"),
                          text(record, "sourceAccountType"),
                          text(record, "targetAccountType"),
                          text(record, "referenceId"),
                          text(record, "createdAt"),
                        ].join(":")
                      : "") ||
                    text(record, "withdrawalId") ||
                    String(index)
                  }
                >
                  <td>
                    <strong>{text(record, "asset") || text(record, "assetSymbol") || "—"}</strong>
                  </td>
                  <td>
                    {accountLabel(text(record, "sourceAccountType"))} →{" "}
                    {accountLabel(text(record, "targetAccountType"))}
                  </td>
                  <td className="mono">
                    {text(record, "amount") ||
                      (text(record, "amountUnits") && scales[text(record, "asset")]
                        ? signedUnitsToDecimal(
                            text(record, "amountUnits"),
                            scales[text(record, "asset")] ?? "1",
                          )
                        : "—")}
                  </td>
                  <td>{text(record, "status") || "—"}</td>
                  <td className="mono">
                    {text(record, "createdAt") || text(record, "updatedAt") || "—"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function text(record: RecordRow | null | undefined, key: string): string {
  const value = record?.[key]
  return typeof value === "string" || typeof value === "number" ? String(value) : ""
}
function readError(reason: unknown): string {
  return reason instanceof Error
    ? reason.message
    : t("Funding service unavailable. Please retry later.")
}

function valueAt(record: RecordRow | null | undefined, key: string): unknown {
  return record === null || record === undefined ? undefined : Reflect.get(record, key)
}

function requestStatusAccepted(status: string): boolean {
  return [
    "PENDING",
    "PENDING_APPROVAL",
    "PROCESSING",
    "DEBITED",
    "SUBMITTED",
    "SOURCE_DEBITED",
    "COMPLETED",
  ].includes(status.trim().toUpperCase())
}

const transferAccounts = ["FUNDING", ...Object.values(productAccounts)]
function accountLabel(account: string) {
  if (account === "FUNDING") return t("Funding account")
  const line = (Object.keys(productAccounts) as ProductLine[]).find(
    (line) => productAccounts[line] === account,
  )
  return line ? t(productLineLabels[line]) : account
}

async function loadAllTransferHistory(
  asset: string,
  signal: AbortSignal,
): Promise<readonly RecordRow[]> {
  const productLines: readonly ProductLine[] = [
    PRODUCT_LINES.spot,
    PRODUCT_LINES.usdMPerpetual,
    PRODUCT_LINES.coinMPerpetual,
    PRODUCT_LINES.usdMDelivery,
    PRODUCT_LINES.coinMDelivery,
    PRODUCT_LINES.option,
  ]
  const rows = await Promise.all(
    productLines.map((line) => loadTransferHistory(line, asset, signal)),
  )
  const unique = new Map<string, RecordRow>()
  for (const row of rows.flat())
    unique.set(
      JSON.stringify([
        row.transferId,
        row.sourceAccountType,
        row.targetAccountType,
        row.asset,
        row.referenceId,
        row.createdAt,
      ]),
      row,
    )
  return [...unique.values()].sort((left, right) =>
    text(right, "createdAt").localeCompare(text(left, "createdAt")),
  )
}
