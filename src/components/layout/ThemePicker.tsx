import { Check, Palette, Sparkles, X } from "lucide-react"
import { useRef } from "react"
import { t } from "../../i18n"
import { setTheme, themes, useTheme } from "../../state/theme"
import { IconButton } from "../ui/Primitives"
import "./ThemePicker.css"

export function ThemePicker() {
  const dialog = useRef<HTMLDialogElement>(null)
  const selected = useTheme()
  return (
    <>
      <IconButton
        label={t("Appearance")}
        className="theme-trigger-btn"
        onClick={() => dialog.current?.showModal()}
      >
        <Palette size={18} />
      </IconButton>
      <dialog
        ref={dialog}
        className="theme-dialog"
        aria-labelledby="theme-dialog-title"
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close()
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") dialog.current?.close()
        }}
      >
        <div className="theme-dialog-heading">
          <div className="theme-dialog-title-wrap">
            <span className="theme-dialog-icon" aria-hidden="true">
              <Sparkles size={18} />
            </span>
            <div>
              <h2 id="theme-dialog-title">{t("Appearance")}</h2>
              <p>{t("Choose a palette for your trading workspace.")}</p>
            </div>
          </div>
          <IconButton label={t("Close")} onClick={() => dialog.current?.close()}>
            <X size={18} />
          </IconButton>
        </div>
        <div className="theme-options">
          {themes.map((theme) => {
            const active = selected === theme.id
            return (
              <button
                type="button"
                key={theme.id}
                className={`theme-option ${active ? "active" : ""}`}
                aria-pressed={active}
                onClick={() => {
                  setTheme(theme.id)
                  dialog.current?.close()
                }}
              >
                <span className="theme-preview" data-preview-theme={theme.id} aria-hidden="true">
                  <span className="theme-preview-nav">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="theme-preview-workspace">
                    <span className="theme-preview-chart">
                      <svg viewBox="0 0 160 56" focusable="false" aria-hidden="true">
                        <path d="M0 44L18 36L34 40L50 20L67 27L82 14L100 26L118 10L134 17L160 2" />
                      </svg>
                    </span>
                    <span className="theme-preview-order">
                      <i />
                      <i />
                      <i />
                    </span>
                  </span>
                  <span className="theme-preview-palette">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  {active ? (
                    <span className="theme-preview-check">
                      <Check size={12} />
                    </span>
                  ) : null}
                </span>
                <span className="theme-option-name">{t(theme.name)}</span>
                <span className="theme-option-description">{t(theme.description)}</span>
              </button>
            )
          })}
        </div>
      </dialog>
    </>
  )
}
