import { useMemo, useState } from "react"
import { t } from "../../../i18n"
import type { OrderSide } from "../../../types/domain"
import { computePayoffCurve } from "./optionChainModel"

export function OptionPayoffChart({
  optionType,
  side,
  strike,
  spot,
  price,
  quantity,
  breakeven,
  quoteAsset,
  pricePrecision,
  inverse = false,
}: {
  readonly optionType: "CALL" | "PUT"
  readonly side: OrderSide
  readonly strike: number
  readonly spot: number
  readonly price: number
  readonly quantity: number
  readonly breakeven: number | null
  readonly quoteAsset: string
  readonly pricePrecision: number
  readonly inverse?: boolean
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const points = useMemo(
    () =>
      computePayoffCurve({
        optionType,
        side,
        strike,
        spot,
        price,
        quantity: quantity > 0 ? quantity : 1,
        inverse,
      }),
    [optionType, side, strike, spot, price, quantity, inverse],
  )

  const width = 320
  const height = 132
  const padX = 12
  const padY = 14
  const plotW = width - padX * 2
  const plotH = height - padY * 2

  const minSpot = points[0]?.spot ?? 0
  const maxSpot = points.at(-1)?.spot ?? 1
  const spotSpan = Math.max(1e-9, maxSpot - minSpot)

  const pnls = points.map((p) => p.pnl)
  const rawMinPnl = Math.min(0, ...pnls)
  const rawMaxPnl = Math.max(0, ...pnls)
  const pnlPad = Math.max(Math.abs(rawMaxPnl - rawMinPnl) * 0.14, 1)
  const minPnl = rawMinPnl - pnlPad
  const maxPnl = rawMaxPnl + pnlPad
  const pnlSpan = Math.max(1e-9, maxPnl - minPnl)

  const xOf = (s: number) => padX + ((s - minSpot) / spotSpan) * plotW
  const yOf = (v: number) => padY + plotH - ((v - minPnl) / pnlSpan) * plotH
  const zeroY = yOf(0)

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.spot).toFixed(1)},${yOf(p.pnl).toFixed(1)}`)
    .join(" ")

  const profitFillPath = `${linePath} L${xOf(maxSpot).toFixed(1)},${zeroY.toFixed(1)} L${xOf(minSpot).toFixed(1)},${zeroY.toFixed(1)} Z`

  const hovered = hoverIdx != null ? points[hoverIdx] : null
  const spotX = xOf(spot)
  const beX =
    breakeven != null && breakeven >= minSpot && breakeven <= maxSpot ? xOf(breakeven) : null

  return (
    <div className="option-payoff-card">
      <div className="option-payoff-head">
        <span>{t("Expiry Payoff Curve")}</span>
        {hovered ? (
          <span className={`mono ${hovered.pnl >= 0 ? "positive" : "negative"}`}>
            @{hovered.spot.toLocaleString(undefined, { maximumFractionDigits: pricePrecision })} →{" "}
            {hovered.pnl >= 0 ? "+" : ""}
            {hovered.pnl.toLocaleString(undefined, { maximumFractionDigits: 2 })} {quoteAsset}
          </span>
        ) : (
          <span className="muted">{t("Hover curve to simulate expiry PnL")}</span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="option-payoff-svg"
        role="img"
        aria-label={t("Option expiry payoff curve")}
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const ratio = (e.clientX - rect.left) / Math.max(1, rect.width)
          const idx = Math.round(
            Math.max(0, Math.min(1, (ratio * width - padX) / plotW)) * (points.length - 1),
          )
          setHoverIdx(idx)
        }}
      >
        <defs>
          <clipPath id="opt-payoff-above-zero">
            <rect x={padX} y={0} width={plotW} height={Math.max(0, zeroY)} />
          </clipPath>
          <clipPath id="opt-payoff-below-zero">
            <rect x={padX} y={zeroY} width={plotW} height={Math.max(0, height - zeroY)} />
          </clipPath>
        </defs>
        <line x1={padX} y1={zeroY} x2={width - padX} y2={zeroY} className="option-payoff-zero" />
        <path
          d={profitFillPath}
          clipPath="url(#opt-payoff-above-zero)"
          className="option-payoff-profit-fill"
        />
        <path
          d={profitFillPath}
          clipPath="url(#opt-payoff-below-zero)"
          className="option-payoff-loss-fill"
        />
        <path
          d={linePath}
          clipPath="url(#opt-payoff-above-zero)"
          className="option-payoff-profit-line"
        />
        <path
          d={linePath}
          clipPath="url(#opt-payoff-below-zero)"
          className="option-payoff-loss-line"
        />
        {spot >= minSpot && spot <= maxSpot ? (
          <g>
            <line
              x1={spotX}
              y1={padY}
              x2={spotX}
              y2={height - padY}
              className="option-payoff-spot"
            />
            <text
              x={Math.min(width - 42, Math.max(padX + 2, spotX + 3))}
              y={padY + 9}
              className="option-payoff-label"
            >
              {t("Spot")}
            </text>
          </g>
        ) : null}
        {beX != null ? (
          <circle cx={beX} cy={zeroY} r={3.2} className="option-payoff-be-dot" />
        ) : null}
        {hovered ? (
          <g>
            <line
              x1={xOf(hovered.spot)}
              y1={padY}
              x2={xOf(hovered.spot)}
              y2={height - padY}
              className="option-payoff-cursor"
            />
            <circle
              cx={xOf(hovered.spot)}
              cy={yOf(hovered.pnl)}
              r={4}
              className={hovered.pnl >= 0 ? "option-payoff-dot-up" : "option-payoff-dot-down"}
            />
          </g>
        ) : null}
      </svg>
    </div>
  )
}
