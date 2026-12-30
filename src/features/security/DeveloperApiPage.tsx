import { AlertTriangle, Check, Copy, Eye, EyeOff, KeyRound, Plus, Shield } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ApiError } from "../../api/client"
import {
  createApiKey,
  issueSecurityChallenge,
  loadApiKeys,
  loadMfaStatus,
  loadSubAccounts,
  revokeApiKey,
  type SubAccountRecord,
  updateApiKey,
} from "../../api/endpoints"
import type { ApiSecurityKey } from "../../api/types"
import { useConfirmDialog } from "../../components/ui/ConfirmDialog"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { Badge, Button, Field, Panel, StateView } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { useSession } from "../../state/session"
import { SecurityActionDialog } from "./SecurityActionDialog"
import { VerificationFields } from "./VerificationFields"
import "./SecurityPages.css"

const IPV4_PART = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)"
const IPV4_RE = new RegExp(`^${IPV4_PART}(?:\\.${IPV4_PART}){3}(?:/(?:3[0-2]|[12]?\\d))?$`)
const IPV6_RE = /^[0-9a-fA-F:]+(?:\/(?:12[0-8]|1[01]\d|[1-9]?\d))?$/

function isValidIpOrCidr(entry: string): boolean {
  if (!entry || entry.length > 64) return false
  if (IPV4_RE.test(entry)) return true
  if (entry.includes(":") && IPV6_RE.test(entry)) {
    const [addr = ""] = entry.split("/")
    const doubleColons = addr.split("::").length - 1
    if (doubleColons > 1) return false
    const groups = addr.split(":").filter(Boolean)
    return doubleColons === 1 ? groups.length <= 7 : groups.length === 8
  }
  return false
}

function parseAllowlistEntries(raw: string): {
  valid: string[]
  invalid: string[]
} {
  const unique = [
    ...new Set(
      raw
        .split(/[\s,;，]+/)
        .map((ip) => ip.trim())
        .filter(Boolean),
    ),
  ]
  const valid: string[] = []
  const invalid: string[] = []
  for (const ip of unique) {
    if (isValidIpOrCidr(ip)) valid.push(ip)
    else invalid.push(ip)
  }
  return { valid, invalid }
}

type Action = { kind: "create" } | { kind: "edit" | "revoke"; key: ApiSecurityKey }
export function DeveloperApiPage() {
  const session = useSession()
  return session ? (
    <AccountApiKeys key={String(session.user.userId)} />
  ) : (
    <div className="account-content">
      <h1>{t("Developer API")}</h1>
      <Panel>
        <p>{t("Sign in to manage account security.")}</p>
        <a href="/auth/login" className="button button-primary">
          {t("Go to login")}
        </a>
      </Panel>
    </div>
  )
}
function AccountApiKeys() {
  const { confirm, dialog: confirmDialog } = useConfirmDialog()
  const [keys, setKeys] = useState<ApiSecurityKey[] | null>(null)
  const [subAccounts, setSubAccounts] = useState<readonly SubAccountRecord[]>([])
  const [selectedSubUserId, setSelectedSubUserId] = useState("")
  const [mfa, setMfa] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [securityError, setSecurityError] = useState("")
  const [reload, setReload] = useState(0)
  const [action, setAction] = useState<Action | null>(null)
  const [label, setLabel] = useState("")
  const [trade, setTrade] = useState(false)
  const [withdraw, setWithdraw] = useState(false)
  const [allowlist, setAllowlist] = useState("")
  const [email, setEmail] = useState("")
  const [totp, setTotp] = useState("")
  const [message, setMessage] = useState("")
  const [info, setInfo] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState<"send" | "write" | "">("")
  const [writeBlocked, setWriteBlocked] = useState(false)
  const [created, setCreated] = useState<Awaited<ReturnType<typeof createApiKey>> | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [copyStatus, setCopyStatus] = useState("")
  const [copiedKeyId, setCopiedKeyId] = useState("")
  const [page, setPage] = useState(0)
  const lock = useRef(false)
  const lifetime = useRef<AbortController | null>(null)
  const secretTitle = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const abort = new AbortController()
    lifetime.current = abort
    return () => abort.abort()
  }, [])
  useEffect(() => {
    const abort = new AbortController()
    setLoading(true)
    setKeys(null)
    setMfa(null)
    setError("")
    setSecurityError("")
    void Promise.allSettled([
      loadApiKeys(abort.signal),
      loadMfaStatus(abort.signal),
      loadSubAccounts(),
    ]).then(([list, security, subs]) => {
      if (abort.signal.aborted) return
      if (list.status === "fulfilled") {
        setKeys(list.value)
        setWriteBlocked(false)
      } else setError(readError(list.reason))
      if (security.status === "fulfilled") setMfa(security.value.enabled)
      else setSecurityError(readError(security.reason))
      if (subs.status === "fulfilled") setSubAccounts(subs.value)
      setLoading(false)
    })
    return () => abort.abort()
  }, [reload])
  useEffect(() => {
    if (created) secretTitle.current?.focus({ preventScroll: true })
  }, [created])
  const close = () => {
    if (lock.current) return
    setAction(null)
    setEmail("")
    setTotp("")
    setMessage("")
    setInfo("")
  }
  const begin = (next: Action) => {
    if (lock.current || created || writeBlocked || loading || mfa === null || !keys) return
    setAction(next)
    setSelectedSubUserId("")
    setLabel(next.kind === "edit" ? next.key.label : "")
    setTrade(next.kind === "edit" && next.key.permissions.split(",").includes("TRADE"))
    setWithdraw(next.kind === "edit" && next.key.permissions.split(",").includes("WITHDRAW"))
    setAllowlist(next.kind === "edit" ? next.key.ipAllowlist.join(", ") : "")
    setEmail("")
    setTotp("")
    setMessage("")
    setInfo("")
    setNotice("")
  }
  const send = async () => {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || lock.current) return
    lock.current = true
    setBusy("send")
    setMessage("")
    setInfo("")
    try {
      await issueSecurityChallenge("SECURITY_SETTINGS", signal)
      if (!signal.aborted) setInfo(t("Verification code sent. Check your email."))
    } catch (reason) {
      if (!signal.aborted) setMessage(readError(reason))
    } finally {
      lock.current = false
      if (!signal.aborted) setBusy("")
    }
  }
  const submit = async () => {
    const signal = lifetime.current?.signal
    if (!action || mfa === null || !signal || signal.aborted || lock.current || writeBlocked) return
    const parsedIps = parseAllowlistEntries(allowlist)
    const addresses = [...parsedIps.valid, ...parsedIps.invalid]
    if (!email.trim() || (mfa && !totp.trim())) {
      setMessage(t("Complete the required fields."))
      return
    }
    if (action.kind !== "revoke" && parsedIps.invalid.length > 0) {
      setMessage(`${t("Invalid IP or CIDR")}: ${parsedIps.invalid.slice(0, 3).join(", ")}`)
      return
    }
    if (addresses.length > 100 || addresses.some((ip) => ip.length > 64)) {
      setMessage(t("Use up to 100 IP addresses or CIDR ranges, each up to 64 characters."))
      return
    }
    if (action.kind !== "revoke" && (!label.trim() || label.trim().length > 80)) {
      setMessage(t("Use a key name from 1 to 80 characters."))
      return
    }
    if (action.kind !== "revoke" && (trade || withdraw) && addresses.length === 0) {
      setMessage(t("An IP allowlist is required for trading or withdrawals."))
      return
    }
    lock.current = true
    setBusy("write")
    setMessage("")
    setInfo("")
    try {
      if (action.kind === "create") {
        const result = await createApiKey(
          label.trim(),
          ["READ", ...(trade ? ["TRADE"] : []), ...(withdraw ? ["WITHDRAW"] : [])],
          addresses,
          email.trim(),
          totp.trim(),
          signal,
          selectedSubUserId ? Number(selectedSubUserId) : null,
        )
        if (signal.aborted) return
        setCreated(result)
        setRevealed(false)
        setCopyStatus("")
      } else if (action.kind === "edit")
        await updateApiKey(
          action.key.apiKey,
          label.trim(),
          ["READ", ...(trade ? ["TRADE"] : []), ...(withdraw ? ["WITHDRAW"] : [])],
          addresses,
          email.trim(),
          totp.trim(),
          signal,
        )
      else await revokeApiKey(action.key.apiKey, email.trim(), totp.trim(), signal)
      if (!signal.aborted) {
        setAction(null)
        setEmail("")
        setTotp("")
        setNotice(t("API key setting updated."))
        setReload((value) => value + 1)
      }
    } catch (reason) {
      if (!signal.aborted) {
        setMessage(readError(reason))
        setEmail("")
        setTotp("")
        setWriteBlocked(
          !(reason instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(reason.status)),
        )
      }
    } finally {
      lock.current = false
      if (!signal.aborted) setBusy("")
    }
  }
  const copySecret = async () => {
    if (!created) return
    setCopyStatus("")
    try {
      await navigator.clipboard.writeText(created.secret)
      if (!lifetime.current?.signal.aborted) setCopyStatus(t("Copied."))
    } catch {
      if (!lifetime.current?.signal.aborted)
        setCopyStatus(t("Copy failed. Select and copy the secret manually."))
    }
  }
  const dismissSecret = () => {
    void confirm({
      title: t("Close secret dialog?"),
      description: t("The secret cannot be shown again after closing. Have you saved it?"),
      confirmLabel: t("I have saved it"),
    }).then((ok) => {
      if (!ok) return
      setCreated(null)
      setRevealed(false)
      setCopyStatus("")
    })
  }
  const pages = Math.max(1, Math.ceil((keys?.length ?? 0) / 8)),
    current = Math.min(page, pages - 1)
  return (
    <div className="account-content security-tools-page">
      {notice ? (
        <p role="status" className="security-notice">
          {notice}
        </p>
      ) : null}
      {writeBlocked && !action ? (
        <p role="alert" className="security-impact">
          {t(
            "Refresh the key list and check the operation result before continuing. A failed creation may not return its secret.",
          )}
        </p>
      ) : null}
      {securityError ? (
        <Panel>
          <p role="alert" className="inline-error">
            {securityError}
          </p>
          <p className="muted">
            {t("Security requirements are unavailable. Refresh before making changes.")}
          </p>
          <Button tone="outline" onClick={() => setReload((value) => value + 1)}>
            {t("Retry")}
          </Button>
        </Panel>
      ) : null}
      <div className="panel-heading api-keys-heading">
        <h2>{t("API keys")}</h2>
        <div className="button-row">
          <Button
            className="api-create-btn"
            disabled={
              loading || mfa === null || !keys || writeBlocked || Boolean(created) || Boolean(busy)
            }
            onClick={() => begin({ kind: "create" })}
          >
            <Plus size={15} aria-hidden="true" />
            {t("Create API key")}
          </Button>
        </div>
      </div>
      {loading ? (
        <Panel>
          <div role="status" aria-busy="true">
            <StateView kind="loading" message="Loading API keys" />
            <span className="sr-only">{t("Loading API keys")}</span>
          </div>
        </Panel>
      ) : error ? (
        <Panel>
          <StateView kind="error" message={error} retry={() => setReload((value) => value + 1)} />
        </Panel>
      ) : !keys?.length ? (
        <Panel>
          <div className="security-empty-icon-box" role="status" aria-label={t("No API keys yet.")}>
            <span className="security-empty-icon-circle" aria-hidden="true">
              <KeyRound size={22} />
            </span>
          </div>
        </Panel>
      ) : (
        <>
          <div className="api-key-cards">
            {keys.slice(current * 8, current * 8 + 8).map((key) => {
              const sub = subAccounts.find((s) => String(s.subUserId) === String(key.userId ?? ""))
              const keyCopied = copiedKeyId === key.apiKey
              return (
                <Panel className="api-key-card" key={key.apiKey}>
                  <div className="api-key-card-head">
                    <div className="api-key-card-title">
                      <span className="api-key-icon-badge" aria-hidden="true">
                        <KeyRound size={15} />
                      </span>
                      <h3>{key.label}</h3>
                    </div>
                    <div className="button-row">
                      {sub ? (
                        <Badge tone="info">{`${t("Sub-Account")}: ${sub.subAccountName}`}</Badge>
                      ) : null}
                      <Badge tone={key.status === "ACTIVE" ? "positive" : "neutral"}>
                        {t(key.status === "ACTIVE" ? "Active" : "Revoked")}
                      </Badge>
                    </div>
                  </div>
                  <div className="api-key-id-box">
                    <span className="api-key-id-label">{t("API key")}</span>
                    <div className="api-key-id-row">
                      <code className="api-key-identifier">{key.apiKey}</code>
                      <button
                        type="button"
                        className="api-key-copy-btn"
                        aria-label={t("Copy")}
                        onClick={() => {
                          void navigator.clipboard.writeText(key.apiKey).then(() => {
                            setCopiedKeyId(key.apiKey)
                            window.setTimeout(
                              () => setCopiedKeyId((prev) => (prev === key.apiKey ? "" : prev)),
                              1800,
                            )
                          })
                        }}
                      >
                        {keyCopied ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>
                  <div className="api-key-permissions">
                    {key.permissions.split(",").map((permission) => (
                      <Badge
                        key={permission}
                        tone={
                          permission === "WITHDRAW"
                            ? "warning"
                            : permission === "TRADE"
                              ? "positive"
                              : "neutral"
                        }
                      >
                        {t(
                          (
                            { READ: "Read-only", TRADE: "Trade", WITHDRAW: "Withdraw" } as Record<
                              string,
                              string
                            >
                          )[permission] ?? permission,
                        )}
                      </Badge>
                    ))}
                  </div>
                  <div className="api-key-meta-grid">
                    {key.ipAllowlist.length ? (
                      <details className="api-ip-details">
                        <summary>
                          <Shield size={13} aria-hidden="true" />
                          <span>
                            {t("IP allowlist")} · {key.ipAllowlist.length}
                          </span>
                        </summary>
                        <ul className="api-ip-list">
                          {key.ipAllowlist.map((ip) => (
                            <li key={ip}>
                              <code>{ip}</code>
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : (
                      <span className="api-key-meta-item">
                        <Shield size={13} aria-hidden="true" />
                        {t("Any IP address")}
                      </span>
                    )}
                    <div className="api-key-dates">
                      <small className="muted">
                        {t("Created")}: {new Date(key.createdAt).toLocaleString()}
                      </small>
                      {key.lastUsedAt ? (
                        <small className="muted">
                          {t("Last used")}: {new Date(key.lastUsedAt).toLocaleString()}
                        </small>
                      ) : null}
                    </div>
                  </div>
                  {key.status === "ACTIVE" ? (
                    <div className="api-key-card-foot">
                      <Button
                        tone="outline"
                        disabled={mfa === null || writeBlocked || Boolean(busy)}
                        onClick={() => begin({ kind: "edit", key })}
                      >
                        {t("Edit API key")}
                      </Button>
                      <Button
                        tone="negative"
                        disabled={mfa === null || writeBlocked || Boolean(busy)}
                        onClick={() => begin({ kind: "revoke", key })}
                      >
                        {t("Revoke")}
                      </Button>
                    </div>
                  ) : null}
                </Panel>
              )
            })}
          </div>
          {pages > 1 ? (
            <nav className="device-table-pagination" aria-label={t("API key pages")}>
              <Button
                tone="outline"
                disabled={current === 0 || Boolean(busy)}
                onClick={() => setPage(current - 1)}
              >
                {t("Previous")}
              </Button>
              <span>
                {current + 1} / {pages}
              </span>
              <Button
                tone="outline"
                disabled={current + 1 === pages || Boolean(busy)}
                onClick={() => setPage(current + 1)}
              >
                {t("Next")}
              </Button>
            </nav>
          ) : null}
        </>
      )}
      {action ? (
        <SecurityActionDialog
          title={t(
            action.kind === "create"
              ? "Create API key"
              : action.kind === "edit"
                ? "Edit API key"
                : "Revoke API key",
          )}
          onClose={close}
          closeDisabled={Boolean(busy)}
        >
          <fieldset className="security-action-fields" disabled={Boolean(busy)}>
            {action.kind !== "create" ? (
              <div className="security-target">
                <strong>{action.key.label}</strong>
                <code>{action.key.apiKey}</code>
                <p>
                  {t("Permissions")}:{" "}
                  {action.key.permissions
                    .split(",")
                    .map((permission) =>
                      t(
                        (
                          { READ: "Read-only", TRADE: "Trade", WITHDRAW: "Withdraw" } as Record<
                            string,
                            string
                          >
                        )[permission] ?? permission,
                      ),
                    )
                    .join(" / ")}
                </p>
              </div>
            ) : null}
            {action.kind !== "revoke" ? (
              <>
                {action.kind === "create" && subAccounts.some((s) => s.status === "ACTIVE") ? (
                  <Field label={t("Account")}>
                    <DropdownSelect
                      aria-label={t("Account")}
                      value={selectedSubUserId}
                      onChange={(event) => setSelectedSubUserId(event.target.value)}
                    >
                      <option value="">{t("Master Account")}</option>
                      {subAccounts
                        .filter((s) => s.status === "ACTIVE")
                        .map((s) => (
                          <option key={s.subUserId} value={String(s.subUserId)}>
                            {`${s.subAccountName} (UID ${s.subUserId})`}
                          </option>
                        ))}
                    </DropdownSelect>
                  </Field>
                ) : null}
                <Field label={t("Name")}>
                  <input
                    aria-label={t("Name")}
                    maxLength={80}
                    value={label}
                    onChange={(event) => setLabel(event.target.value)}
                  />
                </Field>
                <fieldset className="api-permissions-grid">
                  <legend>{t("Permissions")}</legend>
                  <label className="api-perm-card checked locked">
                    <input type="checkbox" checked disabled />
                    <span>{t("Read-only")}</span>
                  </label>
                  <label className={`api-perm-card${trade ? " checked" : ""}`}>
                    <input
                      type="checkbox"
                      checked={trade}
                      onChange={(event) => setTrade(event.target.checked)}
                    />
                    <span>{t("Trade")}</span>
                  </label>
                  <label className={`api-perm-card warn${withdraw ? " checked" : ""}`}>
                    <input
                      type="checkbox"
                      checked={withdraw}
                      onChange={(event) => setWithdraw(event.target.checked)}
                    />
                    <span>{t("Withdraw")}</span>
                  </label>
                </fieldset>
                {withdraw ? (
                  <div className="api-warning-callout">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <p>
                      {t(
                        "Withdrawal permission allows this key to request withdrawals. Review the IP allowlist before confirming.",
                      )}
                    </p>
                  </div>
                ) : null}
              </>
            ) : null}
            {action.kind !== "revoke" ? (
              (() => {
                const parsedIps = parseAllowlistEntries(allowlist)
                return (
                  <>
                    <Field
                      label={t("IP allowlist")}
                      hint="IP addresses or CIDR ranges, separated by commas. Trading and withdrawals require an IP allowlist."
                    >
                      <textarea
                        className={`api-ip-textarea${parsedIps.invalid.length > 0 ? " has-error" : ""}`}
                        aria-label={t("IP allowlist")}
                        placeholder="e.g. 203.0.113.10, 198.51.100.0/24"
                        value={allowlist}
                        onChange={(event) => setAllowlist(event.target.value)}
                        rows={3}
                      />
                    </Field>
                    {parsedIps.valid.length > 0 || parsedIps.invalid.length > 0 ? (
                      <div className="api-ip-validation">
                        {parsedIps.valid.length > 0 ? (
                          <div className="api-ip-chips">
                            {parsedIps.valid.slice(0, 8).map((ip) => (
                              <span key={ip} className="api-ip-chip valid mono">
                                {ip}
                              </span>
                            ))}
                            {parsedIps.valid.length > 8 ? (
                              <span className="api-ip-chip valid mono">
                                +{parsedIps.valid.length - 8}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        {parsedIps.invalid.length > 0 ? (
                          <p className="api-ip-error" role="alert">
                            {t("Invalid IP or CIDR")}: {parsedIps.invalid.slice(0, 4).join(", ")}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                    {!allowlist.trim() ? (
                      <p className="security-impact">
                        {t("This key will not be restricted by an IP allowlist.")}
                      </p>
                    ) : null}
                  </>
                )
              })()
            ) : (
              <p className="security-impact">{t("Revoke this API key permanently?")}</p>
            )}
            <VerificationFields
              email={email}
              totp={totp}
              onEmail={setEmail}
              onTotp={setTotp}
              mfaEnabled={mfa === true}
              sending={busy === "send"}
              disabled={Boolean(busy) || writeBlocked}
              onSend={() => void send()}
            />
            {info ? <p role="status">{info}</p> : null}
            {message ? (
              <p role="alert" className="inline-error">
                {message}
              </p>
            ) : null}
            {writeBlocked ? (
              <>
                <p>
                  {t(
                    "Refresh the key list and check the operation result before continuing. A failed creation may not return its secret.",
                  )}
                </p>
                <Button
                  tone="outline"
                  onClick={() => {
                    close()
                    setReload((value) => value + 1)
                  }}
                >
                  {t("Refresh and check")}
                </Button>
              </>
            ) : (
              <Button
                className={action.kind === "revoke" ? undefined : "api-create-btn"}
                loading={busy === "write"}
                disabled={Boolean(busy)}
                tone={action.kind === "revoke" ? "negative" : "primary"}
                onClick={() => void submit()}
              >
                {t("Confirm")}
              </Button>
            )}
          </fieldset>
        </SecurityActionDialog>
      ) : null}
      {created ? (
        <SecurityActionDialog title={t("Save your API secret now")} onClose={dismissSecret}>
          <h3 ref={secretTitle} tabIndex={-1}>
            {created.apiKey.label}
          </h3>
          <p>{t("The secret is shown only once.")}</p>
          <span className="field-label">{t("API key")}</span>
          <code className="api-key-identifier">{created.apiKey.apiKey}</code>
          <Field label={t("API secret")}>
            <input
              className="api-secret-input"
              aria-label={t("API secret")}
              type={revealed ? "text" : "password"}
              readOnly
              autoComplete="off"
              spellCheck={false}
              value={created.secret}
            />
          </Field>
          <div className="button-row">
            <Button tone="outline" onClick={() => setRevealed((value) => !value)}>
              {revealed ? (
                <EyeOff size={16} aria-hidden="true" />
              ) : (
                <Eye size={16} aria-hidden="true" />
              )}
              {t(revealed ? "Hide secret" : "Show secret")}
            </Button>
            <Button tone="outline" onClick={() => void copySecret()}>
              <Copy size={16} aria-hidden="true" />
              {t("Copy secret")}
            </Button>
          </div>
          {copyStatus ? <p role="status">{copyStatus}</p> : null}
          <Button
            onClick={() => {
              setCreated(null)
              setRevealed(false)
              setCopyStatus("")
            }}
          >
            {t("I have saved it")}
          </Button>
        </SecurityActionDialog>
      ) : null}
      {confirmDialog}
    </div>
  )
}
function readError(reason: unknown) {
  return reason instanceof Error ? reason.message : t("Request failed. Please try again later.")
}
