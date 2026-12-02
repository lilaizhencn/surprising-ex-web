import {
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  TickMarkType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts"
import { useEffect, useRef, useState } from "react"
import { t, tf } from "../../i18n"
import { formatPrice as displayPrice } from "../../lib/format"
import type { Candle } from "../../types/domain"
import "./PriceChart.css"

const otherPrice = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 })
const candleTime = new Intl.DateTimeFormat(undefined, {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
})

const periodMs: Record<string, number> = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
}

/** Manual vertical zoom changes only the viewport, never candle prices or the trading tick. */
export function zoomPriceRange(
  range: { from: number; to: number },
  factor: number,
  minMove: number,
): { from: number; to: number } | null {
  if (
    ![range.from, range.to, factor, minMove].every(Number.isFinite) ||
    range.to <= range.from ||
    factor <= 0 ||
    minMove <= 0
  )
    return null
  const center = range.from + (range.to - range.from) / 2
  const span = Math.max(
    (range.to - range.from) * factor,
    minMove * 2,
    Math.abs(center) * Number.EPSILON * 4,
  )
  const from = Math.max(0, center - span / 2)
  const to = from + span
  return Number.isFinite(to) && to > from ? { from, to } : null
}

export function prepareChartCandles(
  candles: readonly Candle[],
  period?: string,
  now = Date.now(),
): Candle[] {
  const bySecond = new Map<number, Candle>()
  for (const candle of [...candles].sort(
    (left, right) => Date.parse(left.time) - Date.parse(right.time),
  )) {
    const timestamp = Date.parse(candle.time)
    if (
      !Number.isFinite(timestamp) ||
      ![candle.open, candle.high, candle.low, candle.close].every(
        (price) => Number.isFinite(price) && price > 0,
      ) ||
      candle.high < Math.max(candle.open, candle.close) ||
      candle.low > Math.min(candle.open, candle.close)
    )
      continue
    bySecond.set(Math.floor(timestamp / 1000), candle)
  }
  const source = [...bySecond.values()]
  const interval = period ? periodMs[period] : undefined
  if (!interval || source.length === 0) return source.slice(-120)
  const result: Candle[] = []
  for (const candle of source) {
    const previous = result.at(-1)
    if (previous) {
      const previousTime = Date.parse(previous.time)
      const nextTime = Date.parse(candle.time)
      for (
        let time = Math.max(previousTime + interval, nextTime - 120 * interval);
        time < nextTime;
        time += interval
      ) {
        result.push({
          time: new Date(time).toISOString(),
          open: previous.close,
          high: previous.close,
          low: previous.close,
          close: previous.close,
          volume: 0,
        })
      }
    }
    result.push(candle)
  }
  const latest = result.at(-1)
  if (latest) {
    const nextBucket = Math.floor(now / interval) * interval
    for (
      let time = Math.max(Date.parse(latest.time) + interval, nextBucket - 119 * interval);
      time <= nextBucket;
      time += interval
    ) {
      result.push({
        time: new Date(time).toISOString(),
        open: latest.close,
        high: latest.close,
        low: latest.close,
        close: latest.close,
        volume: 0,
      })
    }
  }
  return result.slice(-1500)
}

export function PriceChart({
  candles,
  period,
  pricePrecision,
  priceStep,
  volumeUnit,
  demo,
  unavailable,
  onLoadMoreHistory,
}: {
  readonly candles: readonly Candle[]
  readonly period: string
  readonly pricePrecision: number
  readonly priceStep: number
  readonly volumeUnit: string
  readonly demo: boolean
  readonly unavailable: boolean
  readonly onLoadMoreHistory?: () => void
}) {
  const onLoadMoreRef = useRef(onLoadMoreHistory)
  onLoadMoreRef.current = onLoadMoreHistory
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null)
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null)
  const lastPeriod = useRef<string | null>(null)
  const lastBar = useRef<{ first: number; last: number; count: number } | null>(null)
  const [hoveredTime, setHoveredTime] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [])
  const valid = prepareChartCandles(candles, period, now)
  const latest = valid.at(-1)
  const hovered = valid.find((bar) => Math.floor(Date.parse(bar.time) / 1000) === hoveredTime)
  const displayed = hovered ?? latest
  const formatPrice = (price: number) => displayPrice(price, pricePrecision)
  const zoomPrice = (factor: number) => {
    const scale = candleRef.current?.priceScale()
    const range = scale?.getVisibleRange()
    if (!scale || !range) return
    const next = zoomPriceRange(range, factor, priceStep > 0 ? priceStep : 10 ** -pricePrecision)
    if (next) scale.setVisibleRange(next)
  }

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const resolveCanvasColor = (raw: string, fallback: string) => {
      if (!raw) return fallback
      if (/^(#|rgba?\()/i.test(raw)) return raw
      try {
        const probe = document.createElement("canvas").getContext("2d")
        if (!probe) return fallback
        probe.fillStyle = "#000000"
        probe.fillStyle = raw
        const normalized = probe.fillStyle
        return /^(#|rgba?\()/i.test(normalized) ? normalized : fallback
      } catch {
        return fallback
      }
    }
    const colors = () => {
      const style = getComputedStyle(element)
      const read = (name: string, fallback: string) =>
        resolveCanvasColor(style.getPropertyValue(name).trim(), fallback)
      return {
        surface: read("--bg-void", "#05060F"),
        ink: read("--text-secondary", "#B3BBE0"),
        grid: "rgba(124, 134, 178, 0.08)",
        border: read("--border-default", "#283154"),
        up: read("--up-base", "#00E699"),
        down: read("--down-base", "#FF4D6D"),
        wickUp: read("--color-chart-wick-up", "rgba(0, 230, 153, 0.72)"),
        wickDown: read("--color-chart-wick-down", "rgba(255, 77, 109, 0.72)"),
      }
    }
    const initial = colors()
    const chart = createChart(element, {
      width: element.clientWidth,
      height: element.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: initial.surface },
        textColor: initial.ink,
        attributionLogo: true,
        panes: {
          enableResize: false,
          separatorColor: initial.border,
          separatorHoverColor: initial.border,
        },
      },
      grid: {
        vertLines: { color: "rgba(124, 134, 178, 0.08)" },
        horzLines: { color: "rgba(124, 134, 178, 0.08)" },
      },
      crosshair: {
        vertLine: { color: "rgba(0, 229, 255, 0.45)", labelBackgroundColor: "#0A0D1A" },
        horzLine: { color: "rgba(0, 229, 255, 0.45)", labelBackgroundColor: "#0A0D1A" },
      },
      rightPriceScale: { borderColor: initial.border, autoScale: true },
      localization: {
        timeFormatter: (time: Time) =>
          typeof time === "number" ? candleTime.format(time * 1000) : String(time),
      },
      timeScale: {
        tickMarkFormatter: (time: Time, type: TickMarkType) => {
          if (typeof time !== "number") return null
          const date = new Date(time * 1000)
          if (type === TickMarkType.Year) return String(date.getFullYear())
          if (type === TickMarkType.Month)
            return date.toLocaleDateString(undefined, { month: "short" })
          if (type === TickMarkType.DayOfMonth)
            return date.toLocaleDateString(undefined, { month: "2-digit", day: "2-digit" })
          return date.toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
        },
        borderColor: initial.border,
        timeVisible: true,
        secondsVisible: false,
        barSpacing: 10,
        shiftVisibleRangeOnNewBar: true,
      },
    })
    const price = chart.addSeries(CandlestickSeries, {
      upColor: initial.up,
      downColor: initial.down,
      borderVisible: true,
      borderUpColor: initial.up,
      borderDownColor: initial.down,
      wickUpColor: initial.wickUp,
      wickDownColor: initial.wickDown,
    })
    chart.addPane()
    const volume = chart.addSeries(
      HistogramSeries,
      { priceFormat: { type: "volume" }, priceScaleId: "right" },
      1,
    )
    chart.panes()[0]?.setStretchFactor(0.76)
    chart.panes()[1]?.setStretchFactor(0.24)
    // Auto-fit visible highs/lows; use more of the pane for small price movements.
    price.priceScale().applyOptions({
      scaleMargins: { top: 0.08, bottom: 0.08 },
      tickMarkDensity: 2,
    })
    volume.priceScale().applyOptions({
      visible: true,
      borderVisible: true,
      scaleMargins: { top: 0.22, bottom: 0.02 },
    })
    chart.subscribeCrosshairMove((event) => {
      setHoveredTime(typeof event.time === "number" ? event.time : null)
    })
    const handleVisibleLogicalRangeChange = (range: { from: number; to: number } | null) => {
      if (range && range.from < 10) {
        onLoadMoreRef.current?.()
      }
    }
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleVisibleLogicalRangeChange)
    chartRef.current = chart
    candleRef.current = price
    volumeRef.current = volume
    const applyTheme = () => {
      const next = colors()
      chart.applyOptions({
        layout: {
          background: { type: ColorType.Solid, color: next.surface },
          textColor: next.ink,
          panes: { separatorColor: next.border, separatorHoverColor: next.border },
        },
        grid: { vertLines: { color: next.grid }, horzLines: { color: next.grid } },
        rightPriceScale: { borderColor: next.border },
        timeScale: { borderColor: next.border },
        crosshair: { vertLine: { color: next.ink }, horzLine: { color: next.ink } },
      })
      price.applyOptions({
        upColor: next.up,
        downColor: next.down,
        borderUpColor: next.up,
        borderDownColor: next.down,
        wickUpColor: next.wickUp,
        wickDownColor: next.wickDown,
      })
    }
    const themeObserver = new MutationObserver(applyTheme)
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    })
    const resize = new ResizeObserver(() =>
      chart.applyOptions({ width: element.clientWidth, height: element.clientHeight }),
    )
    resize.observe(element)
    return () => {
      themeObserver.disconnect()
      resize.disconnect()
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleVisibleLogicalRangeChange)
      chart.remove()
      chartRef.current = null
      candleRef.current = null
      volumeRef.current = null
      lastPeriod.current = null
      lastBar.current = null
    }
  }, [])

  useEffect(() => {
    const chart = chartRef.current
    const price = candleRef.current
    const volume = volumeRef.current
    if (!chart || !price || !volume) return
    price.applyOptions({
      priceFormat: {
        type: "price",
        precision: pricePrecision,
        minMove: priceStep > 0 ? priceStep : 10 ** -pricePrecision,
      },
    })
    const volumePrecision = Math.max(
      2,
      ...valid
        .filter((candle) => candle.volume > 0)
        .map((candle) => candle.volume.toFixed(8).replace(/0+$/, "").split(".")[1]?.length ?? 0),
    )
    volume.applyOptions({
      priceFormat: {
        type: "price",
        precision: volumePrecision,
        minMove: 10 ** -volumePrecision,
      },
    })
    const bars = valid.map((candle) => ({
      time: Math.floor(Date.parse(candle.time) / 1000) as UTCTimestamp,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    }))
    const volumes = valid.map((candle) => ({
      time: Math.floor(Date.parse(candle.time) / 1000) as UTCTimestamp,
      value: Math.max(candle.volume, 0),
      color: candle.close >= candle.open ? "#4bd5a080" : "#ed667680",
    }))
    const first = Number(bars[0]?.time)
    const last = Number(bars.at(-1)?.time)
    const previous = lastBar.current
    // A closed bar can receive a delayed trade/history correction. Replace both
    // series together when any earlier candle changed, not only the latest bar.
    const displayedBars = price.data()
    const displayedVolumes = volume.data()
    const historyChanged = bars.slice(0, -1).some((bar, index) => {
      const displayed = displayedBars[index]
      const displayedVolume = displayedVolumes[index]
      return (
        !displayed ||
        !("open" in displayed) ||
        displayed.time !== bar.time ||
        displayed.open !== bar.open ||
        displayed.high !== bar.high ||
        displayed.low !== bar.low ||
        displayed.close !== bar.close ||
        !displayedVolume ||
        !("value" in displayedVolume) ||
        displayedVolume.value !== volumes[index]?.value
      )
    })
    const reset =
      historyChanged ||
      lastPeriod.current !== period ||
      !previous ||
      bars.length === 0 ||
      first !== previous.first ||
      last < previous.last ||
      bars.length < previous.count ||
      bars.length > previous.count + 1
    if (reset) {
      price.setData(bars)
      volume.setData(volumes)
    } else {
      const latestBar = bars.at(-1)
      const latestVolume = volumes.at(-1)
      if (latestBar && latestVolume) {
        price.update(latestBar)
        volume.update(latestVolume)
      }
    }
    if (bars.length > 0 && (lastPeriod.current !== period || !previous)) {
      price.priceScale().applyOptions({ autoScale: true })
      chart.timeScale().applyOptions({ barSpacing: 10, rightOffset: 2 })
      chart.timeScale().scrollToPosition(2, false)
      lastPeriod.current = period
    }
    lastBar.current = bars.length > 0 ? { first, last, count: bars.length } : null
  }, [valid, pricePrecision, priceStep, period])

  return (
    <div className="price-chart">
      <div className="chart-heading">
        <div className="chart-info">
          <div className="chart-info-time">
            <strong>
              {period} {t("Candles")}
            </strong>
            <span>
              {displayed
                ? `${hovered ? t("Selected") : t("Latest")} ${candleTime.format(Date.parse(displayed.time))}`
                : t("Waiting for trades")}
            </span>
          </div>
          {displayed ? (
            <div className="chart-ohlc">
              <span>
                {" "}
                {t("Open")} <b>{formatPrice(displayed.open)}</b>
              </span>
              <span>
                {" "}
                {t("High")} <b>{formatPrice(displayed.high)}</b>
              </span>
              <span>
                {" "}
                {t("Low")} <b>{formatPrice(displayed.low)}</b>
              </span>
              <span>
                {" "}
                {t("Close")} <b>{formatPrice(displayed.close)}</b>
              </span>
              <span>
                {" "}
                {t("Volume")} <b>{otherPrice.format(displayed.volume)}</b>
              </span>
            </div>
          ) : null}
        </div>
        <fieldset className="chart-scale-controls" aria-label={t("Price scale")}>
          <button
            type="button"
            aria-label={t("Zoom price out")}
            title={t("Zoom price out")}
            disabled={!latest}
            onClick={() => zoomPrice(1.5)}
          >
            −
          </button>
          <button
            type="button"
            aria-label={t("Zoom price in")}
            title={t("Zoom price in")}
            disabled={!latest}
            onClick={() => zoomPrice(1 / 1.5)}
          >
            +
          </button>
          <button
            type="button"
            disabled={!latest}
            onClick={() => candleRef.current?.priceScale().setAutoScale(true)}
          >
            {t("Auto scale")}
          </button>
        </fieldset>
      </div>
      <div
        ref={containerRef}
        className="chart-canvas"
        role="img"
        aria-label={tf("{p0} candlestick and volume chart", { p0: period })}
      />
      <div className="chart-volume-info" aria-live="polite">
        {" "}
        {t("Volume (")}
        {volumeUnit}
        {t(")")} <b>{displayed ? otherPrice.format(displayed.volume) : "—"}</b>
      </div>
      {(unavailable || (!demo && valid.length === 0)) && (
        <div className="chart-empty">{t("Waiting for live candles and volume")}</div>
      )}
      {demo ? <span className="chart-demo-label">{t("Demo chart")}</span> : null}
    </div>
  )
}
