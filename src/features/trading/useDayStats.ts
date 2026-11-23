import { useEffect, useRef, useState } from "react"
import { loadDaySummary } from "../../api/endpoints"
import { type ApiCandle, CandleSchema } from "../../api/types"
import type { RealtimeState } from "../../hooks/useRealtime"
import type { WsEnvelope } from "../../realtime"
import type { ProductLine } from "../../types/domain"

const DAY = 86_400_000
const SUMMARY_REFRESH_MS = 60_000

// The minute window is a display projection of server aggregates, never of chart bars.
// Absolute bucket replacements avoid double-counting volume on repeated WS updates.
export function mergeDayWindow(
  previous: readonly ApiCandle[],
  incoming: readonly ApiCandle[],
  now: number,
): readonly ApiCandle[] {
  const cutoff = Math.floor(now / 60_000) * 60_000 - DAY
  const buckets = new Map(previous.map((row) => [Date.parse(row.openTime), row]))
  for (const row of incoming) {
    const time = Date.parse(row.openTime)
    const old = buckets.get(time)
    const sequence = String(row["lastSequence"] ?? "")
    const oldSequence = String(old?.["lastSequence"] ?? "")
    if (
      old &&
      /^\d+$/.test(sequence) &&
      /^\d+$/.test(oldSequence) &&
      BigInt(sequence) < BigInt(oldSequence)
    )
      continue
    buckets.set(time, row)
  }
  return [...buckets.entries()]
    .filter(([time]) => time >= cutoff && time <= now)
    .sort(([left], [right]) => left - right)
    .map(([, row]) => row)
}

export function summarizeDayWindow(rows: readonly ApiCandle[], now: number) {
  const window = mergeDayWindow(rows, [], now)
  const first = window[0],
    last = window.at(-1)
  if (!first || !last) return null
  const open = Number(first.openPrice),
    close = Number(last.closePrice)
  return {
    open,
    close,
    high: Math.max(...window.map((row) => Number(row.highPrice))),
    low: Math.min(...window.map((row) => Number(row.lowPrice))),
    volume: window.reduce((sum, row) => sum + Number(row.baseVolume ?? 0), 0),
    quoteVolume: window.every((row) => row.quoteVolume !== undefined)
      ? window.reduce((sum, row) => sum + Number(row.quoteVolume), 0)
      : null,
    change: open > 0 ? ((close - open) / open) * 100 : null,
  }
}

export function useDayStats(
  instrumentId: string | undefined,
  productLine: ProductLine,
  events: readonly WsEnvelope[],
  connection: RealtimeState,
) {
  const key = `${productLine}:${instrumentId ?? ""}`
  const [summary, setSummary] = useState<{
    key: string
    value: ReturnType<typeof summarizeDayWindow>
  }>({ key: "", value: null })
  const [recovery, setRecovery] = useState(0)
  const latestMinute = useRef<WsEnvelope | undefined>(undefined)
  const wasLive = useRef(false)
  const needsRecovery = useRef(false)

  useEffect(() => {
    if (connection === "live") {
      if (needsRecovery.current) setRecovery((value) => value + 1)
      needsRecovery.current = false
      wasLive.current = true
    } else if (wasLive.current) needsRecovery.current = true
  }, [connection])

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setSummary({ key, value: null })

    const fetchSummary = () => {
      if (!instrumentId) return
      void loadDaySummary(instrumentId, productLine, controller.signal)
        .then((data) => {
          if (cancelled || !data) return
          const open = data.open ?? 0
          const close = data.close ?? 0
          setSummary({
            key,
            value: {
              open,
              close,
              high: data.high ?? close,
              low: data.low ?? close,
              volume: data.volume ?? 0,
              quoteVolume: data.quoteVolume ?? null,
              change: data.change ?? (open > 0 ? ((close - open) / open) * 100 : null),
            },
          })
        })
        .catch(() => {
          // Keep last known summary on transient network errors.
        })
    }

    fetchSummary()
    const timer = window.setInterval(fetchSummary, SUMMARY_REFRESH_MS)
    return () => {
      cancelled = true
      controller.abort()
      window.clearInterval(timer)
    }
  }, [instrumentId, productLine, key, recovery])

  useEffect(() => {
    const updates = events.flatMap((event) => {
      if (
        event.op !== "event" ||
        event.productLine !== productLine ||
        event.instrumentId !== instrumentId ||
        event.channel !== "candles" ||
        event.period !== "1m"
      )
        return []
      if (latestMinute.current === event) return []
      latestMinute.current = event
      const parsed = CandleSchema.safeParse(event.data)
      return parsed.success ? [parsed.data] : []
    })
    if (updates.length === 0) return
    setSummary((prev) => {
      if (prev.key !== key || !prev.value) return prev
      let { high, low, close } = prev.value
      const { open, volume, quoteVolume } = prev.value
      for (const candle of updates) {
        const cHigh = Number(candle.highPrice)
        const cLow = Number(candle.lowPrice)
        const cClose = Number(candle.closePrice)
        if (Number.isFinite(cHigh)) high = Math.max(high, cHigh)
        if (Number.isFinite(cLow)) low = Math.min(low, cLow)
        if (Number.isFinite(cClose)) close = cClose
      }
      return {
        key,
        value: {
          open,
          close,
          high,
          low,
          volume,
          quoteVolume,
          change: open > 0 ? ((close - open) / open) * 100 : prev.value.change,
        },
      }
    })
  }, [events, instrumentId, productLine, key])

  return summary.key === key ? summary.value : null
}
