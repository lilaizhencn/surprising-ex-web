import { ArrowRight, Eye, EyeOff, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { type AffiliateInvitation, affiliateApi } from "../../api/affiliate"
import { ApiError } from "../../api/client"
import { authApi } from "../../api/endpoints"
import {
  type AccountFrozenInfo,
  extractAccountFrozen,
  formatAccountFrozenMessage,
  formatFrozenUntil,
} from "../../api/errors"
import { type LoginChallenge, LoginChallengeSchema } from "../../api/types"
import { Button, Field } from "../../components/ui/Primitives"
import { navigateInApplication } from "../../hooks/useBrowserNavigation"
import { t, tf } from "../../i18n"
import { saveSession } from "../../state/session"
import { clearInvitation, invitationCode } from "../affiliate/invitation"
import { LegalReview } from "../legal/LegalReview"
import { authDestination, authReturnPath } from "./authReturn"
import { GoogleLogin } from "./GoogleLogin"
import { LoginVerificationDialog, verificationMessage } from "./LoginVerificationDialog"
import { TelegramLoginButton } from "./TelegramLoginButton"

type AuthMode = "login" | "register" | "forgot" | "reset" | "verify"

export function AuthPage({ mode }: { readonly mode: AuthMode }) {
  const returnQuery =
    authReturnPath(window.location.search) === "/assets"
      ? ""
      : `?redirect=${encodeURIComponent(authReturnPath(window.location.search))}`
  const [inviteCode, setInviteCode] = useState(invitationCode)
  const [invitePreview, setInvitePreview] = useState<AffiliateInvitation | null>(null)
  const [inviteError, setInviteError] = useState("")
  const [email, setEmail] = useState(() => {
    if (mode === "login") return "testuser@aetern.exchange"
    if (mode !== "register") return ""
    const initial: unknown =
      window.history.state?.registrationEmail ??
      new URLSearchParams(window.location.search).get("email")
    return typeof initial === "string" ? initial.trim() : ""
  })
  const [phone, setPhone] = useState("")
  const [password, setPassword] = useState(() => (mode === "login" ? "Test@123456" : ""))
  const [code, setCode] = useState("")
  const [challenge, setChallenge] = useState<LoginChallenge | null>(null)
  const [contactMode, setContactMode] = useState<"email" | "phone">("email")
  const identifier = contactMode === "phone" ? phone : email
  const setIdentifier = contactMode === "phone" ? setPhone : setEmail
  const [showPassword, setShowPassword] = useState(false)
  const [message, setMessage] = useState("")
  const [loading, setLoading] = useState(false)
  const [credentialsRejected, setCredentialsRejected] = useState(false)
  const [frozenInfo, setFrozenInfo] = useState<AccountFrozenInfo | null>(null)
  const [legalReady, setLegalReady] = useState(false)
  const [messagePaused, setMessagePaused] = useState(false)
  const loginErrorDialog = useRef<HTMLDialogElement>(null)
  const messagePopover = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const dialog = loginErrorDialog.current
    if (!dialog) return
    if (credentialsRejected || frozenInfo) {
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [credentialsRejected, frozenInfo])
  useEffect(() => {
    const popover = messagePopover.current
    if (!message || !popover) {
      setMessagePaused(false)
      return
    }
    if (typeof popover.showPopover === "function" && !popover.matches(":popover-open")) {
      try {
        popover.showPopover()
      } catch {
        // Fallback to fixed positioning when top-layer popover cannot open.
      }
    }
    return () => {
      if (typeof popover.hidePopover === "function" && popover.matches(":popover-open")) {
        try {
          popover.hidePopover()
        } catch {
          // Ignore if already disconnected.
        }
      }
    }
  }, [message])
  useEffect(() => {
    if (!message || messagePaused) return
    const timer = window.setTimeout(() => {
      const popover = messagePopover.current
      if (popover?.contains(document.activeElement)) return
      setMessage("")
    }, 4000)
    return () => window.clearTimeout(timer)
  }, [message, messagePaused])
  useEffect(() => {
    if (mode !== "register" || !inviteCode.trim()) {
      setInvitePreview(null)
      setInviteError("")
      return
    }
    const controller = new AbortController()
    setInvitePreview(null)
    setInviteError("")
    void affiliateApi
      .preview(inviteCode.trim(), controller.signal)
      .then(setInvitePreview)
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setInviteError(error instanceof Error ? error.message : "邀请码验证失败")
      })
    return () => controller.abort()
  }, [mode, inviteCode])
  const submitting = useRef(false)
  const submit = async () => {
    if (submitting.current || loading) return
    setMessage("")
    if ((mode === "login" || mode === "register") && !legalReady) {
      setMessage("Please review and acknowledge the agreements before continuing.")
      return
    }
    const passwordRequired = mode === "login" || mode === "register" || mode === "reset"
    if (!identifier || (passwordRequired && !password)) {
      setMessage("Please complete the required fields.")
      return
    }
    if ((mode === "reset" || mode === "verify") && !code) {
      setMessage("Enter the verification code.")
      return
    }
    submitting.current = true
    setLoading(true)
    try {
      if (mode === "login") {
        const session = await authApi.login(identifier, password)
        setPassword("")
        if ("requiresVerification" in session && session.requiresVerification) {
          setChallenge(LoginChallengeSchema.parse(session))
          return
        }
        if (!("user" in session)) return
        saveSession(session)
        navigateInApplication(
          authDestination(session.requiresEmailVerification, window.location.search),
        )
      } else if (mode === "register") {
        if (inviteCode.trim()) {
          const invitation = await affiliateApi.preview(inviteCode.trim())
          if (invitation.cooperation) {
            setInviteError("此邀请码不能用于普通注册，请清空后注册。")
            return
          }
        }
        const session = await authApi.register(identifier, password, contactMode, inviteCode)
        clearInvitation()
        saveSession(session)
        navigateInApplication(
          authDestination(session.requiresEmailVerification, window.location.search),
        )
      } else if (mode === "forgot") {
        await authApi.forgotPassword(identifier)
        setMessage("If the account exists, recovery instructions have been sent.")
      } else if (mode === "reset") {
        await authApi.resetPassword(identifier, code, password)
        setMessage("Password reset accepted. You can sign in now.")
      } else {
        await authApi.verifyEmail(identifier, code)
        setMessage("Email verified. Your account is ready.")
        navigateInApplication(authReturnPath(window.location.search))
      }
    } catch (reason: unknown) {
      if (mode === "login" && reason instanceof ApiError && reason.status === 401) {
        setCredentialsRejected(true)
      } else if (mode === "login" && reason instanceof ApiError && reason.status === 403) {
        const frozen = extractAccountFrozen(reason.payload)
        if (frozen) {
          setFrozenInfo(frozen)
          setMessage(formatAccountFrozenMessage(frozen))
        } else {
          setMessage(t("This account cannot sign in right now. Please contact support."))
        }
      } else {
        setMessage(verificationMessage(reason))
      }
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }
  const title =
    mode === "login"
      ? "Log In"
      : mode === "register"
        ? "Create Account"
        : mode === "forgot"
          ? "Recover your account"
          : mode === "reset"
            ? "Reset Password"
            : "Verify Email"
  return (
    <div className="auth-page">
      {challenge ? (
        <LoginVerificationDialog
          key={challenge.challengeToken}
          challenge={challenge}
          onCancel={() => setChallenge(null)}
          onVerify={async (codes) => {
            const session = await authApi.verifyLogin(codes)
            saveSession(session)
            navigateInApplication(
              authDestination(session.requiresEmailVerification, window.location.search),
            )
          }}
        />
      ) : null}
      <dialog
        ref={loginErrorDialog}
        className="standard-dialog auth-error-dialog"
        aria-labelledby="login-error-title"
        aria-describedby="login-error-description"
        onClose={() => {
          setCredentialsRejected(false)
          setFrozenInfo(null)
        }}
      >
        <h2 id="login-error-title">{frozenInfo ? t("Account suspended") : t("Sign-in failed")}</h2>
        {frozenInfo ? (
          <div id="login-error-description" className="auth-frozen-details">
            <p>
              <strong>{t("Reason")}: </strong>
              {frozenInfo.reason ?? t("Account suspended by administrator")}
            </p>
            <p>
              <strong>{t("Until")}: </strong>
              {formatFrozenUntil(frozenInfo.frozenUntil)}
            </p>
          </div>
        ) : (
          <p id="login-error-description">{t("Incorrect username or password.")}</p>
        )}
        <Button
          autoFocus
          onClick={() => {
            setCredentialsRejected(false)
            setFrozenInfo(null)
          }}
        >
          {t("Confirm")}
        </Button>
      </dialog>
      <div className="auth-art" aria-hidden="true">
        <div className="art-band art-blue" />
        <div className="art-band art-red" />
      </div>
      <main className="auth-card">
        <div className="auth-header">
          <a className="auth-brand auth-platform-logo" href="/" aria-label="AETERN">
            <span className="auth-logo-mark" aria-hidden="true" />
            <span className="sr-only">AETERN</span>
          </a>
          <h1>{t(title)}</h1>
        </div>
        <form
          className="auth-form"
          onFocusCapture={() => window.google?.accounts.id.cancel()}
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          {mode === "register" ? (
            <fieldset className="segment-control">
              <legend className="sr-only">{t("Registration contact method")}</legend>
              <button
                type="button"
                className={contactMode === "email" ? "active" : ""}
                onClick={() => setContactMode("email")}
              >
                {" "}
                {t("Email")}{" "}
              </button>
              <button
                type="button"
                className={contactMode === "phone" ? "active" : ""}
                onClick={() => setContactMode("phone")}
              >
                {" "}
                {t("Phone")}{" "}
              </button>
            </fieldset>
          ) : null}
          <Field
            label={
              mode === "register" || mode === "forgot" || mode === "reset" || mode === "verify"
                ? mode === "register" && contactMode === "phone"
                  ? t("Phone")
                  : t("Email")
                : t("Email or phone")
            }
          >
            <input
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder={
                mode === "login"
                  ? t("Enter your email or phone")
                  : mode === "register" && contactMode === "phone"
                    ? "+65 8123 4567"
                    : "name@example.com"
              }
              aria-label={t("Email or phone")}
              autoComplete="username"
            />
          </Field>
          {mode === "reset" || mode === "verify" ? (
            <Field label={t("Verification code")}>
              <input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                inputMode="numeric"
                placeholder={t("Enter code")}
                aria-label={t("Verification code")}
              />
            </Field>
          ) : null}
          {mode !== "forgot" && mode !== "verify" ? (
            <div className="auth-password-field">
              <div className="auth-field-head">
                <label className="field-label" htmlFor="auth-password-input">
                  {t("Password")}
                </label>
                {mode === "login" ? (
                  <a className="auth-forgot-link" href={`/auth/forgot-password${returnQuery}`}>
                    {t("Forgot password?")}
                  </a>
                ) : null}
              </div>
              <div className="password-input">
                <input
                  id="auth-password-input"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={t("Enter your password")}
                  aria-label={t("Password")}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={t(showPassword ? "Hide password" : "Show password")}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          ) : null}
          {mode === "register" && (
            <Field label={t("邀请码（选填）")} error={inviteError}>
              <input
                aria-label={t("邀请码（选填）")}
                value={inviteCode}
                maxLength={64}
                placeholder={t("邀请码（选填）")}
                onChange={(event) => setInviteCode(event.target.value)}
              />
              {invitePreview && (
                <p className="auth-invite-note">
                  {invitePreview.cooperation
                    ? t("此邀请码不能用于普通注册，请清空后注册。")
                    : tf("邀请人 UID {p0}", {
                        p0: invitePreview.inviterId,
                      })}
                </p>
              )}
            </Field>
          )}
          {message ? (
            <div
              ref={messagePopover}
              className="form-message auth-toast"
              role="alert"
              popover="manual"
              onMouseEnter={() => setMessagePaused(true)}
              onMouseLeave={() => setMessagePaused(false)}
              onFocus={() => setMessagePaused(true)}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setMessagePaused(false)
                }
              }}
            >
              <span>{t(message)}</span>
              <button
                type="button"
                className="auth-toast-close"
                aria-label={t("Close")}
                onClick={() => setMessage("")}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          ) : null}
          {(mode === "login" || mode === "register") && (
            <LegalReview disabled={loading} onReady={setLegalReady} />
          )}
          <Button
            type="submit"
            loading={loading}
            disabled={(mode === "login" || mode === "register") && !legalReady}
          >
            {mode === "login"
              ? t("Log In")
              : mode === "register"
                ? t("Create Account")
                : mode === "forgot"
                  ? t("Send Recovery")
                  : mode === "reset"
                    ? t("Reset Password")
                    : t("Verify Email")}{" "}
            <ArrowRight size={16} />
          </Button>
          {(mode === "login" || mode === "register") && !challenge ? (
            <div className="auth-social-section">
              <div className="auth-divider" aria-hidden="true">
                <span />
              </div>
              <div className="auth-social-stack">
                <GoogleLogin
                  inviteCode={inviteCode}
                  disabled={loading || !legalReady}
                  onBusyChange={setLoading}
                  onError={setMessage}
                  onLogin={(result) => {
                    setPassword("")
                    if ("requiresVerification" in result && result.requiresVerification) {
                      setChallenge(LoginChallengeSchema.parse(result))
                      return
                    }
                    if (!("user" in result)) return
                    saveSession(result)
                    navigateInApplication(
                      authDestination(result.requiresEmailVerification, window.location.search),
                    )
                  }}
                />
                <TelegramLoginButton
                  disabled={loading || !legalReady}
                  onBusyChange={setLoading}
                  onError={setMessage}
                  onLogin={(result) => {
                    setPassword("")
                    if ("requiresVerification" in result && result.requiresVerification) {
                      setChallenge(LoginChallengeSchema.parse(result))
                      return
                    }
                    if (!("user" in result)) return
                    saveSession(result)
                    navigateInApplication(
                      authDestination(result.requiresEmailVerification, window.location.search),
                    )
                  }}
                />
              </div>
            </div>
          ) : null}
          {mode === "verify" ? (
            <Button
              tone="outline"
              disabled={loading}
              onClick={() => {
                setLoading(true)
                void authApi
                  .resendEmailVerification()
                  .then(
                    () => setMessage("A new verification code has been issued."),
                    (reason: unknown) =>
                      setMessage(
                        reason instanceof Error ? reason.message : "Unable to resend code.",
                      ),
                  )
                  .finally(() => setLoading(false))
              }}
            >
              {" "}
              {t("Resend code")}{" "}
            </Button>
          ) : null}
        </form>
        <div className="auth-links">
          {mode === "login" ? (
            <span>
              {t("Don't have an account?")}{" "}
              <a href={`/auth/register${returnQuery}`}>{t("Create Account")}</a>
            </span>
          ) : mode === "forgot" ? (
            <>
              <a href={`/auth/reset-password${returnQuery}`}>{t("Reset Password")}</a>
              <a href={`/auth/login${returnQuery}`}>{t("Back to login")}</a>
            </>
          ) : (
            <a href={`/auth/login${returnQuery}`}>{t("Back to login")}</a>
          )}
        </div>
      </main>
    </div>
  )
}
