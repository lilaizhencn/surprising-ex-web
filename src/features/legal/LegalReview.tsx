import { useEffect, useState } from "react"
import { type LegalDocument, legalApi } from "../../api/legal"
import { t, useLocale } from "../../i18n"
import { contentLocale } from "../../i18n/locales"
import { setLegalAcceptance } from "../../state/legalAcceptance"
import "./Legal.css"

export function LegalReview({
  disabled,
  onReady,
}: {
  readonly disabled: boolean
  readonly onReady: (ready: boolean) => void
}) {
  const locale = contentLocale(useLocale())
  const [documents, setDocuments] = useState<LegalDocument[]>([])
  const [error, setError] = useState("")
  const [checked, setChecked] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    setChecked(false)
    setDocuments([])
    setError("")
    setLegalAcceptance([])
    void legalApi
      .current(locale, request.signal)
      .then((items) => {
        if (request.signal.aborted) return
        const required = items.filter((item) => item.registrationRequired)
        if (
          required.length !== 2 ||
          !required.some((item) => item.type === "USER_AGREEMENT") ||
          !required.some((item) => item.type === "PRIVACY_POLICY")
        )
          throw new Error(t("The required legal documents are unavailable. Please retry."))
        setDocuments(required)
      })
      .catch((failure) => {
        if (!request.signal.aborted)
          setError(
            failure instanceof Error ? failure.message : t("Could not load the legal documents."),
          )
      })
    return () => {
      request.abort()
      setLegalAcceptance([])
    }
  }, [locale, attempt])
  const ready = checked && documents.length === 2 && !error
  useEffect(() => {
    setLegalAcceptance(
      ready ? documents.map((item) => ({ revisionId: item.revisionId, locale: item.locale })) : [],
    )
    onReady(ready)
  }, [ready, documents, onReady])
  const agreement = documents.find((item) => item.type === "USER_AGREEMENT")
  const privacy = documents.find((item) => item.type === "PRIVACY_POLICY")
  return (
    <div className="legal-review">
      {documents.length ? (
        <label className="legal-check">
          <input
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={(event) => setChecked(event.target.checked)}
          />
          <span>
            {agreement ? (
              <a
                href={`/legal/${agreement.slug}?revision=${agreement.revisionId}`}
                target="_blank"
                rel="noopener noreferrer"
                lang={agreement.locale}
              >
                {agreement.title}
              </a>
            ) : null}
            {agreement && privacy ? " · " : null}
            {privacy ? (
              <a
                href={`/legal/${privacy.slug}?revision=${privacy.revisionId}`}
                target="_blank"
                rel="noopener noreferrer"
                lang={privacy.locale}
              >
                {privacy.title}
              </a>
            ) : null}
          </span>
        </label>
      ) : (
        <p className="legal-loading" role="status">
          {error || t("Loading legal documents…")}
        </p>
      )}
      {error && (
        <button
          type="button"
          className="button button-outline"
          disabled={disabled}
          onClick={() => setAttempt((value) => value + 1)}
        >
          {t("Retry")}
        </button>
      )}
    </div>
  )
}
