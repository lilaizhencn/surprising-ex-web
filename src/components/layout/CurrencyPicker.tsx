import { Check, ChevronDown, Coins } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { saveUserPreferences } from "../../api/preferencesApi"
import { t } from "../../i18n"
import { DISPLAY_CURRENCIES, setDisplayCurrency, useDisplayCurrency } from "../../state/currency"
import { loadSession } from "../../state/session"
import "./CurrencyPicker.css"

export function CurrencyPicker() {
  const currency = useDisplayCurrency()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  return (
    <div className="currency-picker" ref={wrapRef}>
      <button
        type="button"
        className={`currency-trigger${open ? " open" : ""}`}
        aria-label={t("Display currency")}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Coins size={14} className="currency-trigger-icon" aria-hidden="true" />
        <span className="currency-trigger-code">{currency.code}</span>
        <ChevronDown
          size={13}
          className={`currency-trigger-chevron${open ? " open" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div className="currency-popover" role="listbox" aria-label={t("Display currency")}>
          <div className="currency-popover-head">
            <Coins size={14} className="currency-popover-icon" aria-hidden="true" />
            <span>{t("Display currency")}</span>
          </div>
          <div className="currency-grid">
            {DISPLAY_CURRENCIES.map((option) => {
              const active = option.code === currency.code
              return (
                <button
                  key={option.code}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`currency-item${active ? " active" : ""}`}
                  onClick={() => {
                    setDisplayCurrency(option.code)
                    setOpen(false)
                    if (loadSession()) {
                      void saveUserPreferences({ currency: option.code }).catch(() => {})
                    }
                  }}
                >
                  <span className="currency-item-symbol" aria-hidden="true">
                    {option.symbol}
                  </span>
                  <span className="currency-item-meta">
                    <span className="currency-item-code">{option.code}</span>
                    <span className="currency-item-name">{t(option.label)}</span>
                  </span>
                  {active ? (
                    <span className="currency-item-check" aria-hidden="true">
                      <Check size={12} strokeWidth={2.5} />
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}
