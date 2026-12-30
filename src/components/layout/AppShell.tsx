import { type ReactNode, useEffect, useRef } from "react"
import { authApi } from "../../api/endpoints"
import { AnnouncementSurfaces } from "../../features/announcements/AnnouncementsPage"
import { GoogleLogin } from "../../features/auth/GoogleLogin"
import { KycExpirationGuard } from "../../features/compliance/KycExpirationGuard"
import { navigateInApplication } from "../../hooks/useBrowserNavigation"
import { t } from "../../i18n"
import { saveSession, useSession } from "../../state/session"
import { AccountSidebar } from "./AccountSidebar"
import { Footer } from "./Footer"
import { TopNav } from "./TopNav"

export function AppShell({
  children,
  showFooter,
  accountArea = false,
}: {
  readonly children: ReactNode
  readonly showFooter?: boolean
  readonly accountArea?: boolean
}) {
  const session = useSession()
  const redirectingRef = useRef(false)
  const isTradePage =
    typeof window !== "undefined" && window.location.pathname.startsWith("/trade/")
  const hasFooter = showFooter !== undefined ? showFooter : !isTradePage
  useEffect(() => {
    if (accountArea && !session && !redirectingRef.current) {
      navigateInApplication("/auth/login?reason=session-expired", true)
    }
  }, [accountArea, session])
  const logout = async () => {
    try {
      if (session) await authApi.logout()
    } catch {
      window.alert(t("Unable to sign out. Check your network and retry."))
      return
    }
    redirectingRef.current = true
    window.google?.accounts.id.disableAutoSelect()
    saveSession(null)
    navigateInApplication("/")
  }
  return (
    <div className="app-shell">
      <TopNav session={session} onLogout={logout} />
      {session ? <KycExpirationGuard session={session} /> : null}
      {!isTradePage ? <AnnouncementSurfaces /> : null}
      {!session && window.location.pathname === "/" ? <GoogleLogin oneTapOnly /> : null}
      {accountArea ? (
        <div className="account-layout">
          <AccountSidebar />
          <main className="account-main" id="main-content" tabIndex={-1}>
            {session ? children : null}
          </main>
        </div>
      ) : (
        <main className="page" id="main-content" tabIndex={-1}>
          {children}
        </main>
      )}
      {hasFooter ? <Footer /> : null}
    </div>
  )
}
