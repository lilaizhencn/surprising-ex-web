import { Button, Field } from "../../components/ui/Primitives"
import { t } from "../../i18n"
export function VerificationFields({
  email,
  totp,
  onEmail,
  onTotp,
  mfaEnabled,
  sending,
  disabled,
  onSend,
}: {
  readonly email: string
  readonly totp: string
  readonly onEmail: (value: string) => void
  readonly onTotp: (value: string) => void
  readonly mfaEnabled: boolean
  readonly sending: boolean
  readonly disabled: boolean
  readonly onSend: () => void
}) {
  return (
    <>
      <Field label={t("Email code")}>
        <div className="security-code-inline">
          <input
            aria-label={t("Email code")}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            value={email}
            disabled={disabled}
            onChange={(event) => onEmail(event.target.value)}
          />
          <Button
            tone="outline"
            className="security-code-send-btn"
            disabled={disabled}
            loading={sending}
            onClick={onSend}
          >
            {t("Send code")}
          </Button>
        </div>
      </Field>
      {mfaEnabled ? (
        <Field label={t("Authenticator code")}>
          <input
            aria-label={t("Authenticator code")}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            value={totp}
            disabled={disabled}
            onChange={(event) => onTotp(event.target.value)}
          />
        </Field>
      ) : null}
    </>
  )
}
