import { Paperclip, Send, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import {
  type C2cAttachment,
  type C2cConversation,
  type C2cMessage,
  type C2cSend,
  loadC2cQuickReplies,
  recoverC2cAttachment,
  uploadC2cAttachment,
} from "../../api/c2c"
import { ApiError } from "../../api/client"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { FloatingToast, type FloatingToastData } from "../../components/ui/FloatingToast"
import { Button, IconButton } from "../../components/ui/Primitives"
import { t, useLocale } from "../../i18n"
import { deliverMessage, forgetMessage, pendingMessage, rememberMessage } from "./pendingMessage"

const MAX_IMAGE_EDGE = 1600
const COMPRESS_THRESHOLD_BYTES = 250 * 1024

/** Zero-dependency canvas image compression before chat attachment upload. */
async function compressImageIfNeeded(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size <= COMPRESS_THRESHOLD_BYTES) return file
  try {
    const url = URL.createObjectURL(file)
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error("decode failed"))
      el.src = url
    })
    URL.revokeObjectURL(url)
    const { naturalWidth: w, naturalHeight: h } = img
    if (!w || !h) return file
    const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(w, h))
    const targetW = Math.max(1, Math.round(w * scale))
    const targetH = Math.max(1, Math.round(h * scale))
    const canvas = document.createElement("canvas")
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext("2d")
    if (!ctx) return file
    ctx.drawImage(img, 0, 0, targetW, targetH)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.82),
    )
    if (!blob || blob.size >= file.size) return file
    const baseName = file.name.replace(/\.[^.]+$/, "") || "image"
    return new File([blob], `${baseName}.jpg`, {
      type: "image/jpeg",
      lastModified: file.lastModified,
    })
  } catch {
    return file
  }
}

export function ChatComposer({
  owner,
  conversation,
  onSent,
}: {
  readonly owner: string
  readonly conversation: C2cConversation
  readonly onSent: (message: C2cMessage) => void
}) {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")
  const id = conversation.conversationId
  const [pending, setPending] = useState<C2cSend | null>(() => pendingMessage(owner, id))
  const [text, setText] = useState(() => pending?.text ?? "")
  const [attachment, setAttachment] = useState<C2cAttachment | null>(null)
  const [upload, setUpload] = useState<{ id: string; file: File } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)
  const [toast, setToast] = useState<FloatingToastData | null>(null)
  const [replies, setReplies] = useState<{ replyId: string; text: string }[]>([])
  const alive = useRef(true)
  const busy = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const notifyError = (message: string) => {
    setToast({ id: Date.now(), message, tone: "error" })
  }

  useEffect(() => {
    alive.current = true
    const abort = new AbortController()
    void loadC2cQuickReplies(owner, abort.signal)
      .then((page) => {
        if (!abort.signal.aborted) setReplies(page.items)
      })
      .catch(() => {})
    return () => {
      alive.current = false
      abort.abort()
    }
  }, [owner])

  const send = async () => {
    if (busy.current || uploading || (!pending && !text.trim() && !attachment)) return
    const message = pending ?? {
      requestId: crypto.randomUUID(),
      text: text.trim(),
      attachmentId: attachment?.attachmentId ?? null,
    }
    busy.current = true
    setSending(true)
    try {
      rememberMessage(owner, id, message)
      setPending(message)
      const result = await deliverMessage(owner, id, message, pending !== null)
      forgetMessage(owner, id)
      if (alive.current) {
        setText("")
        setAttachment(null)
        setUpload(null)
        setPending(null)
        onSent(result)
      }
    } catch (failure) {
      if (!alive.current) return
      if (
        !pending &&
        failure instanceof ApiError &&
        [400, 403, 404, 409, 413, 415, 422].includes(failure.status)
      ) {
        forgetMessage(owner, id)
        setPending(null)
      }
      notifyError(failure instanceof Error ? failure.message : t("Unable to send message."))
    } finally {
      busy.current = false
      if (alive.current) setSending(false)
    }
  }

  const attach = async (candidate: { id: string; file: File }, retry = false) => {
    if (busy.current || uploading) return
    setUploading(true)
    try {
      if (retry) {
        const recovered = await recoverC2cAttachment(owner, candidate.id)
        if (recovered.status === "READY") {
          if (alive.current) {
            setAttachment(recovered)
            setUpload(null)
          }
          return
        }
      }
      const preparedFile = retry ? candidate.file : await compressImageIfNeeded(candidate.file)
      const result = await uploadC2cAttachment(owner, conversation, candidate.id, preparedFile)
      if (alive.current) {
        setAttachment(result)
        setUpload(null)
      }
    } catch (failure) {
      if (alive.current) {
        setUpload(candidate)
        const isStorageDown =
          failure instanceof ApiError && (failure.status === 503 || failure.status === 502)
        notifyError(
          isStorageDown
            ? isZh
              ? "图片上传服务暂不可用，请稍后重试"
              : "Attachment upload is temporarily unavailable."
            : failure instanceof Error
              ? failure.message
              : t("Unable to upload attachment."),
        )
      }
    } finally {
      if (alive.current) setUploading(false)
    }
  }

  const selectFile = (file: File | undefined) => {
    if (!file) return
    if (
      !file.size ||
      file.size > 10 * 1024 * 1024 ||
      !["image/jpeg", "image/png", "application/pdf"].includes(file.type)
    ) {
      notifyError(t("Choose a JPG, PNG or PDF up to 10 MB."))
      return
    }
    const candidate = { id: crypto.randomUUID(), file }
    setUpload(candidate)
    void attach(candidate)
  }

  return (
    <form
      className="c2c-composer"
      onSubmit={(event) => {
        event.preventDefault()
        void send()
      }}
    >
      <FloatingToast toast={toast} onDismiss={() => setToast(null)} />

      {replies.length > 0 ? (
        <div className="c2c-quick-reply">
          <span>{t("Quick replies")}</span>
          <DropdownSelect
            aria-label={t("Quick replies")}
            value=""
            disabled={pending !== null}
            onChange={(event) => setText(event.target.value)}
          >
            <option value="">{t("Choose a reply")}</option>
            {replies.map((reply) => (
              <option key={reply.replyId} value={reply.text}>
                {reply.text}
              </option>
            ))}
          </DropdownSelect>
        </div>
      ) : null}

      {pending ? (
        <div className="c2c-notice" role="status">
          {t("Delivery is unconfirmed. Retry checks the original request first.")}
        </div>
      ) : null}

      {attachment || upload ? (
        <div className="c2c-selected-file">
          <Paperclip size={14} aria-hidden="true" />
          <span className="c2c-selected-file-name">{attachment?.name ?? upload?.file.name}</span>
          {uploading ? (
            <small>{t("Uploading…")}</small>
          ) : upload ? (
            <button
              type="button"
              className="c2c-retry-upload-btn"
              onClick={() => void attach(upload, true)}
            >
              {t("Retry upload")}
            </button>
          ) : (
            <small className="c2c-file-ready">{t("Ready")}</small>
          )}
          <IconButton
            label={t("Remove attachment")}
            disabled={sending || uploading || pending !== null}
            onClick={() => {
              setAttachment(null)
              setUpload(null)
            }}
          >
            <X size={14} />
          </IconButton>
        </div>
      ) : null}

      <div className="c2c-compose-box">
        <button
          type="button"
          className="c2c-attach-btn"
          aria-label={t("Attach a file")}
          title={t("Attach a file")}
          disabled={pending !== null || uploading || sending}
          onClick={() => fileInput.current?.click()}
        >
          <Paperclip size={16} aria-hidden="true" />
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,application/pdf"
          hidden
          onChange={(event) => {
            selectFile(event.target.files?.[0])
            event.target.value = ""
          }}
        />
        <textarea
          aria-label={t("Message")}
          placeholder={t("Write a message…")}
          value={text}
          maxLength={4000}
          rows={1}
          disabled={pending !== null || sending}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void send()
            }
          }}
        />
        <Button
          type="submit"
          className="c2c-send-btn"
          loading={sending}
          disabled={uploading || (!pending && !text.trim() && !attachment)}
        >
          <Send size={14} aria-hidden="true" />
          <span>{pending ? t("Check and retry") : t("Send")}</span>
        </Button>
      </div>
    </form>
  )
}
