import {
  Building2,
  Check,
  Eye,
  FileCheck,
  Info,
  RefreshCw,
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
import type { FloatingToastData } from "../../components/ui/FloatingToast"
import { Button, Field } from "../../components/ui/Primitives"
import { StandardDialog } from "../../components/ui/StandardDialog"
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
type SampleKind =
  | "id-front"
  | "id-back"
  | "id-selfie"
  | "passport"
  | "driver-front"
  | "driver-back"
  | "residence-front"
  | "residence-back"
  | "business"

type Slot = {
  type: string
  titleZh: string
  titleEn: string
  sample: SampleKind
  key?: string
}

const DOC_REQUIREMENTS: Record<
  string,
  {
    readonly titleZh: string
    readonly titleEn: string
    readonly notesZh: readonly string[]
    readonly notesEn: readonly string[]
  }
> = {
  ID_CARD: {
    titleZh: "身份证上传要求",
    titleEn: "Identity card requirements",
    notesZh: [
      "需上传人像面、国徽面与本人手持身份证照",
      "四角完整、字迹清晰、无反光遮挡",
      "证件须在有效期内",
    ],
    notesEn: [
      "Front, back and a selfie holding your ID card",
      "All four corners visible, sharp text, no glare",
      "Document must be valid and unexpired",
    ],
  },
  PASSPORT: {
    titleZh: "护照上传要求",
    titleEn: "Passport requirements",
    notesZh: [
      "上传护照个人信息页（含人像与底部 MRZ 机读码）",
      "确保护照号、姓名与有效期清晰可读",
      "护照须在有效期内",
    ],
    notesEn: [
      "Upload the bio-data page including portrait and bottom MRZ",
      "Passport number, full name and expiry must be legible",
      "Passport must be valid and unexpired",
    ],
  },
  DRIVING_LICENSE: {
    titleZh: "驾驶证上传要求",
    titleEn: "Driving licence requirements",
    notesZh: [
      "需上传驾驶证正页与副页",
      "清晰展示人像、姓名、证号及有效期限",
      "请勿裁剪或涂抹证件内容",
    ],
    notesEn: [
      "Upload both front and back sides",
      "Portrait, name, licence number and expiry must be legible",
      "Do not crop or alter the document",
    ],
  },
  RESIDENCE_PERMIT: {
    titleZh: "居住证上传要求",
    titleEn: "Residence permit requirements",
    notesZh: ["需上传居住证正面与背面", "清晰展示签发机关、住址与有效期", "证件须在有效期内"],
    notesEn: [
      "Upload both front and back sides",
      "Issuing authority, address and expiry must be legible",
      "Permit must be valid and unexpired",
    ],
  },
}

function DocumentSampleSvg({ kind, isZh }: { readonly kind: SampleKind; readonly isZh: boolean }) {
  if (kind === "id-selfie") {
    return (
      <svg viewBox="0 0 180 104" className="kyc-sample-svg" aria-hidden="true">
        <rect x="1" y="1" width="178" height="102" rx="8" className="ks-frame" />
        <circle cx="62" cy="36" r="14" className="ks-accent-fill" />
        <path d="M36 78 C36 58, 88 58, 88 78" className="ks-accent-fill" />
        <rect x="94" y="42" width="60" height="38" rx="5" className="ks-card" />
        <rect x="100" y="50" width="14" height="16" rx="2" className="ks-photo" />
        <line x1="120" y1="54" x2="146" y2="54" className="ks-line" />
        <line x1="120" y1="62" x2="140" y2="62" className="ks-line" />
        <line x1="100" y1="72" x2="146" y2="72" className="ks-line-dim" />
        <text x="90" y="95" textAnchor="middle" className="ks-caption">
          {isZh ? "示例 · 人脸与证件清晰同框" : "Sample · Face & ID clear"}
        </text>
      </svg>
    )
  }

  if (kind === "passport") {
    return (
      <svg viewBox="0 0 180 104" className="kyc-sample-svg" aria-hidden="true">
        <rect x="1" y="1" width="178" height="102" rx="8" className="ks-frame" />
        <rect x="26" y="12" width="128" height="70" rx="5" className="ks-card" />
        <rect x="26" y="12" width="8" height="70" rx="2" className="ks-spine" />
        <rect x="42" y="22" width="24" height="30" rx="3" className="ks-photo" />
        <line x1="74" y1="26" x2="142" y2="26" className="ks-line" />
        <line x1="74" y1="35" x2="128" y2="35" className="ks-line" />
        <line x1="74" y1="44" x2="136" y2="44" className="ks-line-dim" />
        <line x1="42" y1="64" x2="144" y2="64" className="ks-mrz" />
        <line x1="42" y1="71" x2="144" y2="71" className="ks-mrz" />
        <text x="90" y="96" textAnchor="middle" className="ks-caption">
          {isZh ? "示例 · 含人像与底部机读码" : "Sample · Bio page & MRZ"}
        </text>
      </svg>
    )
  }

  if (kind === "id-back" || kind === "driver-back" || kind === "residence-back") {
    return (
      <svg viewBox="0 0 180 104" className="kyc-sample-svg" aria-hidden="true">
        <rect x="1" y="1" width="178" height="102" rx="8" className="ks-frame" />
        <rect x="28" y="14" width="124" height="68" rx="6" className="ks-card" />
        <circle cx="52" cy="34" r="10" className="ks-photo" />
        <line x1="70" y1="30" x2="138" y2="30" className="ks-line" />
        <line x1="70" y1="39" x2="124" y2="39" className="ks-line-dim" />
        <line x1="42" y1="58" x2="136" y2="58" className="ks-line-dim" />
        <line x1="42" y1="67" x2="120" y2="67" className="ks-line" />
        <text x="90" y="96" textAnchor="middle" className="ks-caption">
          {isZh ? "示例 · 签发机关与有效期清晰" : "Sample · Authority & dates"}
        </text>
      </svg>
    )
  }

  if (kind === "business") {
    return (
      <svg viewBox="0 0 180 104" className="kyc-sample-svg" aria-hidden="true">
        <rect x="1" y="1" width="178" height="102" rx="8" className="ks-frame" />
        <rect x="52" y="10" width="76" height="74" rx="4" className="ks-card" />
        <line x1="66" y1="24" x2="114" y2="24" className="ks-line" />
        <line x1="62" y1="36" x2="118" y2="36" className="ks-line-dim" />
        <line x1="62" y1="45" x2="110" y2="45" className="ks-line-dim" />
        <line x1="62" y1="54" x2="114" y2="54" className="ks-line-dim" />
        <circle cx="108" cy="68" r="7" className="ks-seal" />
        <text x="90" y="96" textAnchor="middle" className="ks-caption">
          {isZh ? "示例 · 清晰完整的营业执照" : "Sample · Full registration cert"}
        </text>
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 180 104" className="kyc-sample-svg" aria-hidden="true">
      <rect x="1" y="1" width="178" height="102" rx="8" className="ks-frame" />
      <rect x="28" y="14" width="124" height="68" rx="6" className="ks-card" />
      <rect x="40" y="25" width="28" height="34" rx="3" className="ks-photo" />
      <line x1="76" y1="30" x2="138" y2="30" className="ks-line" />
      <line x1="76" y1="40" x2="124" y2="40" className="ks-line" />
      <line x1="76" y1="50" x2="132" y2="50" className="ks-line-dim" />
      <line x1="40" y1="70" x2="138" y2="70" className="ks-line" />
      <text x="90" y="96" textAnchor="middle" className="ks-caption">
        {isZh ? "示例 · 四角完整、人像与字迹清晰" : "Sample · All 4 corners & sharp text"}
      </text>
    </svg>
  )
}

function validateImageDimensions(file: File): Promise<string | null> {
  if (!file.type.startsWith("image/")) return Promise.resolve(null)
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      if (img.naturalWidth < 300 || img.naturalHeight < 200) {
        resolve("IMAGE_TOO_SMALL")
      } else {
        resolve(null)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve("IMAGE_CORRUPT")
    }
    img.src = url
  })
}

export function KycApplicationForm({
  provider,
  verificationOptions,
  initialCountry = "",
  initialApplicantType = "",
  initialDocumentType = "",
  onNotify,
  onSubmitted,
}: {
  readonly provider: string
  readonly verificationOptions: readonly { applicantType: string; kycLevel: string }[]
  readonly initialCountry?: string
  readonly initialApplicantType?: string
  readonly initialDocumentType?: string
  readonly onNotify: (message: string, tone?: FloatingToastData["tone"]) => void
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

  const defaultApplicant =
    initialApplicantType && applicantTypes.includes(initialApplicantType)
      ? initialApplicantType
      : applicantTypes.includes("INDIVIDUAL")
        ? "INDIVIDUAL"
        : (applicantTypes[0] ?? "INDIVIDUAL")

  const [countries, setCountries] = useState<Country[]>([])
  const [country, setCountry] = useState(initialCountry)
  const [applicant, setApplicant] = useState(defaultApplicant)
  const [type, setType] = useState(initialDocumentType || "ID_CARD")
  const [expiry, setExpiry] = useState("")
  const [documentIssued, setDocumentIssued] = useState("")
  const [autoFilledFields, setAutoFilledFields] = useState<string[]>([])
  const [files, setFiles] = useState<Record<string, UploadedDocument>>({})
  const [previewModal, setPreviewModal] = useState<{ title: string; url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadingFiles, setLoadingFiles] = useState(0)
  const countryRequest = useRef<AbortController | null>(null)
  const [countryLoading, setCountryLoading] = useState(true)
  const manual = provider === "SELF"
  const submitting = useRef(false)
  const fileOperations = useRef(0)
  const lifetime = useRef<AbortController | null>(null)

  const level = useMemo(() => {
    const options = verificationOptions.filter((o) => o.applicantType === applicant)
    return options.find((o) => o.kycLevel === "BASIC")?.kycLevel ?? options[0]?.kycLevel ?? "BASIC"
  }, [verificationOptions, applicant])

  useEffect(() => {
    const abort = new AbortController()
    lifetime.current = abort
    return () => abort.abort()
  }, [])

  const reloadCountries = useCallback(() => {
    countryRequest.current?.abort()
    const abort = new AbortController()
    countryRequest.current = abort
    setCountryLoading(true)
    void loadCountries(abort.signal)
      .then(
        (value) => {
          if (!abort.signal.aborted) setCountries(value)
        },
        (reason) => {
          if (!abort.signal.aborted) onNotify(readError(reason), "error")
        },
      )
      .finally(() => {
        if (!abort.signal.aborted) setCountryLoading(false)
      })
  }, [onNotify])

  useEffect(() => {
    reloadCountries()
    return () => countryRequest.current?.abort()
  }, [reloadCountries])

  const slots: Slot[] = useMemo(() => {
    const list: Slot[] =
      type === "ID_CARD"
        ? [
            {
              type: "ID_CARD_FRONT",
              titleZh: "身份证人像面",
              titleEn: "Identity card — front",
              sample: "id-front",
            },
            {
              type: "ID_CARD_BACK",
              titleZh: "身份证国徽面",
              titleEn: "Identity card — back",
              sample: "id-back",
            },
            {
              type: "ID_CARD_SELFIE",
              titleZh: "手持身份证照",
              titleEn: "Selfie holding ID card",
              sample: "id-selfie",
            },
          ]
        : type === "PASSPORT"
          ? [
              {
                type: "PASSPORT",
                titleZh: "护照个人信息页",
                titleEn: "Passport — bio-data page",
                sample: "passport",
              },
            ]
          : type === "DRIVING_LICENSE"
            ? [
                {
                  type: "DRIVING_LICENSE_FRONT",
                  titleZh: "驾驶证正页",
                  titleEn: "Driving licence — front",
                  sample: "driver-front",
                },
                {
                  type: "DRIVING_LICENSE_BACK",
                  titleZh: "驾驶证副页",
                  titleEn: "Driving licence — back",
                  sample: "driver-back",
                },
              ]
            : type === "RESIDENCE_PERMIT"
              ? [
                  {
                    type: "RESIDENCE_PERMIT_FRONT",
                    titleZh: "居住证正面",
                    titleEn: "Residence permit — front",
                    sample: "residence-front",
                  },
                  {
                    type: "RESIDENCE_PERMIT_BACK",
                    titleZh: "居住证背面",
                    titleEn: "Residence permit — back",
                    sample: "residence-back",
                  },
                ]
              : []
    if (applicant === "BUSINESS") {
      list.push({
        type: "BUSINESS_LICENSE",
        titleZh: "企业营业执照",
        titleEn: "Business registration certificate",
        sample: "business",
      })
    }
    return list
  }, [type, applicant])

  const today = new Date().toISOString().slice(0, 10)
  const docGuide = DOC_REQUIREMENTS[type]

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
      if (filled.length > 0) {
        setAutoFilledFields((prev) => Array.from(new Set([...prev, ...filled])))
        onNotify(
          isZh ? `已自动识别并回填：${filled.join("、")}` : `Auto-filled: ${filled.join(", ")}`,
          "success",
        )
      }
    },
    [country, countries, documentIssued, expiry, isZh, onNotify, today],
  )

  const submit = async () => {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || submitting.current || fileOperations.current > 0) return
    if (!countries.some((row) => row.code === country)) {
      onNotify(isZh ? "请选择签发国家或地区" : t("Select a country or region."), "error")
      return
    }
    if (!type) {
      onNotify(isZh ? "请选择身份证件类型" : t("Select an identity document"), "error")
      return
    }
    if (manual) {
      const missingSlots = slots.filter((slot) => !files[slot.key ?? slot.type])
      if (missingSlots.length > 0) {
        const names = missingSlots
          .map((s) => (isZh ? s.titleZh : s.titleEn))
          .join(isZh ? "、" : ", ")
        onNotify(
          isZh ? `资料不完整，请先上传：${names}` : `Missing required documents: ${names}`,
          "error",
        )
        return
      }
      if (type === "ID_CARD" && (!documentIssued || documentIssued > today)) {
        onNotify(
          isZh
            ? "请选择有效的身份证签发日期（不能晚于今天）"
            : t("Identity card issue date must be on or before today and not after expiry."),
          "error",
        )
        return
      }
      if (!expiry || expiry < today) {
        onNotify(
          isZh
            ? "请选择有效的证件有效期（不可早于今日）"
            : t("Your identity document must not be expired."),
          "error",
        )
        return
      }
      if (type === "ID_CARD" && documentIssued > expiry) {
        onNotify(
          isZh
            ? "签发日期不能晚于证件有效期"
            : t("Identity card issue date must be on or before today and not after expiry."),
          "error",
        )
        return
      }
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
          addressIssuedOn: null,
          faceVerificationStatus: level === "ENHANCED" ? "PENDING" : "NOT_REQUIRED",
        },
        signal,
      )
      if (!signal.aborted) onSubmitted(result)
    } catch (reason) {
      if (!signal.aborted) onNotify(readError(reason), "error")
    } finally {
      submitting.current = false
      if (!signal.aborted) setBusy(false)
    }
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

          <div className="kyc-top-controls">
            {applicantTypes.length > 1 ? (
              <div className="kyc-control-col">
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
                        onClick={() => setApplicant(item)}
                      >
                        <Icon size={15} aria-hidden="true" />
                        <span>{t(item === "BUSINESS" ? "Business" : "Individual")}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}

            <div className="kyc-control-col">
              <Field label={t("Country or region")}>
                <DropdownSelect
                  value={country}
                  onChange={(event) => setCountry(event.target.value)}
                  aria-label={t("Country or region")}
                  searchable
                  searchPlaceholder={t("Search by country name")}
                  noResultsLabel={t("No matches")}
                  maxMenuWidth={280}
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

            <div className="kyc-control-col">
              <Field label={t("Document type")}>
                <DropdownSelect
                  aria-label={t("Document type")}
                  value={type}
                  maxMenuWidth={280}
                  onChange={(event) => {
                    setType(event.target.value)
                    setExpiry("")
                    setDocumentIssued("")
                    setAutoFilledFields([])
                  }}
                >
                  <option value="ID_CARD">{t("Identity card")}</option>
                  <option value="PASSPORT">{t("Passport")}</option>
                  <option value="DRIVING_LICENSE">{t("Driving licence")}</option>
                  <option value="RESIDENCE_PERMIT">{t("Residence permit")}</option>
                </DropdownSelect>
              </Field>
            </div>
          </div>

          {docGuide ? (
            <div className="kyc-doc-guide" role="note">
              <div className="kyc-doc-guide-head">
                <Info size={14} aria-hidden="true" />
                <strong>{isZh ? docGuide.titleZh : docGuide.titleEn}</strong>
              </div>
              <ul className="kyc-doc-guide-list">
                {(isZh ? docGuide.notesZh : docGuide.notesEn).map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        {manual ? (
          <section className="kyc-section">
            <div className="kyc-section-head">
              <h2>{isZh ? "上传证件附件" : t("Identity document")}</h2>
              {autoFilledFields.length > 0 ? (
                <span className="kyc-autofill-pill">
                  <Sparkles size={12} aria-hidden="true" />
                  {isZh
                    ? `已自动识别回填：${autoFilledFields.join("、")}`
                    : `Auto-filled: ${autoFilledFields.join(", ")}`}
                </span>
              ) : null}
            </div>

            <div className="kyc-upload-grid">
              {slots.map((slot) => {
                const key = slot.key ?? slot.type
                return (
                  <DocumentSlot
                    key={key}
                    slot={slot}
                    file={files[key]}
                    isZh={isZh}
                    onNotify={onNotify}
                    onPreview={(title, url) => setPreviewModal({ title, url })}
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

            {type ? (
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

      {previewModal ? (
        <StandardDialog
          title={previewModal.title}
          onClose={() => setPreviewModal(null)}
          className="kyc-lightbox-dialog"
        >
          <div className="kyc-lightbox-body">
            <img src={previewModal.url} alt={previewModal.title} />
          </div>
        </StandardDialog>
      ) : null}
    </form>
  )
}

function DocumentSlot({
  slot,
  file,
  isZh,
  onNotify,
  onPreview,
  onChange,
  onBusy,
}: {
  readonly slot: Slot
  readonly file: UploadedDocument | undefined
  readonly isZh: boolean
  readonly onNotify: (message: string, tone?: FloatingToastData["tone"]) => void
  readonly onPreview: (title: string, url: string) => void
  readonly onChange: (file?: UploadedDocument) => void
  readonly onBusy: (delta: number) => void
}) {
  const [preview, setPreview] = useState("")
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)
  const operation = useRef(false)
  const lifetime = useRef<AbortController | null>(null)
  const slotTitle = isZh ? slot.titleZh : slot.titleEn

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
    if (
      !["image/png", "image/jpeg", "application/pdf"].includes(value.type) ||
      value.size > 15 * 1024 * 1024 ||
      !value.size
    ) {
      onNotify(
        isZh
          ? "仅支持 JPG、PNG 或 PDF 文件，大小不超过 15 MB"
          : t("Use a JPG, PNG or PDF file up to 15 MB."),
        "error",
      )
      return
    }
    if (value.type.startsWith("image/")) {
      if (value.size < 5 * 1024) {
        onNotify(
          isZh
            ? "图片文件过小或清晰度不足，请上传清晰的证件原图"
            : "Image file is too small. Upload a clear photo.",
          "error",
        )
        return
      }
      const dimErr = await validateImageDimensions(value)
      if (dimErr) {
        onNotify(
          dimErr === "IMAGE_TOO_SMALL"
            ? isZh
              ? "图片分辨率过低（需至少 300×200），请重新拍摄清晰照片"
              : "Image resolution is too low (minimum 300×200)."
            : isZh
              ? "无法读取图片，请确认文件未损坏"
              : "Unable to read image file.",
          "error",
        )
        return
      }
    }

    const previousId = file?.id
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
      if (previousId && previousId !== result.documentId) {
        void deleteKycDraft(previousId).catch(() => {})
      }
    } catch (reason) {
      if (mounted.current) onNotify(readError(reason), "error")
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
    try {
      await deleteKycDraft(file.id, signal)
      if (signal.aborted) return
      onChange()
      setPreview("")
      if (input.current) input.current.value = ""
    } catch (reason) {
      if (!signal.aborted) onNotify(readError(reason), "error")
    } finally {
      operation.current = false
      if (!signal.aborted) setBusy(false)
      onBusy(-1)
    }
  }

  return (
    <div className={`kyc-upload-card${file ? " is-uploaded" : ""}`}>
      <div className="kyc-upload-card-head">
        <span className="kyc-upload-title">{slotTitle}</span>
        {file?.recognized ? (
          <span className="kyc-ocr-tag">
            <Sparkles size={11} aria-hidden="true" />
            {isZh ? "已识别" : "OCR"}
          </span>
        ) : file ? (
          <span className="kyc-done-tag">
            <Check size={11} aria-hidden="true" />
            {isZh ? "已上传" : "Uploaded"}
          </span>
        ) : null}
      </div>

      <input
        ref={input}
        type="file"
        className="kyc-hidden-file-input"
        aria-label={slotTitle}
        accept="image/jpeg,image/png,application/pdf"
        disabled={busy}
        onChange={(event) => {
          const value = event.target.files?.[0]
          if (value) void upload(value)
          event.target.value = ""
        }}
      />

      {file ? (
        <div className="kyc-preview-stage">
          <div className="kyc-preview-media">
            {preview && file.file.type.startsWith("image/") ? (
              <button
                type="button"
                className="kyc-preview-thumb-btn"
                onClick={() => onPreview(slotTitle, preview)}
                aria-label={isZh ? `放大查看 ${slotTitle}` : `Preview ${slotTitle}`}
              >
                <img src={preview} alt={slotTitle} />
                <span className="kyc-preview-zoom-hint" aria-hidden="true">
                  <Eye size={14} />
                  {isZh ? "查看大图" : "Preview"}
                </span>
              </button>
            ) : (
              <div className="kyc-preview-pdf-box">
                <FileCheck size={28} aria-hidden="true" />
                <span>{file.name}</span>
              </div>
            )}
          </div>
          <div className="kyc-preview-footer">
            <span className="kyc-file-name" title={file.name}>
              {file.name}
            </span>
            <div className="kyc-file-actions">
              <button
                type="button"
                className="kyc-file-action-btn"
                disabled={busy}
                onClick={() => input.current?.click()}
              >
                <RefreshCw size={12} aria-hidden="true" />
                {busy ? (isZh ? "上传中…" : "Uploading…") : isZh ? "替换" : "Replace"}
              </button>
              <button
                type="button"
                className="kyc-file-action-btn is-danger"
                disabled={busy}
                aria-label={`${t("Remove")} ${slotTitle}`}
                onClick={() => void remove()}
              >
                <Trash2 size={12} aria-hidden="true" />
                {t("Remove")}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="kyc-file-drop"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <DocumentSampleSvg kind={slot.sample} isZh={isZh} />
          <div className="kyc-file-drop-cta">
            <Upload size={14} aria-hidden="true" />
            <strong>
              {busy ? t("Uploading…") : isZh ? "点击上传 · 自动识别" : t("Choose file")}
            </strong>
          </div>
          <small>JPG / PNG / PDF · ≤15 MB</small>
        </button>
      )}
    </div>
  )
}

function readError(reason: unknown) {
  return reason instanceof Error ? reason.message : t("Request failed. Please try again later.")
}
