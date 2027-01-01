import { Check, CircleAlert, Clock, LoaderCircle, ShieldCheck } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  completeKycSimulation,
  loadKyc,
  loadKycProvider,
  refreshKycSession,
} from "../../api/endpoints"
import { FloatingToast, type FloatingToastData } from "../../components/ui/FloatingToast"
import { Button } from "../../components/ui/Primitives"
import { t, useLocale } from "../../i18n"
import { useSession } from "../../state/session"
import { KycApplicationForm } from "./KycApplicationForm"
import { launchSumsub, type SumsubInstance } from "./sumsub"
import "./KycApplicationForm.css"

type Profile = Awaited<ReturnType<typeof loadKyc>>
type Provider = Awaited<ReturnType<typeof loadKycProvider>>

export function CompliancePage(_props: { readonly flow?: boolean }) {
  const session = useSession()
  return session ? (
    <AuthenticatedKyc key={String(session.user.userId)} />
  ) : (
    <div className="account-content kyc-page">
      <section className="kyc-status-stage">
        <span className="kyc-status-ring tone-neutral" aria-hidden="true">
          <ShieldCheck size={32} />
        </span>
        <h1>{t("Identity Verification")}</h1>
        <p>{t("Sign in to begin identity verification.")}</p>
        <div className="kyc-result-actions">
          <a className="button button-primary" href="/auth/login">
            {t("Go to login")}
          </a>
        </div>
      </section>
    </div>
  )
}

function formatExpiryDate(iso: string | null | undefined, isZh: boolean): string {
  if (!iso) return ""
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim())
  if (match) {
    const year = Number(match[1])
    if (year >= 2099) return isZh ? "长期有效" : "Permanent"
    return `${match[1]}-${match[2]}-${match[3]}`
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  if (date.getUTCFullYear() >= 2099) return isZh ? "长期有效" : "Permanent"
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, "0")
  const d = String(date.getUTCDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

function AuthenticatedKyc() {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")
  const [profile, setProfile] = useState<Profile>(null)
  const [provider, setProvider] = useState<Provider | null>(null)
  const [loading, setLoading] = useState(true)
  const [providerLoading, setProviderLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [loadError, setLoadError] = useState("")
  const [providerError, setProviderError] = useState("")
  const [toast, setToast] = useState<FloatingToastData | null>(null)
  const [busy, setBusy] = useState(false)
  const [sdkOpen, setSdkOpen] = useState(false)
  const readRequest = useRef<AbortController | null>(null)
  const [now, setNow] = useState(Date.now)
  const lifetime = useRef<AbortController | null>(null)
  const actionBusy = useRef(false)
  const sdk = useRef<SumsubInstance | null>(null)
  const sdkRequest = useRef<AbortController | null>(null)

  const notify = useCallback((message: string, tone: FloatingToastData["tone"] = "error") => {
    setToast({ id: Date.now(), message, tone })
  }, [])

  useEffect(() => {
    const abort = new AbortController()
    lifetime.current = abort
    return () => {
      abort.abort()
      sdk.current?.destroy()
      sdk.current = null
    }
  }, [])

  const load = useCallback(() => {
    readRequest.current?.abort()
    const abort = new AbortController()
    readRequest.current = abort
    setLoading(true)
    setProviderLoading(true)
    setLoadError("")
    setProviderError("")
    void loadKyc(abort.signal)
      .then(
        (value) => {
          if (!abort.signal.aborted) {
            setProfile(value)
            setNow(Date.now())
          }
        },
        (reason) => {
          if (!abort.signal.aborted) setLoadError(readError(reason))
        },
      )
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false)
      })
    void loadKycProvider(abort.signal)
      .then(
        (value) => {
          if (!abort.signal.aborted) setProvider(value)
        },
        (reason) => {
          if (!abort.signal.aborted) {
            setProvider(null)
            setProviderError(readError(reason))
          }
        },
      )
      .finally(() => {
        if (!abort.signal.aborted) setProviderLoading(false)
      })
  }, [])

  useEffect(() => {
    load()
    return () => readRequest.current?.abort()
  }, [load])

  const status = profile?.status ?? "UNVERIFIED"
  const expiry = profile?.expiresAt ? Date.parse(profile.expiresAt) : null
  const expiryDateText = formatExpiryDate(profile?.expiresAt, isZh)
  const expired =
    status === "EXPIRED" || (status === "VERIFIED" && expiry !== null && expiry <= now)

  useEffect(() => {
    if (status !== "VERIFIED" || expiry === null || expiry <= now) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(expiry - now, 2_147_483_647))
    return () => window.clearTimeout(timer)
  }, [status, expiry, now])

  useEffect(() => {
    if (status !== "PENDING" || loading) return
    const abort = new AbortController()
    let timer: number
    const poll = async () => {
      if (document.visibilityState === "visible") {
        try {
          const value = await loadKyc(abort.signal)
          if (!abort.signal.aborted) {
            setProfile(value)
          }
        } catch (reason) {
          if (!abort.signal.aborted) notify(readError(reason), "error")
        }
      }
      if (!abort.signal.aborted) timer = window.setTimeout(() => void poll(), 10_000)
    }
    timer = window.setTimeout(() => void poll(), 10_000)
    return () => {
      abort.abort()
      window.clearTimeout(timer)
    }
  }, [status, loading, notify])

  useEffect(() => {
    if (status !== "PENDING") {
      sdkRequest.current?.abort()
      sdk.current?.destroy()
      sdk.current = null
      setSdkOpen(false)
    }
  }, [status])

  const retry = () => {
    sdkRequest.current?.abort()
    sdk.current?.destroy()
    sdk.current = null
    setSdkOpen(false)
    load()
  }

  const resume = async () => {
    if (!lifetime.current || lifetime.current.signal.aborted || actionBusy.current || sdk.current)
      return
    const abort = new AbortController()
    sdkRequest.current = abort
    const signal = AbortSignal.any([lifetime.current.signal, abort.signal])
    actionBusy.current = true
    setBusy(true)
    try {
      const session = await refreshKycSession(signal)
      if (signal.aborted) return
      if (provider?.provider === "VERIFF") {
        const url = new URL(text(session, "redirectUrl"))
        if (url.protocol !== "https:") throw new Error(t("Invalid verification link."))
        window.location.assign(url.href)
      } else if (provider?.provider === "SUMSUB" && text(session, "launchToken")) {
        const instance = await launchSumsub(
          text(session, "launchToken"),
          async () => {
            const token = text(await refreshKycSession(signal), "launchToken")
            if (!token) throw new Error(t("Verification session expired. Please retry."))
            return token
          },
          () => {
            void loadKyc(signal).then(
              (value) => {
                if (!signal.aborted) setProfile(value)
              },
              (reason) => {
                if (!signal.aborted) notify(readError(reason), "error")
              },
            )
          },
          (message) => {
            if (!signal.aborted) notify(message, "error")
          },
          signal,
        )
        if (signal.aborted) instance.destroy()
        else {
          sdk.current = instance
          setSdkOpen(true)
        }
      } else throw new Error(t("Verification session is unavailable. Please retry."))
    } catch (reason) {
      if (!signal.aborted) notify(readError(reason), "error")
    } finally {
      actionBusy.current = false
      if (!lifetime.current?.signal.aborted) setBusy(false)
    }
  }

  const simulate = async (decision: "APPROVED" | "REJECTED") => {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || actionBusy.current) return
    actionBusy.current = true
    setBusy(true)
    try {
      const value = await completeKycSimulation(decision, signal)
      if (!signal.aborted) setProfile(value)
    } catch (reason) {
      if (!signal.aborted) notify(readError(reason), "error")
    } finally {
      actionBusy.current = false
      if (!signal.aborted) setBusy(false)
    }
  }

  const canApply =
    status === "UNVERIFIED" || status === "EXPIRED" || (status === "REJECTED" && editing)
  const isVerified = status === "VERIFIED" && !expired
  const rejectionReason = text(profile, "rejectionReason")

  return (
    <div className="account-content kyc-page">
      <FloatingToast toast={toast} onDismiss={() => setToast(null)} />

      {!loading && !loadError && !isVerified ? (
        <ol className="kyc-progress" aria-label={t("Verification progress")}>
          {["Application details", "Document review", "Verification result"].map((step, index) => {
            const current = canApply ? 0 : status === "PENDING" ? 1 : 2
            return (
              <li
                key={step}
                aria-current={index === current ? "step" : undefined}
                className={index < current ? "is-complete" : ""}
              >
                <span>{index < current ? <Check size={14} aria-hidden="true" /> : index + 1}</span>
                {t(step)}
              </li>
            )
          })}
        </ol>
      ) : null}

      {loading ? (
        <section className="kyc-status-stage" role="status" aria-busy="true">
          <LoaderCircle className="spin kyc-spinner" size={28} aria-hidden="true" />
        </section>
      ) : loadError ? (
        <section className="kyc-status-stage">
          <span className="kyc-status-ring tone-danger" aria-hidden="true">
            <CircleAlert size={30} />
          </span>
          <h2>{t("Verification status unavailable")}</h2>
          <p className="kyc-status-sub">{loadError}</p>
          <div className="kyc-result-actions">
            <Button onClick={retry}>{t("Retry")}</Button>
          </div>
        </section>
      ) : (status === "VERIFIED" || status === "EXPIRED") && !editing ? (
        <section className="kyc-status-stage">
          <span
            className={`kyc-status-ring ${expired ? "tone-warning" : "tone-verified"}`}
            aria-hidden="true"
          >
            {expired ? <CircleAlert size={34} /> : <ShieldCheck size={36} />}
          </span>
          <h2>
            {expired
              ? t("Verification has expired")
              : isZh
                ? "身份认证成功"
                : t("Identity verified")}
          </h2>
          {expiryDateText ? (
            <p className="kyc-status-date">
              {isZh ? "证件有效期至" : t("Valid until")}{" "}
              <time dateTime={profile?.expiresAt ?? undefined}>{expiryDateText}</time>
            </p>
          ) : null}
          {expired ? (
            <div className="kyc-result-actions">
              <Button onClick={() => setEditing(true)}>{t("Verify again")}</Button>
            </div>
          ) : null}
        </section>
      ) : status === "REJECTED" && !editing ? (
        <section className="kyc-status-stage kyc-rejected-stage">
          <span className="kyc-status-ring tone-danger" aria-hidden="true">
            <CircleAlert size={34} />
          </span>
          <h2>{isZh ? "身份认证未通过" : t("Verification was not approved")}</h2>
          <div className="kyc-rejection-card" role="note">
            <span className="kyc-rejection-label">{isZh ? "驳回原因" : "Reason"}</span>
            <p className="kyc-rejection">{formatRejectionReason(rejectionReason, isZh)}</p>
          </div>
          <p className="kyc-status-sub">
            {isZh
              ? "请根据上述原因核对后重新上传证件，审核通过后即刻生效。"
              : "Review the reason above and resubmit clear, valid documents."}
          </p>
          <div className="kyc-result-actions">
            <Button onClick={() => setEditing(true)}>
              {isZh ? "重新提交认证" : t("Verify again")}
            </Button>
          </div>
        </section>
      ) : status === "PENDING" ? (
        <section className="kyc-status-stage">
          <span className="kyc-status-ring tone-warning" aria-hidden="true">
            <Clock size={32} />
          </span>
          <h2>{t("Verification in progress")}</h2>
          <div className="kyc-result-actions">
            {provider?.simulationEnabled === true ? (
              <>
                <Button loading={busy} onClick={() => void simulate("APPROVED")}>
                  {t("Simulate automatic approval")}
                </Button>
                <Button tone="outline" loading={busy} onClick={() => void simulate("REJECTED")}>
                  {t("Simulate rejection")}
                </Button>
              </>
            ) : provider && provider.provider !== "SELF" && !sdkOpen ? (
              <Button loading={busy} onClick={() => void resume()}>
                {t("Continue verification")}
              </Button>
            ) : null}
            <Button tone="outline" disabled={busy} onClick={retry}>
              {t("Check review status")}
            </Button>
          </div>
          {sdkOpen ? (
            <Button
              tone="ghost"
              onClick={() => {
                sdkRequest.current?.abort()
                sdk.current?.destroy()
                sdk.current = null
                setSdkOpen(false)
              }}
            >
              {t("Close verification window")}
            </Button>
          ) : null}
          <div id="sumsub-websdk-container" />
        </section>
      ) : providerLoading ? (
        <section className="kyc-status-stage" role="status" aria-busy="true">
          <LoaderCircle className="spin kyc-spinner" size={28} aria-hidden="true" />
        </section>
      ) : providerError || !provider ? (
        <section className="kyc-status-stage">
          <span className="kyc-status-ring tone-danger" aria-hidden="true">
            <CircleAlert size={30} />
          </span>
          <h2>{t("Verification requirements unavailable")}</h2>
          <p className="kyc-status-sub">{providerError}</p>
          <div className="kyc-result-actions">
            <Button onClick={retry}>{t("Retry")}</Button>
          </div>
        </section>
      ) : (
        <div className="kyc-form-stage">
          {status === "EXPIRED" ? (
            <div className="kyc-form-notice">
              <CircleAlert size={16} aria-hidden="true" />
              <span>{t("Verification has expired")}</span>
            </div>
          ) : null}
          <KycApplicationForm
            provider={provider.provider}
            verificationOptions={provider.verificationOptions}
            initialCountry={text(profile, "country")}
            initialApplicantType={text(profile, "applicantType")}
            initialDocumentType={text(profile, "documentType")}
            onNotify={notify}
            onSubmitted={(response) => {
              setProfile(response.profile)
              setEditing(false)
              notify(isZh ? "认证资料已提交审核" : "Verification submitted", "success")
            }}
          />
        </div>
      )}
    </div>
  )
}

function formatRejectionReason(raw: string, isZh: boolean): string {
  const trimmed = raw.trim()
  if (!trimmed) {
    return isZh
      ? "您提交的证件照片未能通过审核，请核对信息并上传清晰、完整、无遮挡的有效证件。"
      : t("Your documents could not be verified. Please submit clear, valid documents.")
  }
  if (/^simulated provider rejection$/i.test(trimmed)) {
    return isZh
      ? "模拟审核驳回：请核对证件清晰度、四角完整性与有效期后重新提交。"
      : "Simulated review rejection: please check document clarity, completeness, and expiry before resubmitting."
  }
  return trimmed
}

function text(row: Readonly<Record<string, unknown>> | null | undefined, key: string): string {
  const value = row?.[key]
  return typeof value === "string" || typeof value === "number" ? String(value) : ""
}

function readError(reason: unknown): string {
  return reason instanceof Error
    ? reason.message
    : t("Compliance service unavailable. Please retry later.")
}
