import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { restoreBrowserSession } from "./api/client"
import { App } from "./app/App"
import { initializeLocale } from "./i18n"
import { BOOT_MESSAGES, normalizeLocale } from "./i18n/locales"
import { readStoredValue } from "./lib/storage"
import "./styles/global.css"
import "./components/layout/Navigation.css"
import { PageErrorBoundary } from "./components/layout/PageErrorBoundary"
import { hasStoredSession } from "./state/session"
import { initializeTheme } from "./state/theme"

if (import.meta.env.DEV && import.meta.env.VITE_ENABLE_RENDER_DEBUG === "true") {
  void import("react-grab")
  void import("react-scan")
}

initializeTheme()

function applicationRoot(): HTMLElement {
  const element = document.getElementById("root")
  if (!element) throw new Error("Application root is missing")
  return element
}
const rootElement = applicationRoot()
let starting = false
function renderBootSpinner(label: string) {
  const shell = document.createElement("div")
  shell.className = "boot-shell"
  shell.setAttribute("role", "status")
  const spinner = document.createElement("progress")
  spinner.className = "loading-spinner"
  spinner.setAttribute("aria-label", label)
  shell.append(spinner)
  rootElement.replaceChildren(shell)
}
async function start() {
  if (starting) return
  starting = true
  const messages = BOOT_MESSAGES[normalizeLocale(readStoredValue("surprising-ex.language"))]
  const spinnerTimer = window.setTimeout(() => {
    renderBootSpinner(messages.loading)
  }, 180)
  try {
    await initializeLocale()
  } catch {
    window.clearTimeout(spinnerTimer)
    const shell = document.createElement("div")
    shell.className = "boot-shell boot-shell-error"
    const text = document.createElement("p")
    text.textContent = messages.error
    const retry = document.createElement("button")
    retry.type = "button"
    retry.className = "button button-outline"
    retry.textContent = messages.retry
    retry.onclick = () => {
      void start()
    }
    shell.append(text, retry)
    rootElement.replaceChildren(shell)
    starting = false
    return
  }
  if (hasStoredSession()) {
    await restoreBrowserSession()
  }
  window.clearTimeout(spinnerTimer)
  createRoot(rootElement).render(
    <StrictMode>
      <PageErrorBoundary>
        <App />
      </PageErrorBoundary>
    </StrictMode>,
  )
}
void start()
