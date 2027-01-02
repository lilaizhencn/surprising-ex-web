import { X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { telegramApi, waitForTelegramLogin } from "../../api/telegram"
import type { AuthSessionPayload, LoginChallenge } from "../../api/types"
import { t } from "../../i18n"

export function TelegramLoginButton({
  onLogin,
  onError,
  disabled,
  onBusyChange,
}: {
  readonly onLogin: (result: AuthSessionPayload | LoginChallenge) => void
  readonly onError: (message: string) => void
  readonly disabled: boolean
  readonly onBusyChange: (busy: boolean) => void
}) {
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  const popup = useRef<Window | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    void telegramApi.config(controller.signal).then(
      (config) => setEnabled(config.enabled),
      () => {},
    )
    return () => {
      controller.abort()
      active.current?.abort()
      popup.current?.close()
    }
  }, [])

  const login = async () => {
    const controller = new AbortController()
    active.current = controller
    // Open synchronously from the gesture so browser popup protection permits it.
    const windowRef = window.open(
      "about:blank",
      "surprising-telegram",
      "popup,width=520,height=720",
    )
    if (!windowRef) {
      onError(t("Allow popups to sign in with Telegram."))
      return
    }
    popup.current = windowRef
    windowRef.opener = null
    setBusy(true)
    onBusyChange(true)
    try {
      const flow = await telegramApi.start(controller.signal)
      windowRef.location.replace(flow.authorizationUrl)
      const result = await waitForTelegramLogin(flow, controller.signal)
      if (!controller.signal.aborted) onLogin(result)
    } catch (error) {
      if (!controller.signal.aborted)
        onError(error instanceof Error ? t(error.message) : t("Telegram sign-in failed."))
    } finally {
      windowRef.close()
      if (!controller.signal.aborted) {
        setBusy(false)
        onBusyChange(false)
      }
    }
  }

  return busy ? (
    <button
      type="button"
      className="auth-social-icon-btn is-busy"
      aria-label={t("Cancel Telegram sign-in")}
      title={t("Cancel Telegram sign-in")}
      onClick={() => {
        active.current?.abort()
        popup.current?.close()
        setBusy(false)
        onBusyChange(false)
      }}
    >
      <X size={18} aria-hidden="true" />
    </button>
  ) : (
    <button
      type="button"
      className="auth-social-icon-btn"
      disabled={disabled || !enabled}
      aria-label={t("Continue with Telegram")}
      title={!enabled ? t("Telegram login is not configured.") : t("Continue with Telegram")}
      onClick={() => void login()}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path
          fill="#26A5E4"
          d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"
        />
      </svg>
    </button>
  )
}
