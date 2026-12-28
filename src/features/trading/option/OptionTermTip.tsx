import { CircleHelp } from "lucide-react"
import { useId, useState } from "react"

/**
 * Accessible "?" toggletip using native Popover API (`popover="auto"`) for solid,
 * light-dismissable, Escape-closable explanations of option terms (IV, Delta, Theta, etc.).
 */
export function OptionTermTip({
  label,
  content,
}: {
  readonly label: string
  readonly content: string
}) {
  const id = useId()
  const [open, setOpen] = useState(false)

  return (
    <span className="option-term-tip-wrap">
      <button
        type="button"
        className="option-term-tip-trigger"
        popoverTarget={id}
        aria-label={label}
        aria-expanded={open}
        onClick={(e) => e.stopPropagation()}
      >
        <CircleHelp size={13} aria-hidden="true" />
      </button>
      <div
        id={id}
        popover="auto"
        role="tooltip"
        className="option-term-tip-popover"
        onToggle={(e) => {
          const ev = e.nativeEvent as ToggleEvent
          setOpen(ev.newState === "open")
        }}
      >
        <strong>{label}</strong>
        <p>{content}</p>
      </div>
    </span>
  )
}
