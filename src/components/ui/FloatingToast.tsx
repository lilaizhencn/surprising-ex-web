import { AlertCircle, CheckCircle2 } from "lucide-react"
import { useEffect } from "react"
import { createPortal } from "react-dom"

export type FloatingToastData = {
  readonly id: number
  readonly message: string
  readonly tone: "error" | "success" | "info"
}

export function FloatingToast({
  toast,
  onDismiss,
  durationMs = 4000,
}: {
  readonly toast: FloatingToastData | null
  readonly onDismiss: () => void
  readonly durationMs?: number
}) {
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(onDismiss, durationMs)
    return () => window.clearTimeout(timer)
  }, [toast, durationMs, onDismiss])

  if (!toast || typeof document === "undefined") return null

  return createPortal(
    <div
      className={`floating-top-toast tone-${toast.tone}`}
      role={toast.tone === "error" ? "alert" : "status"}
      aria-live={toast.tone === "error" ? "assertive" : "polite"}
    >
      <span className="floating-top-toast-icon" aria-hidden="true">
        {toast.tone === "success" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
      </span>
      <span>{toast.message}</span>
    </div>,
    document.body,
  )
}
