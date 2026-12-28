import { useEffect, useState } from "react"
import { loadPortfolioMargin } from "../../../api/tradingApi"
import { t } from "../../../i18n"
import { PRODUCT_LINES } from "../../../types/domain"
import { OptionTermTip } from "./OptionTermTip"

export function OptionGreeksPanel({
  userId,
  loggedIn,
  positions,
}: {
  readonly userId: string | number | undefined
  readonly loggedIn: boolean
  readonly positions: readonly Record<string, unknown>[]
}) {
  const [pm, setPm] = useState<Record<string, unknown> | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!loggedIn || !userId) {
      setPm(null)
      return
    }
    let cancelled = false
    setLoading(true)
    void loadPortfolioMargin(userId, PRODUCT_LINES.option)
      .then((res) => {
        if (!cancelled) setPm(res)
      })
      .catch(() => {
        if (!cancelled) setPm(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [loggedIn, userId, positions.length])

  if (!loggedIn) {
    return (
      <div className="option-greeks-empty muted">
        {t("Log in to inspect live account Greeks and Portfolio Margin savings.")}
      </div>
    )
  }

  const num = (key: string) => {
    const v = pm?.[key]
    if (typeof v === "number" && Number.isFinite(v)) return v
    if (typeof v === "string" && v !== "" && Number.isFinite(Number(v))) return Number(v)
    return null
  }

  const netDelta = num("netDelta") ?? num("portfolioDelta")
  const netGamma = num("netGamma") ?? num("portfolioGamma")
  const netVega = num("netVega") ?? num("portfolioVega")
  const netTheta = num("netTheta") ?? num("portfolioTheta")
  const standardIm = num("standardInitialMargin") ?? num("isolatedInitialMargin")
  const portfolioIm = num("portfolioInitialMargin") ?? num("stressInitialMargin")
  const savings =
    num("marginSavings") ??
    (standardIm != null && portfolioIm != null ? Math.max(0, standardIm - portfolioIm) : null)

  return (
    <div className="option-greeks-panel">
      <div className="option-greeks-cards">
        <div className="option-greek-card">
          <small>
            Net Delta
            <OptionTermTip
              label="Delta"
              content={t("Price sensitivity per $1 move in the underlying index.")}
            />
          </small>
          <strong className="mono">{netDelta != null ? netDelta.toFixed(4) : "0.0000"}</strong>
        </div>
        <div className="option-greek-card">
          <small>
            Net Gamma
            <OptionTermTip
              label="Gamma"
              content={t("Rate of change of Delta per $1 move in the underlying index.")}
            />
          </small>
          <strong className="mono">{netGamma != null ? netGamma.toFixed(6) : "0.000000"}</strong>
        </div>
        <div className="option-greek-card">
          <small>
            Net Vega
            <OptionTermTip
              label="Vega"
              content={t("PnL change per 1% shift in implied volatility (IV).")}
            />
          </small>
          <strong className="mono">{netVega != null ? netVega.toFixed(2) : "0.00"}</strong>
        </div>
        <div className="option-greek-card">
          <small>
            Net Theta / Day
            <OptionTermTip label="Theta" content={t("Estimated daily time-value decay in USDT.")} />
          </small>
          <strong className={`mono ${(netTheta ?? 0) < 0 ? "negative" : "positive"}`}>
            {netTheta != null ? netTheta.toFixed(2) : "0.00"}
          </strong>
        </div>
        <div className="option-greek-card highlight">
          <small>
            {t("Portfolio Margin (20-Scenario Stress)")}
            <OptionTermTip
              label={t("Portfolio Margin")}
              content={t(
                "Evaluates hedged Call/Put positions across 20 spot/volatility shock scenarios to reduce redundant margin.",
              )}
            />
          </small>
          <strong className="mono">
            {loading
              ? "..."
              : portfolioIm != null
                ? `$${portfolioIm.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                : "$0.00"}
          </strong>
          {savings != null && savings > 0 ? (
            <span className="positive mono">
              {t("Saved")} ${savings.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  )
}
