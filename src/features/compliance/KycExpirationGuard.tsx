import { AlertTriangle, ArrowRight, ShieldAlert } from "lucide-react"
import { useEffect, useState } from "react"
import { loadKyc } from "../../api/endpoints"
import type { AuthSession } from "../../api/types"
import { Button, Panel } from "../../components/ui/Primitives"
import { StandardDialog } from "../../components/ui/StandardDialog"
import { navigateInApplication } from "../../hooks/useBrowserNavigation"
import { t } from "../../i18n"
import "./KycExpirationGuard.css"

export interface KycExpirationState {
  readonly loading: boolean
  readonly status: string
  readonly expired: boolean
  readonly expiresAt: string | null
}

function formatExpiry(value: string | null): string {
  if (!value) return ""
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function useKycExpirationStatus(session: AuthSession | null): KycExpirationState {
  const [profile, setProfile] = useState<{
    userId: string
    status: string
    expiresAt: string | null
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const [now, setNow] = useState(Date.now)
  const userId = session ? String(session.user.userId) : ""

  useEffect(() => {
    if (!userId) {
      setProfile(null)
      setLoading(false)
      return
    }
    const abort = new AbortController()
    setLoading(true)
    void loadKyc(abort.signal)
      .then((value) => {
        if (abort.signal.aborted) return
        setProfile({
          userId,
          status: value?.status ?? "UNVERIFIED",
          expiresAt: value?.expiresAt ?? null,
        })
        setNow(Date.now())
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setProfile({ userId, status: "UNKNOWN", expiresAt: null })
        }
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false)
      })
    return () => abort.abort()
  }, [userId])

  const active = profile?.userId === userId ? profile : null
  const expiryMs = active?.expiresAt ? Date.parse(active.expiresAt) : null
  useEffect(() => {
    if (active?.status !== "VERIFIED" || expiryMs === null || expiryMs <= now) return
    const delay = Math.min(expiryMs - now + 250, 2_147_483_647)
    const timer = window.setTimeout(() => setNow(Date.now()), delay)
    return () => window.clearTimeout(timer)
  }, [active, expiryMs, now])

  const status = active?.status ?? "UNVERIFIED"
  const expired =
    status === "EXPIRED" ||
    (status === "VERIFIED" && expiryMs !== null && Number.isFinite(expiryMs) && expiryMs <= now)
  return {
    loading: Boolean(userId) && (loading || !active),
    status,
    expired,
    expiresAt: active?.expiresAt ?? null,
  }
}

export function KycExpirationGuard({ session }: { readonly session: AuthSession | null }) {
  const kyc = useKycExpirationStatus(session)
  const pathname = typeof window !== "undefined" ? window.location.pathname : ""
  const onKycPage = pathname.startsWith("/account/kyc") || pathname.startsWith("/compliance")
  const userId = session ? String(session.user.userId) : ""
  const dismissKey = userId ? `surprising.kyc-expired-modal-dismissed:${userId}` : ""
  const [modalDismissed, setModalDismissed] = useState(false)

  useEffect(() => {
    if (!dismissKey || typeof window === "undefined") {
      setModalDismissed(false)
      return
    }
    try {
      setModalDismissed(window.sessionStorage.getItem(dismissKey) === "1")
    } catch {
      setModalDismissed(false)
    }
  }, [dismissKey])

  if (!session || !kyc.expired || onKycPage) return null

  const dismissModal = () => {
    setModalDismissed(true)
    if (dismissKey) {
      try {
        window.sessionStorage.setItem(dismissKey, "1")
      } catch {
        // ignore storage errors
      }
    }
  }

  const goToKyc = () => {
    dismissModal()
    navigateInApplication("/account/kyc")
  }

  const expiryText = formatExpiry(kyc.expiresAt)

  return (
    <>
      <div className="kyc-expired-banner" role="alert">
        <div className="kyc-expired-banner-inner">
          <span className="kyc-expired-banner-icon" aria-hidden="true">
            <AlertTriangle size={16} />
          </span>
          <p>
            {t(
              "Your identity verification has expired. Please resubmit your verification documents to restore deposits and withdrawals.",
            )}
          </p>
          <button type="button" className="kyc-expired-banner-cta" onClick={goToKyc}>
            <span>{t("Renew verification")}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {!modalDismissed ? (
        <StandardDialog
          title={t("Identity verification expired")}
          onClose={dismissModal}
          className="kyc-expired-dialog"
        >
          <div className="kyc-expired-dialog-body">
            <div className="kyc-expired-dialog-badge" aria-hidden="true">
              <ShieldAlert size={28} />
            </div>
            <p className="kyc-expired-dialog-text">
              {t(
                "Your identity document has expired. To protect your account and meet compliance requirements, please resubmit valid identity verification documents.",
              )}
            </p>
            {expiryText ? (
              <p className="kyc-expired-dialog-meta mono">
                {t("Expired at")}: {expiryText}
              </p>
            ) : null}
            <div className="kyc-expired-dialog-impact">
              <span>
                {t(
                  "Deposits and withdrawals are temporarily paused until your renewal is approved. Your existing assets remain completely safe.",
                )}
              </span>
            </div>
            <div className="kyc-expired-dialog-actions">
              <Button tone="outline" onClick={dismissModal}>
                {t("Later")}
              </Button>
              <Button className="kyc-expired-primary-btn" onClick={goToKyc}>
                {t("Submit verification now")}
              </Button>
            </div>
          </div>
        </StandardDialog>
      ) : null}
    </>
  )
}

export function KycExpiredBlocker({
  action,
  expiresAt,
}: {
  readonly action: "deposit" | "withdraw"
  readonly expiresAt: string | null
}) {
  const expiryText = formatExpiry(expiresAt)
  return (
    <Panel className="kyc-expired-blocker">
      <div className="kyc-expired-dialog-badge" aria-hidden="true">
        <ShieldAlert size={28} />
      </div>
      <h2>{t("Identity verification expired")}</h2>
      <p className="kyc-expired-blocker-desc">
        {action === "deposit"
          ? t(
              "Your identity verification has expired. Please resubmit your verification information before making deposits.",
            )
          : t(
              "Your identity verification has expired. Please resubmit your verification information before making withdrawals.",
            )}
      </p>
      {expiryText ? (
        <p className="kyc-expired-dialog-meta mono">
          {t("Expired at")}: {expiryText}
        </p>
      ) : null}
      <p className="kyc-expired-blocker-safe">
        {t("Your existing assets remain completely safe. Access will resume once verified.")}
      </p>
      <Button
        className="kyc-expired-primary-btn"
        onClick={() => navigateInApplication("/account/kyc")}
      >
        {t("Submit verification now")}
        <ArrowRight size={15} aria-hidden="true" />
      </Button>
    </Panel>
  )
}
