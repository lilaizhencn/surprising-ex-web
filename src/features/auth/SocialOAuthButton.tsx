import { X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { type SocialLoginProvider, socialAuthApi, waitForSocialLogin } from "../../api/socialAuth"
import type { AuthSessionPayload, LoginChallenge } from "../../api/types"
import { t } from "../../i18n"

export function SocialOAuthButton({
  provider,
  enabled,
  inviteCode,
  disabled,
  onLogin,
  onError,
  onBusyChange,
}: {
  readonly provider: SocialLoginProvider
  readonly enabled: boolean
  readonly inviteCode?: string
  readonly disabled: boolean
  readonly onLogin: (result: AuthSessionPayload | LoginChallenge) => void
  readonly onError: (message: string) => void
  readonly onBusyChange: (busy: boolean) => void
}) {
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  const popup = useRef<Window | null>(null)
  const label = provider === "x" ? "X" : "Instagram"

  useEffect(
    () => () => {
      active.current?.abort()
      popup.current?.close()
    },
    [],
  )

  const handleClick = async () => {
    if (!enabled) {
      onError(
        t(
          provider === "x"
            ? "X login is not configured yet."
            : "Instagram login is not configured yet.",
        ),
      )
      return
    }
    const controller = new AbortController()
    active.current = controller
    const windowRef = window.open(
      "about:blank",
      `surprising-${provider}`,
      "popup,width=520,height=720",
    )
    if (!windowRef) {
      onError(t("Allow popups to continue."))
      return
    }
    popup.current = windowRef
    windowRef.opener = null
    setBusy(true)
    onBusyChange(true)
    try {
      const flow = await socialAuthApi.start(provider, inviteCode, controller.signal)
      windowRef.location.replace(flow.authorizationUrl)
      const result = await waitForSocialLogin(provider, flow, controller.signal)
      if (!controller.signal.aborted) onLogin(result)
    } catch (error) {
      if (!controller.signal.aborted) {
        onError(error instanceof Error ? t(error.message) : t("Sign-in failed."))
      }
    } finally {
      windowRef.close()
      if (!controller.signal.aborted) {
        setBusy(false)
        onBusyChange(false)
      }
    }
  }

  if (busy) {
    return (
      <button
        type="button"
        className="auth-social-icon-btn is-busy"
        aria-label={t("Cancel")}
        title={t("Cancel")}
        onClick={() => {
          active.current?.abort()
          popup.current?.close()
          setBusy(false)
          onBusyChange(false)
        }}
      >
        <X size={18} aria-hidden="true" />
      </button>
    )
  }

  return (
    <button
      type="button"
      className="auth-social-icon-btn"
      disabled={disabled}
      aria-label={label}
      title={
        enabled
          ? label
          : t(
              provider === "x"
                ? "X login is not configured yet."
                : "Instagram login is not configured yet.",
            )
      }
      onClick={() => void handleClick()}
    >
      {provider === "x" ? (
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            fill="currentColor"
            d="M18.2 3h3.3l-7.2 8.2L22.8 21h-6.6l-5.2-6.8L5 21H1.7l7.7-8.8L1.2 3H8l4.7 6.2L18.2 3zm-1.2 16.2h1.8L7.1 4.7H5.2l11.8 14.5z"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <defs>
            <linearGradient id="auth-ig-grad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FD5949" />
              <stop offset="50%" stopColor="#D6249F" />
              <stop offset="100%" stopColor="#285AEB" />
            </linearGradient>
          </defs>
          <rect
            x="2.5"
            y="2.5"
            width="19"
            height="19"
            rx="5.5"
            fill="none"
            stroke="url(#auth-ig-grad)"
            strokeWidth="2"
          />
          <circle cx="12" cy="12" r="4.2" fill="none" stroke="url(#auth-ig-grad)" strokeWidth="2" />
          <circle cx="17.5" cy="6.6" r="1.2" fill="url(#auth-ig-grad)" />
        </svg>
      )}
    </button>
  )
}
