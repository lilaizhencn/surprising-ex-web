import { X } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { t } from "../../../i18n"

export const OPTION_TOUR_STORAGE_KEY = "surprising.option.tour.v1.done"

export interface OptionTourStep {
  readonly id: "underlying" | "chain" | "ticket" | "greeks"
  readonly title: string
  readonly body: string
}

type TourPlacement = "bottom" | "top" | "left" | "floating"

interface PopoverCoords {
  readonly top: number
  readonly left: number
  readonly placement: TourPlacement
  readonly arrowOffset: number
}

export function optionTourSteps(): OptionTourStep[] {
  return [
    {
      id: "underlying",
      title: t("1/4 Select Underlying & Expiry"),
      body: t(
        "Pick the coin (e.g. BTC / ETH) and an expiry date at the top. Shorter expiries have faster time decay (Theta).",
      ),
    },
    {
      id: "chain",
      title: t("2/4 Read the T-Quote Option Chain"),
      body: t(
        "Calls are on the left, Puts on the right, and Strikes sit in the center around the live spot price divider. Click Ask to quickly buy, or click Bid to quickly sell.",
      ),
    },
    {
      id: "ticket",
      title: t("3/4 Premium, Margin & Payoff Curve"),
      body: t(
        "Buying options caps your max loss at the premium with zero liquidation risk. Hover the expiry payoff curve to preview net PnL at any settlement price.",
      ),
    },
    {
      id: "greeks",
      title: t("4/4 Greeks, Portfolio Margin & Pro Mode"),
      body: t(
        "Track Net Delta/Gamma/Vega/Theta and Portfolio Margin savings at the bottom, or toggle Pro Mode in the top-right for full-width depth and Call/Put trade tape.",
      ),
    },
  ]
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function OptionOnboardingTour({
  stepIndex,
  onStepChange,
  onClose,
}: {
  readonly stepIndex: number
  readonly onStepChange: (index: number) => void
  readonly onClose: () => void
}) {
  const steps = optionTourSteps()
  const step = steps[stepIndex]
  const cardRef = useRef<HTMLElement | null>(null)
  const [coords, setCoords] = useState<PopoverCoords | null>(null)

  const stepId = step?.id ?? null

  useEffect(() => {
    if (!stepId) return
    const target = document.querySelector<HTMLElement>(`[data-option-tour-target="${stepId}"]`)
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "nearest" })
    }
  }, [stepId])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])

  useLayoutEffect(() => {
    if (!stepId) return

    const computePosition = () => {
      const card = cardRef.current
      const cardW = card?.offsetWidth ?? 360
      const cardH = card?.offsetHeight ?? 176
      const vw = window.innerWidth
      const vh = window.innerHeight
      const margin = 12
      const gap = 12

      const target = document.querySelector<HTMLElement>(`[data-option-tour-target="${stepId}"]`)
      if (!target) {
        setCoords({
          top: clamp(76, margin, vh - cardH - margin),
          left: clamp(vw - cardW - 20, margin, vw - cardW - margin),
          placement: "floating",
          arrowOffset: 24,
        })
        return
      }

      const rect = target.getBoundingClientRect()

      // Ticket sits on the right: prefer placing popover to its left on wide screens
      if (stepId === "ticket" && rect.left >= cardW + gap + margin) {
        const top = clamp(rect.top + 24, margin, vh - cardH - margin)
        const left = rect.left - cardW - gap
        const arrowOffset = clamp(rect.top + 48 - top, 20, cardH - 24)
        setCoords({ top, left, placement: "left", arrowOffset })
        return
      }

      // Greeks/account panel sits near the bottom: prefer placing popover directly above it
      const preferTop =
        stepId === "greeks" || (rect.bottom + gap + cardH > vh - margin && rect.top >= cardH + gap)

      if (preferTop && rect.top >= cardH + gap + margin) {
        const top = rect.top - cardH - gap
        const idealLeft = rect.left + Math.min(rect.width * 0.35, 220) - cardW / 2
        const left = clamp(idealLeft, margin, vw - cardW - margin)
        const arrowOffset = clamp(
          rect.left + Math.min(rect.width * 0.35, 220) - left,
          24,
          cardW - 24,
        )
        setCoords({ top, left, placement: "top", arrowOffset })
        return
      }

      // Default: place directly below the target section
      const top = clamp(rect.bottom + gap, margin, vh - cardH - margin)
      const anchorX =
        stepId === "underlying"
          ? rect.left + Math.min(rect.width * 0.25, 180)
          : rect.left + rect.width / 2
      const left = clamp(anchorX - cardW / 2, margin, vw - cardW - margin)
      const arrowOffset = clamp(anchorX - left, 24, cardW - 24)
      setCoords({ top, left, placement: "bottom", arrowOffset })
    }

    computePosition()
    const raf = window.requestAnimationFrame(computePosition)
    const timer = window.setTimeout(computePosition, 260)
    window.addEventListener("resize", computePosition)
    window.addEventListener("scroll", computePosition, true)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(timer)
      window.removeEventListener("resize", computePosition)
      window.removeEventListener("scroll", computePosition, true)
    }
  }, [stepId])

  if (!step) return null
  const isLast = stepIndex >= steps.length - 1

  return (
    <aside
      ref={cardRef}
      role="dialog"
      aria-modal="false"
      className={`option-tour-popover placement-${coords?.placement ?? "floating"}`}
      aria-label={t("Option trading guide")}
      data-tour-step={step.id}
      style={
        coords
          ? ({
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              "--tour-arrow-offset": `${coords.arrowOffset}px`,
            } as React.CSSProperties)
          : undefined
      }
    >
      <div className="option-tour-popover-head">
        <span className="option-tour-badge">{t("Options Guide")}</span>
        <button
          type="button"
          className="option-tour-close"
          aria-label={t("Skip guide")}
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>
      <div className="option-tour-popover-body">
        <strong>{step.title}</strong>
        <p>{step.body}</p>
      </div>
      <div className="option-tour-popover-foot">
        <div className="option-tour-dots" aria-hidden="true">
          {steps.map((s, idx) => (
            <span key={s.id} className={idx === stepIndex ? "active" : ""} />
          ))}
        </div>
        <div className="option-tour-actions">
          {stepIndex > 0 ? (
            <button
              type="button"
              className="option-tour-btn-ghost"
              onClick={() => onStepChange(stepIndex - 1)}
            >
              {t("Previous")}
            </button>
          ) : null}
          <button
            type="button"
            className="option-tour-btn-primary"
            onClick={() => {
              if (isLast) onClose()
              else onStepChange(stepIndex + 1)
            }}
          >
            {isLast ? t("Got it") : t("Next")}
          </button>
        </div>
      </div>
    </aside>
  )
}
