import { Download, FileText, ImageIcon, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { type C2cAttachment, loadC2cAttachment } from "../../api/c2c"
import { Button } from "../../components/ui/Primitives"
import { t } from "../../i18n"

export function ChatAttachment({
  owner,
  attachment,
}: {
  readonly owner: string
  readonly attachment: C2cAttachment
}) {
  const root = useRef<HTMLDivElement>(null)
  const [activated, setActivated] = useState(false)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [url, setUrl] = useState("")
  const [error, setError] = useState("")
  const [attempt, setAttempt] = useState(0)
  const image = attachment.contentType.toLowerCase().startsWith("image/")

  useEffect(() => {
    if (activated) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setActivated(true)
          observer.disconnect()
        }
      },
      { rootMargin: "200px" },
    )
    if (root.current) observer.observe(root.current)
    return () => observer.disconnect()
  }, [activated])

  useEffect(() => {
    if (!activated) return
    const abort = new AbortController()
    let objectUrl = ""
    setError("")
    void loadC2cAttachment(owner, attachment.attachmentId, abort.signal)
      .then((blob) => {
        if (abort.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch((failure: unknown) => {
        if (!abort.signal.aborted)
          setError(failure instanceof Error ? failure.message : t("Unable to load attachment."))
      })
    return () => {
      abort.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [owner, attachment.attachmentId, activated, attempt])

  useEffect(() => {
    if (!lightboxOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightboxOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [lightboxOpen])

  return (
    <div ref={root} className={`c2c-attachment ${image ? "c2c-attachment-image" : ""}`}>
      {image && url ? (
        <button
          type="button"
          className="c2c-image-preview-btn"
          aria-label={t("Open image")}
          onClick={() => setLightboxOpen(true)}
        >
          <img src={url} alt={attachment.name} decoding="async" />
        </button>
      ) : (
        <div className="c2c-file-placeholder">
          {image ? <ImageIcon size={22} /> : <FileText size={22} />}
        </div>
      )}
      <div className="c2c-attachment-foot">
        <span className="c2c-attachment-name" title={attachment.name}>
          {attachment.name}
        </span>
        {error ? (
          <Button tone="outline" onClick={() => setAttempt((n) => n + 1)}>
            {t("Retry")}
          </Button>
        ) : url ? (
          <a className="c2c-download" href={url} download={attachment.name}>
            <Download size={13} aria-hidden="true" />
            {t("Download")}
          </a>
        ) : (
          <small>{t("Loading attachment…")}</small>
        )}
      </div>
      {error ? (
        <span className="c2c-error" role="alert">
          {error}
        </span>
      ) : null}
      {lightboxOpen && url ? (
        <div className="c2c-lightbox-backdrop">
          <button
            type="button"
            className="c2c-lightbox-dismiss"
            aria-label={t("Close")}
            onClick={() => setLightboxOpen(false)}
          />
          <div
            className="c2c-lightbox-card"
            role="dialog"
            aria-modal="true"
            aria-label={attachment.name}
          >
            <button
              type="button"
              className="c2c-lightbox-close"
              aria-label={t("Close")}
              onClick={() => setLightboxOpen(false)}
            >
              <X size={18} aria-hidden="true" />
            </button>
            <img src={url} alt={attachment.name} />
            <div className="c2c-lightbox-bar">
              <span>{attachment.name}</span>
              <a className="c2c-download" href={url} download={attachment.name}>
                <Download size={14} aria-hidden="true" />
                {t("Download")}
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
