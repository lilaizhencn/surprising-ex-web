import {
  BookOpen,
  Building2,
  Car,
  Check,
  Crown,
  FileBadge,
  FileCheck,
  IdCard,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { submitKyc, uploadKycDocument } from "../../api/endpoints"
import { type Country, deleteKycDraft, loadCountries } from "../../api/kyc"
import { DatePicker } from "../../components/ui/DatePicker"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { Button, Field } from "../../components/ui/Primitives"
import { t, useLocale } from "../../i18n"
import { contentLocale } from "../../i18n/locales"
import "./KycApplicationForm.css"

type Row = Awaited<ReturnType<typeof submitKyc>>
type RecognizedInfo = {
  readonly country?: string | null | undefined
  readonly documentType?: string | null | undefined
  readonly documentIssuedOn?: string | null | undefined
  readonly documentExpiresOn?: string | null | undefined
  readonly addressIssuedOn?: string | null | undefined
  readonly source?: string | null | undefined
}
type UploadedDocument = {
  id: string
  name: string
  file: File
  recognized?: RecognizedInfo | null | undefined
}
type Slot = {
  type: string
  title: string
  key?: string
}

const DOC_OPTIONS = [
  { value: "ID_CARD", label: "Identity card", icon: IdCard },
  { value: "PASSPORT", label: "Passport", icon: BookOpen },
  { value: "DRIVING_LICENSE", label: "Driving licence", icon: Car },
  { value: "RESIDENCE_PERMIT", label: "Residence permit", icon: FileBadge },
] as const

const LEVEL_META: Record<string, { label: string; icon: typeof Shield }> = {
  BASIC: { label: "Basic", icon: Shield },
  STANDARD: { label: "Standard", icon: ShieldCheck },
  ENHANCED: { label: "Enhanced", icon: Crown },
}

export function KycApplicationForm({
  provider,
  verificationOptions,
  onSubmitted,
}: {
  readonly provider: string
  readonly verificationOptions: readonly { applicantType: string; kycLevel: string }[]
  readonly onSubmitted: (response: Row) => void
}) {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")
  const regionNames = useMemo(
    () => new Intl.DisplayNames([contentLocale(locale)], { type: "region" }),
    [locale],
  )
  const applicantTypes = useMemo(() => {
    const seen = new Set<string>()
    const list: string[] = []
    for (const option of verificationOptions) {
      if (!seen.has(option.applicantType)) {
        seen.add(option.applicantType)
        list.push(option.applicantType)
      }
    }
    return list
  }, [verificationOptions])

  const defaultApplicant = applicantTypes.includes("INDIVIDUAL")
    ? "INDIVIDUAL"
    : (applicantTypes[0] ?? "")
  const defaultLevel =
    verificationOptions.find((o) => o.applicantType === defaultApplicant)?.kycLevel ?? ""

  const [countries, setCountries] = useState<Country[]>([])
  const [country, setCountry] = useState("")
  const [type, setType] = useState("ID_CARD")
  const [applicant, setApplicant] = useState(defaultApplicant)
  const [level, setLevel] = useState(defaultLevel)
  const [proof, setProof] = useState("")
  const [expiry, setExpiry] = useState("")
  const [documentIssued, setDocumentIssued] = useState("")
  const [issued, setIssued] = useState("")
  const [autoFilledFields, setAutoFilledFields] = useState<string[]>([])
  const [files, setFiles] = useState<Record<string, UploadedDocument>>({})
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [loadingFiles, setLoadingFiles] = useState(0)
  const [countryError, setCountryError] = useState("")
  const countryRequest = useRef<AbortController | null>(null)
  const [countryLoading, setCountryLoading] = useState(true)
  const manual = provider === "SELF"
  const submitting = useRef(false)
  const fileOperations = useRef(0)
  const lifetime = useRef<AbortController | null>(null)

  useEffect(() => {
    const abort = new AbortController()
    lifetime.current = abort
    return () => abort.abort()
  }, [])

  const reloadCountries = useCallback(() => {
    countryRequest.current?.abort()
    const abort = new AbortController()
    countryRequest.current = abort
    setCountryError("")
    setCountryLoading(true)
    void loadCountries(abort.signal)
      .then(
        (value) => {
          if (!abort.signal.aborted) setCountries(value)
        },
        (reason) => {
          if (!abort.signal.aborted) setCountryError(readError(reason))
        },
      )
      .finally(() => {
        if (!abort.signal.aborted) setCountryLoading(false)
      })
  }, [])

  useEffect(() => {
    reloadCountries()
    return () => countryRequest.current?.abort()
  }, [reloadCountries])

  const levelsForApplicant = useMemo(
    () => verificationOptions.filter((option) => option.applicantType === applicant),
    [verificationOptions, applicant],
  )

  const slots: Slot[] =
    type === "ID_CARD"
      ? [
          { type: "ID_CARD_FRONT", title: "Identity card — front" },
          { type: "ID_CARD_BACK", title: "Identity card — back" },
          { type: "ID_CARD_SELFIE", title: "Photo holding your identity card" },
        ]
      : type === "PASSPORT"
        ? [{ type: "PASSPORT", title: "Passport — personal details page" }]
        : type
          ? [
              {
                type: `${type}_FRONT`,
                title:
                  type === "DRIVING_LICENSE"
                    ? "Driving licence — front"
                    : "Residence permit — front",
              },
              {
                type: `${type}_BACK`,
                title:
                  type === "DRIVING_LICENSE" ? "Driving licence — back" : "Residence permit — back",
              },
            ]
          : []
  if (level && level !== "BASIC" && proof) {
    slots.push({
      type: "ADDRESS_PROOF",
      key: `ADDRESS_PROOF_${proof}`,
      title:
        proof === "UTILITY_BILL"
          ? "Utility bill"
          : proof === "BANK_STATEMENT"
            ? "Bank statement"
            : "Government residence certificate",
    })
  }
  if (applicant === "BUSINESS") {
    slots.push({
      type: "BUSINESS_LICENSE",
      title: "Business registration certificate",
    })
  }
  if (type && level === "ENHANCED" && type !== "ID_CARD") {
    slots.push({
      type: "FACE_IMAGE",
      title: "Face photograph",
    })
  }

  const today = new Date().toISOString().slice(0, 10)
  const oldest = new Date(`${today}T00:00:00Z`)
  const day = oldest.getUTCDate()
  oldest.setUTCDate(1)
  oldest.setUTCMonth(oldest.getUTCMonth() - 3)
  const last = new Date(Date.UTC(oldest.getUTCFullYear(), oldest.getUTCMonth() + 1, 0)).getUTCDate()
  oldest.setUTCDate(Math.min(day, last))
  const oldestStr = oldest.toISOString().slice(0, 10)

  const applyRecognized = useCallback(
    (recognized: RecognizedInfo | null | undefined) => {
      if (!recognized) return
      const filled: string[] = []
      if (recognized.country && !country && countries.some((c) => c.code === recognized.country)) {
        setCountry(recognized.country)
        filled.push(isZh ? "国家/地区" : "Country")
      }
      if (recognized.documentIssuedOn && !documentIssued && recognized.documentIssuedOn <= today) {
        setDocumentIssued(recognized.documentIssuedOn)
        filled.push(isZh ? "签发日期" : "Issue date")
      }
      if (recognized.documentExpiresOn && !expiry && recognized.documentExpiresOn >= today) {
        setExpiry(recognized.documentExpiresOn)
        filled.push(isZh ? "有效期" : "Expiry date")
      }
      if (
        recognized.addressIssuedOn &&
        !issued &&
        recognized.addressIssuedOn >= oldestStr &&
        recognized.addressIssuedOn <= today
      ) {
        setIssued(recognized.addressIssuedOn)
        filled.push(isZh ? "地址证明日期" : "Address date")
      }
      if (filled.length > 0) {
        setAutoFilledFields((prev) => Array.from(new Set([...prev, ...filled])))
      }
    },
    [country, countries, documentIssued, expiry, issued, isZh, oldestStr, today],
  )

  const submit = async () => {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || submitting.current || fileOperations.current > 0) return
    setError("")
    if (!countries.some((row) => row.code === country)) {
      setError(t("Select a country or region."))
      return
    }
    if (
      !type ||
      !verificationOptions.some(
        (option) => option.applicantType === applicant && option.kycLevel === level,
      ) ||
      (manual && level !== "BASIC" && !proof)
    ) {
      setError(t("Choose the applicant, verification level and required document types."))
      return
    }
    if (manual && (!expiry || expiry < today)) {
      setError(t("Your identity document must not be expired."))
      return
    }
    if (
      manual &&
      type === "ID_CARD" &&
      (!documentIssued || documentIssued > today || documentIssued > expiry)
    ) {
      setError(t("Identity card issue date must be on or before today and not after expiry."))
      return
    }
    if (manual && level !== "BASIC" && (!issued || issued < oldestStr || issued > today)) {
      setError(t("Address proof must be issued within the last three months."))
      return
    }
    if (manual && slots.some((slot) => !files[slot.key ?? slot.type])) {
      setError(t("Upload every required document before submitting."))
      return
    }
    submitting.current = true
    setBusy(true)
    try {
      const result = await submitKyc(
        {
          applicantType: applicant,
          kycLevel: level,
          country,
          documentType: type,
          provider,
          documentIds: manual ? slots.map((slot) => files[slot.key ?? slot.type]?.id) : [],
          documentExpiresOn: manual ? expiry : null,
          documentIssuedOn: manual && type === "ID_CARD" ? documentIssued : null,
          addressIssuedOn: manual && level !== "BASIC" ? issued : null,
          faceVerificationStatus: level === "ENHANCED" ? "PENDING" : "NOT_REQUIRED",
        },
        signal,
      )
      if (!signal.aborted) onSubmitted(result)
    } catch (reason) {
      if (!signal.aborted) setError(readError(reason))
    } finally {
      submitting.current = false
      if (!signal.aborted) setBusy(false)
    }
  }

  function renderSlots(items: Slot[]) {
    return items.length ? (
      <div className="kyc-upload-grid">
        {items.map((slot) => {
          const key = slot.key ?? slot.type
          return (
            <DocumentSlot
              key={key}
              slot={slot}
              file={files[key]}
              isZh={isZh}
              onBusy={(delta) => {
                fileOperations.current += delta
                if (!lifetime.current?.signal.aborted) setLoadingFiles(fileOperations.current)
              }}
              onChange={(file) => {
                if (lifetime.current?.signal.aborted) return
                setFiles((current) => {
                  const next = { ...current }
                  if (file) next[key] = file
                  else delete next[key]
                  return next
                })
                if (file?.recognized) {
                  applyRecognized(file.recognized)
                }
              }}
            />
          )
        })}
      </div>
    ) : null
  }

  return (
    <form
      className="kyc-application"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <fieldset disabled={busy || loadingFiles > 0 || countryLoading}>
        <section className="kyc-section">
          <div className="kyc-section-head">
            <h2>{t("Application details")}</h2>
          </div>

          <div className="kyc-selector-grid">
            <div className="kyc-selector-group">
              <span className="kyc-field-label">{t("Applicant type")}</span>
              <div className="kyc-option-cards cols-2">
                {applicantTypes.map((item) => {
                  const active = applicant === item
                  const Icon = item === "BUSINESS" ? Building2 : UserRound
                  return (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={active}
                      className={`kyc-option-card${active ? " is-active" : ""}`}
                      onClick={() => {
                        setApplicant(item)
                        const firstLevel =
                          verificationOptions.find((o) => o.applicantType === item)?.kycLevel ?? ""
                        setLevel(firstLevel)
                      }}
                    >
                      <Icon size={16} aria-hidden="true" />
                      <span>{t(item === "BUSINESS" ? "Business" : "Individual")}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="kyc-selector-group">
              <span className="kyc-field-label">{t("Verification level")}</span>
              <div className="kyc-option-cards">
                {levelsForApplicant.map((option) => {
                  const active = level === option.kycLevel
                  const meta = LEVEL_META[option.kycLevel] ?? {
                    label: option.kycLevel,
                    icon: Shield,
                  }
                  const Icon = meta.icon
                  return (
                    <button
                      key={option.kycLevel}
                      type="button"
                      aria-pressed={active}
                      className={`kyc-option-card${active ? " is-active" : ""}`}
                      onClick={() => setLevel(option.kycLevel)}
                    >
                      <Icon size={15} aria-hidden="true" />
                      <span>{t(meta.label)}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="kyc-country-row">
            <Field label={t("Country or region")}>
              <DropdownSelect
                value={country}
                onChange={(event) => setCountry(event.target.value)}
                aria-label={t("Country or region")}
                searchable
                searchPlaceholder={t("Search by country name")}
                noResultsLabel={t("No matches")}
                maxMenuWidth={320}
              >
                <option value="">{t("Select a country or region.")}</option>
                {countries.map((row) => (
                  <option
                    key={row.code}
                    value={row.code}
                    data-search={`${row.code} ${row.names.en} ${row.names.zh}`}
                  >{`${row.flag} ${locale === "en" || locale === "zh" ? row.names[locale] : regionNames.of(row.code)}`}</option>
                ))}
              </DropdownSelect>
            </Field>
          </div>
          {countryError ? (
            <p role="alert" className="inline-error">
              {countryError}{" "}
              <button type="button" onClick={reloadCountries}>
                {t("Retry")}
              </button>
            </p>
          ) : null}
        </section>

        <section className="kyc-section">
          <div className="kyc-section-head">
            <h2>{t("Identity document")}</h2>
            {autoFilledFields.length > 0 ? (
              <span className="kyc-autofill-pill">
                <Sparkles size={12} aria-hidden="true" />
                {isZh
                  ? `已自动识别回填：${autoFilledFields.join("、")}`
                  : `Auto-filled: ${autoFilledFields.join(", ")}`}
              </span>
            ) : null}
          </div>

          <div className="kyc-doc-type-grid">
            {DOC_OPTIONS.map((opt) => {
              const active = type === opt.value
              const Icon = opt.icon
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  className={`kyc-option-card${active ? " is-active" : ""}`}
                  onClick={() => {
                    setType(opt.value)
                    setExpiry("")
                    setDocumentIssued("")
                  }}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{t(opt.label)}</span>
                </button>
              )
            })}
          </div>

          {manual ? renderSlots(slots.filter((slot) => slot.type !== "ADDRESS_PROOF")) : null}

          {manual && type ? (
            <div className="kyc-date-grid">
              {type === "ID_CARD" ? (
                <Field label={t("Document issue date")}>
                  <DatePicker
                    label={t("Document issue date")}
                    value={documentIssued}
                    onChange={setDocumentIssued}
                    min="1900-01-01"
                    max={expiry && expiry < today ? expiry : today}
                  />
                </Field>
              ) : null}
              <Field label={t("Document expiry date")}>
                <DatePicker
                  label={t("Document expiry date")}
                  value={expiry}
                  onChange={setExpiry}
                  min={today}
                />
              </Field>
            </div>
          ) : null}
        </section>

        {manual && level && level !== "BASIC" ? (
          <section className="kyc-section">
            <div className="kyc-section-head">
              <h2>{t("Proof of address")}</h2>
            </div>
            <div className="kyc-date-grid">
              <Field label={t("Address proof type")}>
                <DropdownSelect
                  aria-label={t("Address proof type")}
                  value={proof}
                  searchable
                  searchPlaceholder={t("Search address proof")}
                  noResultsLabel={t("No matches")}
                  maxMenuWidth={300}
                  onChange={(event) => {
                    setProof(event.target.value)
                    setIssued("")
                  }}
                >
                  <option value="">{t("Select an address proof")}</option>
                  <option value="UTILITY_BILL" data-search="utility bill 水电 燃气 账单">
                    {t("Utility bill")}
                  </option>
                  <option value="BANK_STATEMENT" data-search="bank statement 银行 对账单 流水">
                    {t("Bank statement")}
                  </option>
                  <option
                    value="RESIDENCE_CERTIFICATE"
                    data-search="government residence certificate 居住证明 居住证 政府"
                  >
                    {t("Government residence certificate")}
                  </option>
                </DropdownSelect>
              </Field>
              {proof ? (
                <Field label={t("Proof of address issue date")}>
                  <DatePicker
                    label={t("Proof of address issue date")}
                    value={issued}
                    onChange={setIssued}
                    min={oldestStr}
                    max={today}
                  />
                </Field>
              ) : null}
            </div>
            {renderSlots(slots.filter((slot) => slot.type === "ADDRESS_PROOF"))}
          </section>
        ) : null}

        {error ? (
          <p role="alert" className="inline-error">
            {error}
          </p>
        ) : null}

        <div className="kyc-submit-bar">
          {manual && slots.length ? (
            <span className="kyc-upload-progress" role="status">
              {t("Required documents uploaded")}:{" "}
              <strong className="mono">
                {slots.filter((slot) => files[slot.key ?? slot.type]).length} / {slots.length}
              </strong>
            </span>
          ) : null}
          <Button type="submit" loading={busy} disabled={loadingFiles > 0 || !countries.length}>
            {t("Submit for verification")}
          </Button>
        </div>
      </fieldset>
    </form>
  )
}

function DocumentSlot({
  slot,
  file,
  isZh,
  onChange,
  onBusy,
}: {
  readonly slot: Slot
  readonly file: UploadedDocument | undefined
  readonly isZh: boolean
  readonly onChange: (file?: UploadedDocument) => void
  readonly onBusy: (delta: number) => void
}) {
  const [preview, setPreview] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)
  const operation = useRef(false)
  const lifetime = useRef<AbortController | null>(null)

  useEffect(() => {
    const abort = new AbortController()
    lifetime.current = abort
    mounted.current = true
    return () => {
      mounted.current = false
      abort.abort()
    }
  }, [])

  useEffect(() => {
    if (!file) {
      setPreview("")
      return
    }
    const url = URL.createObjectURL(file.file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const upload = async (value: File) => {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || operation.current) return
    setError("")
    if (
      !["image/png", "image/jpeg", "application/pdf"].includes(value.type) ||
      value.size > 15 * 1024 * 1024 ||
      !value.size
    ) {
      setError(t("Use a JPG, PNG or PDF file up to 15 MB."))
      return
    }
    operation.current = true
    setBusy(true)
    onBusy(1)
    try {
      const result = await uploadKycDocument(slot.type, value, signal)
      if (mounted.current) {
        onChange({
          id: result.documentId,
          name: value.name,
          file: value,
          recognized: result.recognized ?? null,
        })
      }
    } catch (reason) {
      if (mounted.current) setError(readError(reason))
    } finally {
      operation.current = false
      onBusy(-1)
      if (mounted.current) setBusy(false)
    }
  }

  const remove = async () => {
    const signal = lifetime.current?.signal
    if (!file || !signal || signal.aborted || operation.current) return
    operation.current = true
    setBusy(true)
    onBusy(1)
    setError("")
    try {
      await deleteKycDraft(file.id, signal)
      if (signal.aborted) return
      onChange()
      setPreview("")
      if (input.current) input.current.value = ""
    } catch (reason) {
      if (!signal.aborted) setError(readError(reason))
    } finally {
      operation.current = false
      if (!signal.aborted) setBusy(false)
      onBusy(-1)
    }
  }

  return (
    <div className={`kyc-upload-card${file ? " is-uploaded" : ""}`}>
      <div className="kyc-upload-card-head">
        <span className="kyc-upload-title">{t(slot.title)}</span>
        {file?.recognized ? (
          <span className="kyc-ocr-tag">
            <Sparkles size={11} aria-hidden="true" />
            {isZh ? "已识别" : "OCR"}
          </span>
        ) : null}
      </div>

      {file ? (
        <div className="kyc-file-preview">
          {preview && file.file.type.startsWith("image/") ? (
            <img src={preview} alt={t(slot.title)} />
          ) : (
            <span className="kyc-file-pdf-icon" aria-hidden="true">
              <FileCheck size={24} />
            </span>
          )}
          <div className="kyc-file-meta">
            <span className="kyc-file-name">
              <Check size={13} aria-hidden="true" />
              {file.name}
            </span>
            <div className="kyc-file-actions">
              {preview ? (
                <a href={preview} target="_blank" rel="noopener noreferrer">
                  {t("View file")}
                </a>
              ) : null}
              <button
                type="button"
                className="kyc-file-remove"
                disabled={busy}
                aria-label={`${t("Remove")} ${t(slot.title)}`}
                onClick={() => void remove()}
              >
                <Trash2 size={14} aria-hidden="true" />
                {t("Remove")}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <label className="kyc-file-drop">
          <Upload size={20} aria-hidden="true" />
          <strong>
            {busy ? t("Uploading…") : isZh ? "点击或拖拽上传 · 自动识别" : t("Choose file")}
          </strong>
          <small>JPG / PNG / PDF · ≤15 MB</small>
          <input
            ref={input}
            type="file"
            aria-label={t(slot.title)}
            accept="image/jpeg,image/png,application/pdf"
            disabled={busy}
            onChange={(event) => {
              const value = event.target.files?.[0]
              if (value) void upload(value)
              event.target.value = ""
            }}
          />
        </label>
      )}
      {error ? (
        <p role="alert" className="inline-error">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function readError(reason: unknown) {
  return reason instanceof Error ? reason.message : t("Request failed. Please try again later.")
}
