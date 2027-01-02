import QRCode from "qrcode"
import "./LoginVerificationSettings.css"
import { Fingerprint, KeyRound, Mail, ShieldAlert, Smartphone } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { authApi } from "../../api/endpoints"
import type { LoginChallenge } from "../../api/types"
import { FloatingToast, type FloatingToastData } from "../../components/ui/FloatingToast"
import { Button, Field, Panel } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { LoginVerificationDialog, verificationMessage } from "../auth/LoginVerificationDialog"
import { SecurityActionDialog } from "./SecurityActionDialog"

type Method = "EMAIL" | "PHONE" | "TOTP"
type Setting = { type: Method; bound: boolean; enabled: boolean; destination: string | null }
export function LoginVerificationSettings({
  onChange,
  onChangePassword,
  passwordActionDisabled = false,
}: {
  readonly onChange: () => void
  readonly onChangePassword?: () => void
  readonly passwordActionDisabled?: boolean
}) {
  const [settings, setSettings] = useState<Setting[]>([])
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  const [primary, setPrimary] = useState<Awaited<
    ReturnType<typeof authApi.primaryAuthentication>
  > | null>(null)
  const alive = useRef(true)
  const [editing, setEditing] = useState<{
    method: Method
    enabled: boolean
    changeBinding: boolean
  } | null>(null)
  const [password, setPassword] = useState("")
  const [passwordVerified, setPasswordVerified] = useState(false)
  const [codes, setCodes] = useState<Partial<Record<Method, string>>>({})
  const [cooldown, setCooldown] = useState(0)
  const [destination, setDestination] = useState("")
  const [challenge, setChallenge] = useState<LoginChallenge | null>(null)
  const [enrollment, setEnrollment] = useState<{ secret: string; qr: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<FloatingToastData | null>(null)
  const showToast = (message: string, tone: FloatingToastData["tone"] = "error") => {
    setToast({ id: Date.now(), message, tone })
  }
  useEffect(() => {
    alive.current = true
    let current = true
    void Promise.all([authApi.loginMethods(), authApi.primaryAuthentication()])
      .then(([methods, context]) => {
        if (!current) return
        setSettings(methods)
        setPrimary(context)
        setSettingsLoaded(true)
      })
      .catch((reason) => {
        if (current) showToast(verificationMessage(reason), "error")
      })
    return () => {
      current = false
      alive.current = false
    }
  }, [])
  const selectedSetting = settings.find((setting) => setting.type === editing?.method)
  const stagedEmail =
    editing?.method === "EMAIL" &&
    editing.enabled &&
    selectedSetting?.bound &&
    !editing.changeBinding
  const verificationMethods = challenge?.methods ?? [
    { type: "EMAIL" as const, destination: selectedSetting?.destination ?? null },
  ]
  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])
  const close = () => {
    setEnrollment(null)
    setChallenge(null)
    setEditing(null)
    setPassword("")
    setDestination("")
    setPasswordVerified(false)
    setCodes({})
    setCooldown(0)
  }
  const beginEdit = (setting: Setting, changeBinding = false) => {
    close()
    setBusy(true)
    void authApi
      .primaryAuthentication()
      .then((context) => {
        if (!alive.current) return
        setPrimary(context)
        if (context.reauthenticationRequired) {
          showToast(t("Sign in again before changing security settings."), "error")
          return
        }
        setEditing({
          method: setting.type,
          enabled: changeBinding || !setting.enabled,
          changeBinding,
        })
      })
      .catch((reason) => {
        if (alive.current) showToast(verificationMessage(reason), "error")
      })
      .finally(() => {
        if (alive.current) setBusy(false)
      })
  }
  const renderSetting = (setting: Setting) => {
    const title = methodTitle(setting.type)
    const tone = setting.type === "EMAIL" ? "sky" : setting.type === "PHONE" ? "emerald" : "violet"
    return (
      <Panel key={setting.type} className="login-method-card">
        <div className="login-method-top">
          <span className={`sec-icon-badge tone-${tone}`} aria-hidden="true">
            {setting.type === "EMAIL" ? (
              <Mail size={18} />
            ) : setting.type === "PHONE" ? (
              <Smartphone size={18} />
            ) : (
              <Fingerprint size={18} />
            )}
          </span>
          <div className="login-method-info">
            <h3>{t(title)}</h3>
            <div className="login-method-badges">
              <span className={`sec-status-pill ${setting.bound ? "tone-emerald" : "tone-muted"}`}>
                {setting.bound ? (setting.destination ?? t("Bound")) : t("Not bound")}
              </span>
              <span
                className={`sec-status-pill ${setting.enabled ? "tone-emerald" : "tone-muted"}`}
              >
                {t(setting.enabled ? "Enabled" : "Disabled")}
              </span>
            </div>
          </div>
        </div>
        <div className="login-method-actions">
          <Button tone="outline" disabled={busy} onClick={() => beginEdit(setting)}>
            {t(setting.enabled ? "Disable" : setting.bound ? "Enable" : "Bind")}
          </Button>
          {setting.type !== "TOTP" && setting.bound ? (
            <Button tone="ghost" disabled={busy} onClick={() => beginEdit(setting, true)}>
              {t("Change binding")}
            </Button>
          ) : null}
        </div>
      </Panel>
    )
  }
  return (
    <section className="section-block security-methods-section">
      <div className="security-section-head">
        <h2>{t("Authentication methods")}</h2>
      </div>
      <FloatingToast toast={toast} onDismiss={() => setToast(null)} />
      {primary?.reauthenticationRequired ? (
        <a className="route-link" href="/auth/login">
          {t("Sign in again")}
        </a>
      ) : null}
      <div className="security-grid">
        {settings.filter((setting) => setting.type === "EMAIL").map(renderSetting)}
        {settingsLoaded && primary?.passwordRequired && onChangePassword ? (
          <Panel className="login-method-card">
            <div className="login-method-top">
              <span className="sec-icon-badge tone-amber" aria-hidden="true">
                <KeyRound size={18} />
              </span>
              <div className="login-method-info">
                <h3>{t("Login Password")}</h3>
                <div className="login-method-badges">
                  <span className="sec-status-pill tone-emerald">{t("Configured")}</span>
                </div>
              </div>
            </div>
            <div className="login-method-actions">
              <Button tone="outline" disabled={passwordActionDisabled} onClick={onChangePassword}>
                {t("Change password")}
              </Button>
            </div>
          </Panel>
        ) : null}
        {settings.filter((setting) => setting.type !== "EMAIL").map(renderSetting)}
      </div>
      {editing && (!challenge || stagedEmail) ? (
        <SecurityActionDialog
          title={t(
            editing.method === "EMAIL"
              ? "Email login verification"
              : editing.method === "PHONE"
                ? "SMS login verification"
                : "Google Authenticator",
          )}
          onClose={() => {
            if (!busy) close()
          }}
        >
          <div className="security-modal-hold-tip">
            <ShieldAlert size={14} aria-hidden="true" />
            <span>{t("Changing a security method disables withdrawals for 24 hours.")}</span>
          </div>
          {challenge?.simulated ? (
            <p className="verification-simulation-hint" role="status">
              {t("Test environment: use 123456 for email or SMS verification.")}
            </p>
          ) : null}
          {stagedEmail && passwordVerified ? (
            <form
              className="security-modal-form"
              onSubmit={(event) => {
                event.preventDefault()
                if (!challenge || busy) return
                setBusy(true)
                void authApi
                  .confirmLoginMethod(
                    editing.method,
                    {
                      challengeToken: challenge.challengeToken,
                      emailCode: codes.EMAIL,
                      phoneCode: codes.PHONE,
                      totpCode: codes.TOTP,
                    },
                    password,
                  )
                  .then(async () => {
                    setSettings(await authApi.loginMethods())
                    close()
                    showToast(t("Security setting updated."), "success")
                    onChange()
                  })
                  .catch((reason) => showToast(verificationMessage(reason), "error"))
                  .finally(() => setBusy(false))
              }}
            >
              {verificationMethods.map((method) => (
                <Field
                  key={method.type}
                  label={t(
                    method.type === "EMAIL"
                      ? "Email verification code"
                      : method.type === "PHONE"
                        ? "SMS verification code"
                        : "Google Authenticator code",
                  )}
                >
                  {method.destination ? (
                    <small className="security-modal-dest">{method.destination}</small>
                  ) : null}
                  <div className="login-method-code-row">
                    <input
                      aria-label={t(
                        method.type === "EMAIL"
                          ? "Email verification code"
                          : method.type === "PHONE"
                            ? "SMS verification code"
                            : "Google Authenticator code",
                      )}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      minLength={6}
                      maxLength={6}
                      required
                      disabled={busy}
                      value={codes[method.type] ?? ""}
                      onChange={(event) =>
                        setCodes({ ...codes, [method.type]: event.target.value.replace(/\D/g, "") })
                      }
                    />
                    {method.type === "EMAIL" ? (
                      <Button
                        tone="outline"
                        disabled={busy || cooldown > 0}
                        onClick={() => {
                          setBusy(true)
                          void authApi
                            .bindLoginMethod("EMAIL", password, "", true)
                            .then((result) => {
                              setChallenge(result.challenge)
                              setCodes({})
                              setCooldown(60)
                              showToast(t("Verification code sent. Check your email."), "info")
                            })
                            .catch((reason) => showToast(verificationMessage(reason), "error"))
                            .finally(() => setBusy(false))
                        }}
                      >
                        {cooldown > 0 ? `${cooldown}s` : t(challenge ? "Resend code" : "Send code")}
                      </Button>
                    ) : null}
                  </div>
                </Field>
              ))}
              <div className="security-dialog-actions">
                <Button tone="outline" disabled={busy} onClick={close}>
                  {t("Cancel")}
                </Button>
                <Button
                  type="submit"
                  loading={busy}
                  disabled={
                    !challenge ||
                    verificationMethods.some((method) => !/^\d{6}$/.test(codes[method.type] ?? ""))
                  }
                >
                  {t("Confirm")}
                </Button>
              </div>
            </form>
          ) : (
            <div className="security-modal-form">
              {primary?.passwordRequired ? (
                <Field label={t("Login Password")}>
                  <input
                    type="password"
                    autoComplete="current-password"
                    placeholder={t("Enter your login password")}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </Field>
              ) : null}
              {editing.enabled &&
              editing.method !== "TOTP" &&
              (editing.changeBinding || !selectedSetting?.bound) ? (
                <Field label={t(editing.method === "EMAIL" ? "Email" : "Phone")}>
                  <input
                    type={editing.method === "EMAIL" ? "email" : "tel"}
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    required
                  />
                </Field>
              ) : null}
              <div className="security-dialog-actions">
                <Button tone="outline" disabled={busy} onClick={close}>
                  {t("Cancel")}
                </Button>
                <Button
                  loading={busy}
                  disabled={
                    (primary?.passwordRequired && !password) ||
                    (editing.enabled &&
                      editing.method !== "TOTP" &&
                      (editing.changeBinding || !selectedSetting?.bound) &&
                      !destination.trim())
                  }
                  onClick={() => {
                    setBusy(true)
                    if (stagedEmail) {
                      void authApi
                        .verifyLoginMethodPassword(editing.method, password)
                        .then(() => setPasswordVerified(true))
                        .catch((reason) => showToast(verificationMessage(reason), "error"))
                        .finally(() => setBusy(false))
                      return
                    }
                    void authApi
                      .bindLoginMethod(editing.method, password, destination, editing.enabled)
                      .then(async (result) => {
                        if (result.secret && result.provisioningUri)
                          setEnrollment({
                            secret: result.secret,
                            qr: await QRCode.toDataURL(result.provisioningUri),
                          })
                        setChallenge(result.challenge)
                      })
                      .catch((reason) => showToast(verificationMessage(reason), "error"))
                      .finally(() => setBusy(false))
                  }}
                >
                  {t(
                    stagedEmail || editing.method === "TOTP"
                      ? "Continue"
                      : "Send verification code",
                  )}
                </Button>
              </div>
            </div>
          )}
        </SecurityActionDialog>
      ) : null}
      {challenge && editing && !stagedEmail ? (
        <LoginVerificationDialog
          key={challenge.challengeToken}
          challenge={challenge}
          enrollment={enrollment}
          {...(editing.method === "TOTP" && editing.enabled
            ? {
                onResend: async (challengeToken: string) => {
                  setChallenge(await authApi.resendLoginMethodCode("TOTP", challengeToken))
                },
              }
            : {})}
          onCancel={close}
          onVerify={async (codes) => {
            await authApi.confirmLoginMethod(editing.method, codes, password)
            setSettings(await authApi.loginMethods())
            close()
            onChange()
          }}
        />
      ) : null}
    </section>
  )
}

function methodTitle(method: Method): string {
  if (method === "EMAIL") return "Email login verification"
  if (method === "PHONE") return "SMS login verification"
  return "Google Authenticator"
}
