import { Check, ChevronDown, Globe } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { saveUserPreferences } from "../../api/preferencesApi"
import { languageMeta, setLocale, t, useLanguageLoad, useLocale } from "../../i18n"
import { LOCALES, normalizeLocale } from "../../i18n/locales"
import { loadSession } from "../../state/session"
import "./LanguagePicker.css"

export function LanguagePicker() {
  const locale = useLocale()
  const loading = useLanguageLoad()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const currentMeta = languageMeta(locale)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  return (
    <div ref={rootRef} className="language-picker">
      <button
        ref={triggerRef}
        type="button"
        className={`lang-trigger ${open ? "open" : ""}`}
        disabled={loading?.status === "loading"}
        aria-label={t("Language")}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((value) => !value)}
      >
        <Globe size={15} className="lang-trigger-globe" aria-hidden="true" />
        <span className="lang-trigger-code">{currentMeta.compact}</span>
        <ChevronDown
          size={13}
          className={`lang-trigger-chevron ${open ? "open" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div className="lang-popover" role="listbox" aria-label={t("Language")}>
          <div className="lang-popover-head">
            <Globe size={14} className="lang-popover-icon" aria-hidden="true" />
            <span>{t("Language")}</span>
          </div>
          <div className="lang-grid">
            {LOCALES.map((item) => {
              const meta = languageMeta(normalizeLocale(item.code))
              const active = locale === item.code
              return (
                <button
                  key={item.code}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`lang-item ${active ? "active" : ""}`}
                  onClick={() => {
                    const targetLocale = normalizeLocale(item.code)
                    setOpen(false)
                    void setLocale(targetLocale).catch(() => {})
                    if (loadSession()) {
                      void saveUserPreferences({ language: targetLocale }).catch(() => {})
                    }
                  }}
                >
                  <span className="lang-item-flag" aria-hidden="true">
                    {meta.flag}
                  </span>
                  <span className="lang-item-label">{item.label}</span>
                  {active ? (
                    <span className="lang-item-check" aria-hidden="true">
                      <Check size={12} />
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      {loading?.status === "loading" && (
        <span className="sr-only" role="status">
          {t("Loading…")}
        </span>
      )}
      {loading?.status === "error" && (
        <div className="language-load-error" role="alert">
          <span>
            {languageMeta(loading.target).label}: {t("Please retry.")}
          </span>
          <button
            type="button"
            onClick={() => {
              void setLocale(loading.target).catch(() => {})
            }}
          >
            {t("Retry")}
          </button>
        </div>
      )}
    </div>
  )
}
