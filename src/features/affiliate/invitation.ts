const key = "surprising.affiliate.invitation"
export function invitationCode(): string {
  const params = new URLSearchParams(window.location.search)
  const incoming = params.get("invite") ?? params.get("ref")
  if (incoming !== null) {
    try {
      sessionStorage.setItem(key, incoming)
    } catch {
      /* URL remains authoritative. */
    }
    return incoming
  }
  try {
    return sessionStorage.getItem(key) ?? ""
  } catch {
    return ""
  }
}
export function clearInvitation() {
  try {
    sessionStorage.removeItem(key)
  } catch {
    /* No persistence to clear. */
  }
}
export function invitationLink(code: string) {
  return `${window.location.origin}/affiliate?invite=${encodeURIComponent(code)}`
}
export function registrationInviteLink(code: string) {
  return `${window.location.origin}/auth/register?invite=${encodeURIComponent(code)}`
}
