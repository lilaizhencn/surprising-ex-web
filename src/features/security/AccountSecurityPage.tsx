import { ArrowLeftRight, KeyRound, Lock, LogIn, ShieldAlert, ShieldCheck } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ApiError } from "../../api/client"
import {
  changePassword,
  issueSecurityChallenge,
  loadMfaStatus,
  loadSecurityScenes,
  updateSecurityScene,
} from "../../api/endpoints"
import { loadSecurityScore, type SecurityScore } from "../../api/socialApi"
import { FloatingToast, type FloatingToastData } from "../../components/ui/FloatingToast"
import { Button, Field, Panel, StateView } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { useSession } from "../../state/session"
import { LoginVerificationSettings } from "./LoginVerificationSettings"
import { SecurityActionDialog } from "./SecurityActionDialog"
import { SecurityScoreBar } from "./SecurityScoreBar"
import { VerificationFields } from "./VerificationFields"
import "./SecurityPages.css"

type Scene = Awaited<ReturnType<typeof loadSecurityScenes>>[number]
type Action = { type: "password" } | { type: "scene"; scene: Scene }
export function AccountSecurityPage() {
  const session = useSession()
  return session ? (
    <AccountSecurityForUser key={String(session.user.userId)} />
  ) : (
    <div className="account-content">
      <h1>{t("Account security")}</h1>
      <Panel>
        <p>{t("Sign in to manage account security.")}</p>
        <a className="button button-primary" href="/auth/login">
          {t("Go to login")}
        </a>
      </Panel>
    </div>
  )
}
function sceneVisual(sceneCode: string) {
  const code = sceneCode.toUpperCase()
  if (code.includes("WITHDRAW")) {
    return { icon: <ShieldAlert size={16} />, tone: "amber" }
  }
  if (code.includes("LOGIN")) {
    return { icon: <LogIn size={16} />, tone: "sky" }
  }
  if (code.includes("API")) {
    return { icon: <KeyRound size={16} />, tone: "indigo" }
  }
  if (code.includes("TRANSFER")) {
    return { icon: <ArrowLeftRight size={16} />, tone: "emerald" }
  }
  return { icon: <ShieldCheck size={16} />, tone: "violet" }
}

function AccountSecurityForUser() {
  const [scenes, setScenes] = useState<Scene[] | null>(null)
  const [mfa, setMfa] = useState<boolean | null>(null)
  const [securityScore, setSecurityScore] = useState<SecurityScore | null>(null)
  const [withdrawRestrictedUntil, setWithdrawRestrictedUntil] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [reload, setReload] = useState(0)
  const [action, setAction] = useState<Action | null>(null)
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
  const [email, setEmail] = useState("")
  const [totp, setTotp] = useState("")
  const [toast, setToast] = useState<FloatingToastData | null>(null)
  const [busy, setBusy] = useState<"send" | "write" | "">("")
  const [writeBlocked, setWriteBlocked] = useState(false)
  const lifetime = useRef<AbortController | null>(null)
  const lock = useRef(false)
  const showToast = (message: string, tone: FloatingToastData["tone"] = "error") => {
    setToast({ id: Date.now(), message, tone })
  }
  useEffect(() => {
    const abort = new AbortController()
    lifetime.current = abort
    return () => abort.abort()
  }, [])
  useEffect(() => {
    const abort = new AbortController()
    setLoading(true)
    setScenes(null)
    setMfa(null)
    setError("")
    void Promise.allSettled([
      loadSecurityScenes(abort.signal),
      loadMfaStatus(abort.signal),
      loadSecurityScore(abort.signal),
    ]).then(([preferences, security, scoreRes]) => {
      if (abort.signal.aborted) return
      const errors: string[] = []
      if (preferences.status === "fulfilled") setScenes(preferences.value)
      else errors.push(readError(preferences.reason))
      if (security.status === "fulfilled") {
        setMfa(security.value.enabled)
        setWithdrawRestrictedUntil(security.value.withdrawalsRestrictedUntil ?? null)
      } else {
        errors.push(t("Security requirements are unavailable. Refresh before making changes."))
      }
      if (scoreRes.status === "fulfilled") {
        setSecurityScore(scoreRes.value)
      }
      if (preferences.status === "fulfilled" && security.status === "fulfilled")
        setWriteBlocked(false)
      setError(errors.join("\n"))
      setLoading(false)
    })
    return () => abort.abort()
  }, [reload])
  const restrictedUntilMs = withdrawRestrictedUntil
    ? Date.parse(withdrawRestrictedUntil)
    : Number.NaN
  const restrictionRemainingMs =
    Number.isFinite(restrictedUntilMs) && restrictedUntilMs > nowMs ? restrictedUntilMs - nowMs : 0
  useEffect(() => {
    if (restrictionRemainingMs <= 0) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [restrictionRemainingMs > 0])
  const refresh = () => setReload((value) => value + 1)
  const clear = () => {
    setAction(null)
    setCurrentPassword("")
    setNewPassword("")
    setConfirmation("")
    setEmail("")
    setTotp("")
  }
  const close = () => {
    if (!lock.current) clear()
  }
  const begin = (next: Action) => {
    if (lock.current || mfa === null || writeBlocked) return
    clear()
    setAction(next)
  }
  const send = async () => {
    const signal = lifetime.current?.signal
    if (!action || !signal || signal.aborted || lock.current) return
    lock.current = true
    setBusy("send")
    try {
      await issueSecurityChallenge(
        action.type === "password" ? "CHANGE_PASSWORD" : "SECURITY_SETTINGS",
        signal,
      )
      if (!signal.aborted) showToast(t("Verification code sent. Check your email."), "info")
    } catch (reason) {
      if (!signal.aborted) showToast(readError(reason), "error")
    } finally {
      lock.current = false
      if (!signal.aborted) setBusy("")
    }
  }
  const submit = async () => {
    const signal = lifetime.current?.signal
    if (!action || mfa === null || !signal || signal.aborted || lock.current || writeBlocked) return
    if (
      !email.trim() ||
      (mfa && !totp.trim()) ||
      (action.type === "password" && (!currentPassword || !newPassword || !confirmation))
    ) {
      showToast(t("Complete the required fields."), "error")
      return
    }
    if (action.type === "password" && newPassword !== confirmation) {
      showToast(t("The new passwords do not match."), "error")
      return
    }
    lock.current = true
    setBusy("write")
    try {
      if (action.type === "password")
        await changePassword(currentPassword, newPassword, email.trim(), totp.trim(), signal)
      else
        await updateSecurityScene(
          action.scene.sceneCode,
          !action.scene.enabled,
          email.trim(),
          totp.trim(),
          signal,
        )
      if (!signal.aborted) {
        clear()
        showToast(t("Security setting updated."), "success")
        refresh()
      }
    } catch (reason) {
      if (!signal.aborted) {
        showToast(readError(reason), "error")
        setEmail("")
        setTotp("")
        const isClientError =
          reason instanceof ApiError && [400, 401, 403, 404, 422, 429].includes(reason.status)
        if (!isClientError) setWriteBlocked(true)
      }
    } finally {
      lock.current = false
      if (!signal.aborted) setBusy("")
    }
  }
  return (
    <div className="account-content security-tools-page">
      <FloatingToast toast={toast} onDismiss={() => setToast(null)} />
      <SecurityScoreBar score={securityScore} currentPath="/account/security" />
      {restrictionRemainingMs > 0 ? (
        <div className="security-hold-banner" role="status">
          <ShieldAlert size={16} aria-hidden="true" />
          <span>
            {t("Withdrawals are temporarily restricted for 24 hours after a security change.")}{" "}
            <strong className="mono">{formatCountdown(restrictionRemainingMs)}</strong>
          </span>
        </div>
      ) : null}
      {error ? (
        <Panel>
          <StateView kind="error" message={error} retry={refresh} />
        </Panel>
      ) : null}
      {writeBlocked && !action ? (
        <Panel>
          <p role="alert">
            {t("Refresh security settings and check the operation result before continuing.")}
          </p>
          <Button onClick={refresh} tone="outline">
            {t("Refresh and check")}
          </Button>
        </Panel>
      ) : null}
      <LoginVerificationSettings
        onChange={refresh}
        passwordActionDisabled={mfa === null || loading || writeBlocked || Boolean(busy)}
        onChangePassword={() => begin({ type: "password" })}
      />
      <section className="section-block security-scenes-section">
        <div className="security-section-head">
          <h2>{t("Security preferences")}</h2>
        </div>
        {loading && !scenes ? (
          <div className="security-preference-list" aria-busy="true">
            {[0, 1, 2, 3].map((idx) => (
              <Panel className="security-preference-card is-skeleton" key={idx}>
                <span className="security-skeleton-line" />
              </Panel>
            ))}
          </div>
        ) : scenes?.length ? (
          <div className="security-preference-list">
            {scenes.map((scene) => {
              const required = ["WITHDRAWAL", "API_WITHDRAWAL"].includes(scene.sceneCode)
              const visual = sceneVisual(scene.sceneCode)
              return (
                <Panel className="security-preference-card" key={scene.sceneCode}>
                  <div className="security-pref-main">
                    <span className={`sec-icon-badge tone-${visual.tone}`} aria-hidden="true">
                      {visual.icon}
                    </span>
                    <div className="security-pref-meta">
                      <strong>{t(sceneLabel(scene.sceneCode))}</strong>
                      <span
                        className={`sec-status-pill ${required ? "tone-amber" : scene.enabled ? "tone-emerald" : "tone-muted"}`}
                      >
                        {t(required ? "Required" : scene.enabled ? "Enabled" : "Disabled")}
                      </span>
                    </div>
                  </div>
                  {required ? (
                    <span className="sec-required-lock" title={t("Required")}>
                      <Lock size={14} aria-hidden="true" />
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="security-toggle"
                      role="switch"
                      aria-checked={scene.enabled}
                      aria-label={t(sceneLabel(scene.sceneCode))}
                      disabled={mfa === null || writeBlocked || Boolean(busy)}
                      onClick={() => begin({ type: "scene", scene })}
                    >
                      <span />
                    </button>
                  )}
                </Panel>
              )
            })}
          </div>
        ) : null}
      </section>
      {action ? (
        <SecurityActionDialog
          title={
            action.type === "password"
              ? t("Change password")
              : `${t(action.scene.enabled ? "Disable" : "Enable")} · ${t(sceneLabel(action.scene.sceneCode))}`
          }
          onClose={close}
          closeDisabled={Boolean(busy)}
        >
          <fieldset className="security-action-fields" disabled={Boolean(busy)}>
            {action.type === "password" ? (
              <>
                <Field label={t("Current password")}>
                  <input
                    aria-label={t("Current password")}
                    type="password"
                    autoComplete="current-password"
                    placeholder={t("Current password")}
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                  />
                </Field>
                <Field label={t("New password")}>
                  <input
                    aria-label={t("New password")}
                    type="password"
                    autoComplete="new-password"
                    placeholder={t("New password")}
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                  />
                </Field>
                <Field label={t("Confirm new password")}>
                  <input
                    aria-label={t("Confirm new password")}
                    type="password"
                    autoComplete="new-password"
                    placeholder={t("Confirm new password")}
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                </Field>
              </>
            ) : null}
            <VerificationFields
              email={email}
              totp={totp}
              onEmail={setEmail}
              onTotp={setTotp}
              mfaEnabled={mfa === true}
              disabled={Boolean(busy) || writeBlocked}
              sending={busy === "send"}
              onSend={() => void send()}
            />
            {writeBlocked ? (
              <>
                <p>
                  {t("Refresh security settings and check the operation result before continuing.")}
                </p>
                <Button
                  tone="outline"
                  onClick={() => {
                    close()
                    refresh()
                  }}
                >
                  {t("Refresh and check")}
                </Button>
              </>
            ) : (
              <div className="security-dialog-actions">
                <Button tone="outline" disabled={Boolean(busy)} onClick={close}>
                  {t("Cancel")}
                </Button>
                <Button
                  loading={busy === "write"}
                  disabled={Boolean(busy)}
                  onClick={() => void submit()}
                >
                  {t("Confirm")}
                </Button>
              </div>
            )}
          </fieldset>
        </SecurityActionDialog>
      ) : null}
    </div>
  )
}
function sceneLabel(code: string) {
  return (
    (
      {
        WITHDRAWAL: "Withdrawals",
        API_WITHDRAWAL: "API withdrawals",
        WHITELIST: "Withdrawal allowlist",
        TRANSFER: "Product transfers",
        LOGIN: "Login 2FA",
        CHANGE_PASSWORD: "Password changes",
        LARGE_TRANSFER: "Large transfers",
        SECURITY_SETTINGS: "Security settings",
      } as Record<string, string>
    )[code] ?? code
  )
}
function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`
}
function readError(reason: unknown) {
  return reason instanceof Error ? reason.message : t("Request failed. Please try again later.")
}
