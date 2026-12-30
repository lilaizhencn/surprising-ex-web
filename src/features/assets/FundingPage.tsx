import { ArrowDownUp, ArrowRight, Inbox, RefreshCw, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { ApiError } from "../../api/client"
import {
  createTransfer,
  issueSecurityChallenge,
  loadAssetScales,
  loadBalances,
  loadRuntimeProducts,
  loadTransferHistory,
} from "../../api/endpoints"
import { productLineLabels } from "../../components/layout/navigation"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { AssetIcon, Button, Field, Panel, StateView } from "../../components/ui/Primitives"
import { StandardDialog } from "../../components/ui/StandardDialog"
import { navigateInApplication } from "../../hooks/useBrowserNavigation"
import { t, tf } from "../../i18n"
import { decimalToUnits, isPositiveDecimal, signedUnitsToDecimal } from "../../lib/units"
import { currentAccountUserId, operatingAccountCapabilities, useSession } from "../../state/session"
import type { ProductLine } from "../../types/domain"
import { PRODUCT_LINES } from "../../types/domain"
import { TradeToast } from "../trading/TradePageOverlays"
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
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null)
  const [challengeLoading, setChallengeLoading] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    if (!session) return
    const abort = new AbortController()
    const account = source
    const line =
      (Object.keys(productAccounts) as ProductLine[]).find(
        (line) => productAccounts[line] === account,
      ) ?? PRODUCT_LINES.spot
    setBalanceRead({ scope: balanceScope, rows: [], error: "", loading: true })
    void loadRuntimeProducts(abort.signal)
      .then(async (enabled) => {
        if (abort.signal.aborted) return
        if (!enabled.includes(line)) {
          setBalanceRead({ scope: balanceScope, rows: [], error: "", loading: false })
          return
        }
        const rows = await loadBalances(line, account, abort.signal)
        if (!abort.signal.aborted)
          setBalanceRead({ scope: balanceScope, rows, error: "", loading: false })
      })
      .catch((reason) => {
        if (!abort.signal.aborted) {
          const isNotFound = reason instanceof ApiError && reason.status === 404
          setBalanceRead({
            scope: balanceScope,
            rows: [],
            error: isNotFound ? "" : readError(reason),
            loading: false,
          })
        }
      })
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
    setToast(null)
  }
  function requestKey() {
    const signature = JSON.stringify([session?.user.userId, source, target, asset, amount])
    if (submission.current?.signature !== signature)
      submission.current = { signature, key: `transfer-${crypto.randomUUID()}` }
    return submission.current.key
  }

  const openConfirm = () => {
    if (submitting.current) return
    if (!session) {
      setState("error")
      setToast({ text: t("Please sign in before funding operations."), error: true })
      return
    }
    const capabilities = operatingAccountCapabilities(session)
    if (!capabilities.canTransfer) {
      setState("error")
      setToast({
        text: capabilities.isFrozen
          ? t("This sub-account is frozen. Fund operations are disabled.")
          : t("This sub-account is read-only. Fund operations are disabled."),
        error: true,
      })
      return
    }
    if (!assetScales[asset] || balanceLoading || balanceError || precisionError) return
    if (!isPositiveDecimal(amount) || source === target) {
      setState("error")
      setToast({
        text:
          source === target
            ? t("Source and destination accounts must differ.")
            : t("Enter a valid transfer amount."),
        error: true,
      })
      return
    }
    setConfirmOpen(true)
  }

  const submit = async () => {
    if (submitting.current || !session) return
    setConfirmOpen(false)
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
      setToast({
        text: accepted
          ? `${t("Transfer request accepted")}: ${response.status}`
          : `${t("Transfer not confirmed")}: ${response.status}`,
        error: !accepted,
      })
      if (accepted && !response.status.includes("UNKNOWN")) {
        submission.current = null
        setAmount("")
        setEmailCode("")
        setTotpCode("")
      }
      setRefreshVersion((value) => value + 1)
    } catch (reason: unknown) {
      setState("error")
      setToast({ text: readError(reason), error: true })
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
      {toast ? (
        <TradeToast message={toast.text} error={toast.error} onClose={() => setToast(null)} />
      ) : null}
      <div className="funding-two-col">
        <fieldset
          className="stack funding-form-fields"
          disabled={state === "loading"}
          aria-busy={state === "loading"}
        >
          <Panel>
            <div className="deposit-panel-title transfer-panel-head">
              <div className="transfer-panel-title-left">
                <span className="deposit-step">1</span>
                <h2>{t("Transfer accounts")}</h2>
              </div>
              <button
                type="button"
                className="funding-close-btn"
                aria-label={t("Close")}
                onClick={() => navigateInApplication("/assets")}
              >
                <X size={16} />
              </button>
            </div>
            <div className="transfer-route-grid">
              <Field label={t("From")}>
                <DropdownSelect
                  aria-label={t("Source account")}
                  value={source}
                  maxMenuWidth={220}
                  onChange={(event) => {
                    const next = event.target.value
                    if (next === target) setTarget(source)
                    setSource(next)
                    setAmount("")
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
                }}
              >
                <ArrowDownUp size={16} />
              </button>
              <Field label={t("To")}>
                <DropdownSelect
                  aria-label={t("Destination account")}
                  value={target}
                  maxMenuWidth={220}
                  onChange={(event) => {
                    const next = event.target.value
                    if (next === source) setSource(target)
                    setTarget(next)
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
            <div className="transfer-asset-amount-row">
              <Field label={t("Asset")}>
                <DropdownSelect
                  aria-label={t("Asset")}
                  value={asset}
                  maxMenuWidth={200}
                  onChange={(event) => setAsset(event.target.value)}
                  renderOption={(option) => (
                    <span className="ledger-asset-option">
                      {option.value ? <AssetIcon asset={option.value} /> : null}
                      <span>{option.label}</span>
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
              <Field label={`${t("Amount")} (${asset})`}>
                <div className="transfer-amount-box">
                  <input
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    inputMode="decimal"
                    placeholder="0.00"
                    aria-label={tf("Transfer amount in {p0}", { p0: asset })}
                  />
                  <span className="transfer-amount-unit">{asset}</span>
                </div>
              </Field>
            </div>
            <div className="transfer-available-row" role="status">
              <span>
                {t("Available:")} <strong className="mono">{available}</strong> {asset}
              </span>
              <button
                type="button"
                className={`transfer-refresh-icon-btn${balanceLoading ? " spinning" : ""}`}
                aria-label={t("Refresh")}
                title={t("Refresh")}
                disabled={balanceLoading}
                onClick={() => setRefreshVersion((value) => value + 1)}
              >
                <RefreshCw size={13} aria-hidden="true" />
              </button>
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
            <div className="transfer-submit-row">
              <Button
                className="funding-primary-btn"
                loading={state === "loading"}
                disabled={submitDisabled}
                onClick={openConfirm}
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
      {confirmOpen ? (
        <StandardDialog
          title={t("Confirm transfer")}
          onClose={() => setConfirmOpen(false)}
          className="transfer-confirm-dialog"
        >
          <div className="transfer-confirm-body">
            <div className="transfer-confirm-route">
              <span>{accountLabel(source)}</span>
              <ArrowRight size={15} aria-hidden="true" />
              <span>{accountLabel(target)}</span>
            </div>
            <dl className="transfer-confirm-summary">
              <div>
                <dt>{t("Asset")}</dt>
                <dd>
                  <span className="ledger-asset-option">
                    <AssetIcon asset={asset} />
                    <strong>{asset}</strong>
                  </span>
                </dd>
              </div>
              <div>
                <dt>{t("Amount")}</dt>
                <dd className="mono">
                  <strong>
                    {amount} {asset}
                  </strong>
                </dd>
              </div>
              <div>
                <dt>{t("Fee")}</dt>
                <dd className="mono transfer-confirm-free">0 {asset}</dd>
              </div>
            </dl>
            <div className="transfer-confirm-actions">
              <Button tone="outline" onClick={() => setConfirmOpen(false)}>
                {t("Cancel")}
              </Button>
              <Button
                className="funding-primary-btn"
                loading={state === "loading"}
                onClick={() => void submit()}
              >
                {t("Confirm")}
              </Button>
            </div>
          </div>
        </StandardDialog>
      ) : null}
    </div>
  )

  function sendChallenge(sceneCode: "WITHDRAWAL" | "LARGE_TRANSFER") {
    setChallengeLoading(true)
    return issueSecurityChallenge(sceneCode)
      .then(() =>
        setToast({
          text: t("Verification code sent. Complete verification before it expires."),
          error: false,
        }),
      )
      .catch((reason: unknown) => {
        const friendly =
          reason instanceof ApiError && [400, 429].includes(reason.status)
            ? reason.message
            : t("Failed to send verification code. Please try again later.")
        setToast({ text: friendly, error: true })
      })
      .finally(() => setChallengeLoading(false))
  }
}

function formatDateTimeSec(value: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return value || "—"
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function RecordPanel({
  title,
  records,
  scales,
  loading,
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
      <div className="table-wrap">
        <table className="data-table withdraw-history-table">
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
            {loading && records.length === 0
              ? [0, 1, 2, 3].map((idx) => (
                  <tr key={idx}>
                    <td colSpan={5}>
                      <span className="ledger-skeleton-bar" style={{ width: "74%" }} />
                    </td>
                  </tr>
                ))
              : records.length > 0
                ? records.map((record, index) => {
                    const assetCode = text(record, "asset") || text(record, "assetSymbol")
                    return (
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
                          <span className="ledger-asset-cell">
                            {assetCode ? <AssetIcon asset={assetCode} /> : null}
                            <strong>{assetCode || "—"}</strong>
                          </span>
                        </td>
                        <td>
                          {accountLabel(text(record, "sourceAccountType"))} →{" "}
                          {accountLabel(text(record, "targetAccountType"))}
                        </td>
                        <td className="mono">
                          {text(record, "amount") ||
                            (text(record, "amountUnits") && scales[assetCode]
                              ? signedUnitsToDecimal(
                                  text(record, "amountUnits"),
                                  scales[assetCode] ?? "1",
                                )
                              : "—")}
                        </td>
                        <td>{text(record, "status") || "—"}</td>
                        <td className="mono">
                          {formatDateTimeSec(
                            text(record, "createdAt") || text(record, "updatedAt"),
                          )}
                        </td>
                      </tr>
                    )
                  })
                : null}
          </tbody>
        </table>
      </div>
      {!loading && records.length === 0 ? (
        <div className="funding-empty-centered" aria-hidden="true">
          <span className="funding-empty-icon-circle">
            <Inbox size={20} />
          </span>
        </div>
      ) : null}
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
  let enabledLines: readonly ProductLine[] = []
  try {
    enabledLines = await loadRuntimeProducts(signal)
  } catch {
    return []
  }
  if (enabledLines.length === 0) return []
  const settled = await Promise.allSettled(
    enabledLines.map((line) => loadTransferHistory(line, asset, signal)),
  )
  const rows = settled.flatMap((result) => (result.status === "fulfilled" ? result.value : []))
  const unique = new Map<string, RecordRow>()
  for (const row of rows)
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
