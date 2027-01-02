import { useEffect, useRef, useState } from "react"
import { authApi } from "../../api/endpoints"
import { googleApi } from "../../api/google"
import { type AuthSessionPayload, type LoginChallenge, LoginChallengeSchema } from "../../api/types"
import { navigateInApplication } from "../../hooks/useBrowserNavigation"
import { t, useLocale } from "../../i18n"
import { contentLocale } from "../../i18n/locales"
import { saveSession } from "../../state/session"
import { clearInvitation, invitationCode } from "../affiliate/invitation"
import { authDestination } from "./authReturn"
import { loadGoogleIdentity } from "./googleIdentity"
import { LoginVerificationDialog, verificationMessage } from "./LoginVerificationDialog"
import "./GoogleLogin.css"
import { LegalReview } from "../legal/LegalReview"

export function GoogleLogin({
  oneTapOnly = false,
  disabled = false,
  onLogin,
  onBusyChange,
  onError,
  inviteCode,
}: {
  readonly inviteCode?: string
  readonly oneTapOnly?: boolean
  readonly disabled?: boolean
  readonly onLogin?: (result: AuthSessionPayload | LoginChallenge) => void
  readonly onBusyChange?: (busy: boolean) => void
  readonly onError?: (message: string) => void
}) {
  const button = useRef<HTMLDivElement>(null)
  const callbacks = useRef({ disabled, onLogin, onBusyChange, onError, inviteCode })
  callbacks.current = { disabled, onLogin, onBusyChange, onError, inviteCode }
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<"loading" | "ready" | "disabled" | "error">("loading")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [challenge, setChallenge] = useState<LoginChallenge | null>(null)
  const [legalPromptOpen, setLegalPromptOpen] = useState(false)
  const legalDecision = useRef<((accepted: boolean) => void) | null>(null)
  const reviewLegal = () =>
    new Promise<boolean>((resolve) => {
      legalDecision.current = resolve
      setLegalPromptOpen(true)
    })
  const locale = useLocale()

  const accept = (result: AuthSessionPayload | LoginChallenge) => {
    clearInvitation()
    if (callbacks.current.onLogin) return callbacks.current.onLogin(result)
    if ("requiresVerification" in result) {
      setChallenge(LoginChallengeSchema.parse(result))
      return
    }
    saveSession(result)
    navigateInApplication(authDestination(result.requiresEmailVerification, window.location.search))
  }
  const acceptRef = useRef(accept)
  acceptRef.current = accept
  useEffect(() => {
    const controller = new AbortController()
    let timer = 0
    let stopObserving = () => {}
    let pending = false
    let submitted = false
    const report = (error: unknown) => {
      if (controller.signal.aborted) return
      const text = verificationMessage(error)
      setMessage(text)
      callbacks.current.onError?.(text)
      setStatus("error")
    }
    setStatus("loading")
    setMessage("")
    setLegalPromptOpen(false)
    void (async () => {
      const config = await googleApi.config(controller.signal)
      if (controller.signal.aborted) return
      if (!config.enabled) {
        setStatus("disabled")
        return
      }
      const [api, flow] = await Promise.all([
        loadGoogleIdentity(),
        googleApi.challenge(controller.signal),
      ])
      if (controller.signal.aborted) return
      const expires = Date.parse(flow.expiresAt)
      api.initialize({
        client_id: config.webClientId,
        nonce: flow.nonce,
        auto_select: false,
        cancel_on_tap_outside: true,
        itp_support: true,
        callback: ({ credential }) => {
          if (controller.signal.aborted || callbacks.current.disabled || submitted) return
          if (Date.now() >= expires) {
            report(new Error(t("Google sign-in expired. Please retry.")))
            return
          }
          pending = true
          submitted = true
          api.cancel()
          setBusy(true)
          callbacks.current.onBusyChange?.(true)
          let needsVerification = false
          void (async () => {
            if (oneTapOnly && !(await reviewLegal())) return null
            if (controller.signal.aborted) return null
            if (Date.now() >= expires) throw new Error(t("Google sign-in expired. Please retry."))
            return googleApi.login(
              credential,
              flow.nonce,
              controller.signal,
              callbacks.current.inviteCode ?? invitationCode(),
            )
          })()
            .then((result) => {
              if (!controller.signal.aborted && result) {
                needsVerification = "requiresVerification" in result
                setBusy(false)
                callbacks.current.onBusyChange?.(false)
                acceptRef.current(result)
              }
            }, report)
            .finally(() => {
              pending = false
              if (!controller.signal.aborted) {
                setBusy(false)
                if (!needsVerification) setLegalPromptOpen(false)
                callbacks.current.onBusyChange?.(false)
              }
            })
        },
      })
      const render = () => {
        if (!button.current || controller.signal.aborted) return
        button.current.replaceChildren()
        api.renderButton(button.current, {
          theme:
            getComputedStyle(document.documentElement).colorScheme === "dark"
              ? "filled_black"
              : "outline",
          size: "large",
          type: "icon",
          shape: "circle",
          locale: contentLocale(locale).replace("-", "_"),
        })
      }
      render()
      const observer = new MutationObserver(render)
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      })
      const resize = new ResizeObserver(render)
      if (button.current) resize.observe(button.current)
      stopObserving = () => {
        observer.disconnect()
        resize.disconnect()
      }
      setStatus("ready")
      api.prompt()
      timer = window.setTimeout(
        () => {
          api.cancel()
          if (!pending) setStatus("error")
        },
        Math.max(0, expires - Date.now()),
      )
    })().catch((error: unknown) => {
      if (controller.signal.aborted) return
      setMessage(verificationMessage(error))
      setStatus("error")
    })
    return () => {
      controller.abort()
      legalDecision.current?.(false)
      legalDecision.current = null
      window.clearTimeout(timer)
      stopObserving()
      window.google?.accounts.id.cancel()
    }
  }, [attempt, locale])
  useEffect(() => {
    if (disabled || challenge) window.google?.accounts.id.cancel()
  }, [disabled, challenge])

  return (
    <>
      {oneTapOnly && legalPromptOpen && (
        <GoogleLegalDialog
          hidden={challenge !== null}
          onDecision={(accepted) => {
            legalDecision.current?.(accepted)
            legalDecision.current = null
          }}
        />
      )}
      {!oneTapOnly && (
        <div className="google-login" aria-busy={busy}>
          <div
            ref={button}
            className="google-login-icon-host"
            inert={disabled || busy || status !== "ready"}
            hidden={status !== "ready"}
          />
          {status !== "ready" && (
            <button
              type="button"
              className="auth-social-icon-btn"
              disabled={disabled || busy || status === "disabled" || status === "loading"}
              aria-label={t("Continue with Google")}
              title={
                status === "disabled"
                  ? t("Google sign-in is currently unavailable.")
                  : status === "error"
                    ? t("Retry Google sign-in")
                    : t("Continue with Google")
              }
              onClick={status === "error" ? () => setAttempt((value) => value + 1) : undefined}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            </button>
          )}
        </div>
      )}
      {oneTapOnly && message && (
        <div className="google-login-notice" role="alert">
          {t(message)} <a href="/auth/login">{t("Sign in")}</a>
        </div>
      )}
      {challenge && (
        <LoginVerificationDialog
          challenge={challenge}
          onCancel={() => {
            setChallenge(null)
            setLegalPromptOpen(false)
          }}
          onVerify={async (codes) => {
            const session = await authApi.verifyLogin(codes)
            setLegalPromptOpen(false)
            acceptRef.current(session)
          }}
        />
      )}
    </>
  )
}

function GoogleLegalDialog({
  hidden,
  onDecision,
}: {
  readonly hidden: boolean
  readonly onDecision: (accepted: boolean) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [ready, setReady] = useState(false),
    [confirmed, setConfirmed] = useState(false)
  useEffect(() => {
    if (hidden) dialog.current?.close()
    else dialog.current?.showModal()
  }, [hidden])
  return (
    <dialog
      ref={dialog}
      className="standard-dialog legal-update"
      aria-labelledby="google-legal-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!confirmed) onDecision(false)
      }}
    >
      <h2 id="google-legal-title">{t("Continue with Google")}</h2>
      <p>{t("Before continuing with Google, review the current agreements.")}</p>
      <LegalReview disabled={confirmed} onReady={setReady} />
      <div className="button-row">
        <button
          type="button"
          className="button button-outline"
          disabled={confirmed}
          onClick={() => onDecision(false)}
        >
          {t("Cancel")}
        </button>
        <button
          type="button"
          className="button button-primary"
          disabled={!ready || confirmed}
          onClick={() => {
            setConfirmed(true)
            onDecision(true)
          }}
        >
          {confirmed ? t("Signing in with Google…") : t("Agree and continue")}
        </button>
      </div>
    </dialog>
  )
}
