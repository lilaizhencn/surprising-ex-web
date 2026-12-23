// A stale entry module or one of its static imports can fail before React starts.
window.addEventListener(
  "error",
  (event) => {
    const script = event.target
    if (!(script instanceof HTMLScriptElement) || script.type !== "module") return
    const url = new URL(script.src, location.href)
    const root = document.getElementById("root")
    if (
      url.origin !== location.origin ||
      !url.pathname.startsWith("/assets/") ||
      !root ||
      root.hasChildNodes()
    )
      return

    try {
      const key = "surprising-ex.boot-retry"
      const now = Date.now()
      if (now - Number(sessionStorage.getItem(key)) > 60000) {
        sessionStorage.setItem(key, String(now))
        location.reload()
        return
      }
    } catch {
      // Without session storage only offer an explicit retry.
    }
    const retry = document.createElement("button")
    retry.type = "button"
    retry.textContent = navigator.language.startsWith("zh")
      ? "页面加载失败，点击重试"
      : "Page failed to load. Retry"
    retry.onclick = () => location.reload()
    root.replaceChildren(retry)
  },
  true,
)
