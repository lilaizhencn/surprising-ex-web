import { X } from "lucide-react"
import { t } from "../../../i18n"

export const OPTION_TOUR_STORAGE_KEY = "surprising.option.tour.v1.done"

export interface OptionTourStep {
  readonly id: "underlying" | "chain" | "ticket" | "greeks"
  readonly title: string
  readonly body: string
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
  if (!step) return null
  const isLast = stepIndex >= steps.length - 1

  return (
    <aside
      className="option-tour-banner"
      aria-label={t("Option trading guide")}
      data-tour-step={step.id}
    >
      <div className="option-tour-content">
        <div className="option-tour-badge">{t("Options Guide")}</div>
        <div>
          <strong>{step.title}</strong>
          <p>{step.body}</p>
        </div>
      </div>
      <div className="option-tour-actions">
        <div className="option-tour-dots" aria-hidden="true">
          {steps.map((s, idx) => (
            <span key={s.id} className={idx === stepIndex ? "active" : ""} />
          ))}
        </div>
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
        <button
          type="button"
          className="option-tour-close"
          aria-label={t("Skip guide")}
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>
    </aside>
  )
}
