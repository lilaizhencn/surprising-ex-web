import { ChevronDown, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ApiError } from "../../api/client"
import { loadLeverageSetting, updateLeverageSetting, updatePositionMode } from "../../api/endpoints"
import { useConfirmDialog } from "../../components/ui/ConfirmDialog"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { t, tf } from "../../i18n"
import type { ProductLine } from "../../types/domain"
import "./TradingTicketControls.css"

const WARMUP_RETRY_DELAYS_MS = [350, 900, 1800] as const

export type LeverageSettings = Readonly<{
  leveragePpm: number
  maxLeveragePpm: number
  initialMarginRatePpm: number
  marginMode: "CROSS" | "ISOLATED"
}>

export function TradingTicketControls({
  userId,
  instrumentId,
  symbol,
  productLine,
  marginMode,
  positionMode,
  onChange,
  canChangeLeverage = true,
  onMarginModeChange,
  onPositionModeChange,
  onNotice,
}: {
  readonly userId: string | number | undefined
  readonly instrumentId: string
  readonly symbol?: string
  readonly productLine: ProductLine
  readonly marginMode: "CROSS" | "ISOLATED"
  readonly positionMode?: "ONE_WAY" | "HEDGE" | undefined
  readonly onChange: (value: LeverageSettings | null) => void
  readonly canChangeLeverage?: boolean
  readonly onMarginModeChange?: ((mode: "CROSS" | "ISOLATED") => void) | undefined
  readonly onPositionModeChange?: ((mode: "ONE_WAY" | "HEDGE") => void) | undefined
  readonly onNotice?: ((message: string, failed?: boolean) => void) | undefined
}) {
  const { confirm, dialog: confirmDialog } = useConfirmDialog()
  const [mode, setMode] = useState(marginMode)
  const [setting, setSetting] = useState<LeverageSettings | null>(null)
  const [draft, setDraft] = useState("")
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState("")
  const [reload, setReload] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const mounted = useRef(true)
  useEffect(() => {
    setMode(marginMode)
  }, [marginMode, productLine])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    let cancelled = false
    let retryTimer: number | undefined
    setSetting(null)
    onChange(null)
    setMessage("")
    const fetchSetting = (attempt: number) => {
      if (!userId || cancelled) return
      void loadLeverageSetting(userId, instrumentId, productLine, mode)
        .then((row) => {
          if (cancelled) return
          const value = parseSetting(row)
          setSetting(value)
          onChange(value)
        })
        .catch((error: unknown) => {
          if (cancelled) return
          const retryDelay = WARMUP_RETRY_DELAYS_MS[attempt]
          if (error instanceof ApiError && error.status === 503 && retryDelay !== undefined) {
            retryTimer = window.setTimeout(() => fetchSetting(attempt + 1), retryDelay)
            return
          }
          // Avoid popping an alarming toast on passive page load; surface errors when user retries.
          if (reload === 0) return
          const detail = error instanceof Error ? error.message : t("Settings unavailable")
          if (onNotice) onNotice(tf("{p0}: {p1}", { p0: t("Adjust leverage"), p1: detail }), true)
          else setMessage(detail)
        })
    }
    fetchSetting(0)
    return () => {
      cancelled = true
      if (retryTimer !== undefined) window.clearTimeout(retryTimer)
    }
  }, [userId, instrumentId, productLine, mode, onChange, onNotice, reload])
  const save = async () => {
    if (!userId || !setting || !canChangeLeverage) return
    if (!/^\d+$/.test(draft.trim())) {
      setMessage(t("Please enter leverage within the allowed range."))
      return
    }
    const ppm = Number(draft.trim()) * 1_000_000
    if (!Number.isSafeInteger(ppm) || ppm < 1_000_000 || ppm > setting.maxLeveragePpm) {
      setMessage(t("Please enter leverage within the allowed range."))
      return
    }
    if (ppm === setting.leveragePpm) {
      dialog.current?.close()
      return
    }
    setSaving(true)
    setMessage("")
    try {
      const row = await updateLeverageSetting(
        userId,
        instrumentId,
        productLine,
        mode,
        ppm,
        "web trading ticket",
      )
      if (!mounted.current) return
      const value = parseSetting(row)
      setSetting(value)
      onChange(value)
      dialog.current?.close()
    } catch (error) {
      if (mounted.current)
        setMessage(error instanceof Error ? error.message : t("Settings unavailable"))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }
  const savePositionMode = async (next: "ONE_WAY" | "HEDGE") => {
    if (!userId) return
    setSaving(true)
    try {
      await updatePositionMode(userId, productLine, next, "web trading ticket")
      if (!mounted.current) return
      onPositionModeChange?.(next)
      onNotice?.(t("Position mode updated."))
    } catch (error) {
      if (mounted.current) {
        onNotice?.(error instanceof Error ? error.message : t("Settings unavailable"), true)
      }
    } finally {
      if (mounted.current) setSaving(false)
    }
  }
  const showPositionMode = positionMode !== undefined && onPositionModeChange !== undefined
  return (
    <>
      <div className={`ticket-contract-settings${showPositionMode ? " has-position-mode" : ""}`}>
        <DropdownSelect
          aria-label={t("Margin mode")}
          value={mode}
          maxMenuWidth={140}
          onChange={(event) => {
            if (!saving) {
              const next = event.target.value === "ISOLATED" ? "ISOLATED" : "CROSS"
              setMode(next)
              onMarginModeChange?.(next)
            }
          }}
        >
          <option value="CROSS">{t("Cross")}</option>
          <option value="ISOLATED">{t("Isolated")}</option>
        </DropdownSelect>
        <button
          type="button"
          disabled={saving || !canChangeLeverage}
          aria-label={t("Adjust leverage")}
          onClick={() => {
            setDraft(setting ? String(setting.leveragePpm / 1_000_000) : "20")
            setMessage("")
            if (userId && !setting) setReload((value) => value + 1)
            dialog.current?.showModal()
          }}
        >
          <span>{setting ? `${setting.leveragePpm / 1_000_000}×` : "20×"}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        {showPositionMode ? (
          <DropdownSelect
            aria-label={t("Position mode")}
            value={positionMode}
            maxMenuWidth={160}
            disabled={saving || !userId}
            onChange={(event) => {
              const next: "ONE_WAY" | "HEDGE" = event.target.value === "HEDGE" ? "HEDGE" : "ONE_WAY"
              if (next === positionMode || !userId) return
              void confirm({
                title: `${t("Position mode")}: ${t(next === "HEDGE" ? "Hedge" : "One-way")}`,
                description: t(
                  "Close positions and cancel open orders before changing position mode.",
                ),
                confirmLabel: t("Confirm"),
              }).then((ok) => {
                if (ok) void savePositionMode(next)
              })
            }}
          >
            <option value="ONE_WAY">{t("One-way")}</option>
            <option value="HEDGE">{t("Hedge")}</option>
          </DropdownSelect>
        ) : null}
      </div>
      {confirmDialog}
      {message && (
        <p className="form-message negative" role="status">
          {message}
        </p>
      )}
      <dialog
        ref={dialog}
        className="leverage-dialog"
        aria-labelledby="leverage-dialog-title"
        onCancel={(event) => {
          if (saving) event.preventDefault()
        }}
      >
        <div className="leverage-dialog-heading">
          <h2 id="leverage-dialog-title">{t("Adjust leverage")}</h2>
          <button
            type="button"
            disabled={saving}
            aria-label={t("Close")}
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <p>
          {symbol || instrumentId} · {t(mode === "CROSS" ? "Cross" : "Isolated")}
        </p>
        {!setting ? (
          <div className="leverage-unavailable">
            <p>{userId ? t("Settings unavailable") : t("Log in to set leverage")}</p>
            {userId ? (
              <button type="button" onClick={() => setReload((value) => value + 1)}>
                {t("Retry")}
              </button>
            ) : (
              <a className="ticket-sign-in" href="/auth/login">
                {t("Log in to trade")}
              </a>
            )}
          </div>
        ) : (
          <>
            <p className="muted">
              {t(
                "This contract uses the same leverage for long and short positions in the selected margin mode.",
              )}
            </p>
            <label>
              {t("Leverage")} (1–{(setting?.maxLeveragePpm ?? 0) / 1_000_000}×)
              <input
                type="number"
                inputMode="numeric"
                aria-label={t("Leverage multiplier")}
                min="1"
                max={(setting?.maxLeveragePpm ?? 0) / 1_000_000}
                step="1"
                value={draft}
                disabled={saving}
                onChange={(event) => setDraft(event.target.value.replace(/[^\d]/g, ""))}
              />
            </label>
            <label className="leverage-slider-label">
              <span>{t("Drag to adjust leverage")}</span>
              <input
                type="range"
                className="sf-slider ds-control leverage-range"
                aria-label={t("Leverage slider")}
                aria-valuetext={`${Math.min(
                  Math.max(1, Math.floor(setting.maxLeveragePpm / 1_000_000)),
                  Math.max(1, Math.round(Number(draft) || 1)),
                )}×`}
                min="1"
                max={Math.max(1, Math.floor(setting.maxLeveragePpm / 1_000_000))}
                step="1"
                value={Math.min(
                  Math.max(1, Math.floor(setting.maxLeveragePpm / 1_000_000)),
                  Math.max(1, Math.round(Number(draft) || 1)),
                )}
                style={
                  {
                    "--slider-pct": `${
                      Math.max(1, Math.floor(setting.maxLeveragePpm / 1_000_000)) > 1
                        ? (
                            (Math.min(
                              Math.max(1, Math.floor(setting.maxLeveragePpm / 1_000_000)),
                              Math.max(1, Math.round(Number(draft) || 1)),
                            ) -
                              1) /
                              (Math.max(1, Math.floor(setting.maxLeveragePpm / 1_000_000)) - 1)
                          ) * 100
                        : 0
                    }%`,
                  } as React.CSSProperties
                }
                disabled={saving}
                onChange={(event) => setDraft(event.target.value.replace(/[^\d]/g, ""))}
              />
              <span className="leverage-slider-limits" aria-hidden="true">
                <span>1×</span>
                <span>{setting.maxLeveragePpm / 1_000_000}×</span>
              </span>
            </label>
            <div className="leverage-presets">
              {[1, 2, 3, 5, 10, 20, 30, 50, 100]
                .filter((n) => n * 1_000_000 <= (setting?.maxLeveragePpm ?? 0))
                .map((n) => (
                  <button
                    type="button"
                    key={n}
                    disabled={saving}
                    className={Number(draft) === n ? "active" : ""}
                    onClick={() => setDraft(String(n))}
                  >
                    {n}×
                  </button>
                ))}
            </div>
            {message && (
              <p className="form-message negative" role="alert">
                {message}
              </p>
            )}
            <div className="leverage-dialog-actions">
              <button type="button" disabled={saving} onClick={() => dialog.current?.close()}>
                {t("Cancel")}
              </button>
              <button type="button" disabled={saving} onClick={() => void save()}>
                {saving ? t("Saving…") : t("Confirm")}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  )
}

export function parseSetting(row: Record<string, unknown>): LeverageSettings {
  const value = {
    leveragePpm: Number(row["leveragePpm"]),
    maxLeveragePpm: Number(row["maxLeveragePpm"]),
    initialMarginRatePpm: Number(row["initialMarginRatePpm"]),
    marginMode: row["marginMode"],
  }
  if (
    ![value.leveragePpm, value.maxLeveragePpm, value.initialMarginRatePpm].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) ||
    value.leveragePpm > value.maxLeveragePpm ||
    (value.marginMode !== "CROSS" && value.marginMode !== "ISOLATED")
  )
    throw Error(t("Settings unavailable"))
  return { ...value, marginMode: value.marginMode }
}
