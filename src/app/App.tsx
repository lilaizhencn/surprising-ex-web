import { lazy, Suspense, useEffect, useRef } from "react"
import { loadUserPreferences } from "../api/preferencesApi"
import { AppShell } from "../components/layout/AppShell"
import { AnnouncementsPage } from "../features/announcements/AnnouncementsPage"
import { LegalPage } from "../features/legal/LegalPage"
import { LegalUpdateDialog } from "../features/legal/LegalUpdateDialog"
import { HomePage } from "../features/public/HomePage"
import { MarketsPage } from "../features/public/MarketsPage"
import { useBrowserNavigation } from "../hooks/useBrowserNavigation"
import { useRealtimeApplication } from "../hooks/useRealtimeApplication"
import { setLocale, t, useLocale } from "../i18n"
import { normalizeLocale } from "../i18n/locales"
import { DISPLAY_CURRENCIES, type DisplayCurrencyCode, setDisplayCurrency } from "../state/currency"
import { useSession } from "../state/session"

const AffiliatePage = lazy(() =>
  import("../features/affiliate/AffiliatePage").then((module) => ({
    default: module.AffiliatePage,
  })),
)
const AssetsPage = lazy(() =>
  import("../features/assets/AssetsPage").then((module) => ({ default: module.AssetsPage })),
)
const C2cPage = lazy(() =>
  import("../features/c2c/C2cTradingPage").then((module) => ({ default: module.C2cTradingPage })),
)
const FundingPage = lazy(() =>
  import("../features/assets/FundingPage").then((module) => ({ default: module.FundingPage })),
)
const LedgerPage = lazy(() =>
  import("../features/assets/LedgerPage").then((module) => ({ default: module.LedgerPage })),
)
const AuthPage = lazy(() =>
  import("../features/auth/AuthPage").then((module) => ({ default: module.AuthPage })),
)
const CompliancePage = lazy(() =>
  import("../features/compliance/CompliancePage").then((module) => ({
    default: module.CompliancePage,
  })),
)
const NotificationsPage = lazy(() =>
  import("../features/notifications/NotificationsPage").then((module) => ({
    default: module.NotificationsPage,
  })),
)
const OrdersPage = lazy(() =>
  import("../features/orders/OrdersPage").then((module) => ({ default: module.OrdersPage })),
)
const HelpPage = lazy(() =>
  import("../features/public/HelpPage").then((module) => ({ default: module.HelpPage })),
)
const AccountSecurityPage = lazy(() =>
  import("../features/security/AccountSecurityPage").then((module) => ({
    default: module.AccountSecurityPage,
  })),
)
const DeveloperApiPage = lazy(() =>
  import("../features/security/DeveloperApiPage").then((module) => ({
    default: module.DeveloperApiPage,
  })),
)
const DevelopersPage = lazy(() =>
  import("../features/developers/DevelopersPage").then((module) => ({
    default: module.DevelopersPage,
  })),
)
const DeviceManagementPage = lazy(() =>
  import("../features/security/DeviceManagementPage").then((module) => ({
    default: module.DeviceManagementPage,
  })),
)

const TradePage = lazy(() =>
  import("../features/trading/TradePage").then((module) => ({ default: module.TradePage })),
)
const VipTierPage = lazy(() =>
  import("../features/vip/VipTierPage").then((module) => ({
    default: module.VipTierPage,
  })),
)
const SubAccountPage = lazy(() =>
  import("../features/account/SubAccountPage").then((module) => ({
    default: module.SubAccountPage,
  })),
)
const ProofOfReservesPage = lazy(() =>
  import("../features/compliance/ProofOfReservesPage").then((module) => ({
    default: module.ProofOfReservesPage,
  })),
)
const UserProfilePage = lazy(() =>
  import("../features/user/UserProfilePage").then((module) => ({
    default: module.UserProfilePage,
  })),
)
const DesignSystemPage = lazy(() =>
  import("../features/designSystem/DesignSystemPage").then((module) => ({
    default: module.DesignSystemPage,
  })),
)

export function App() {
  const location = useBrowserNavigation()
  const session = useSession()
  useRealtimeApplication(session)
  const syncedUserRef = useRef<string | null>(null)
  useEffect(() => {
    const userId = session ? String(session.user.userId) : null
    if (!userId) {
      syncedUserRef.current = null
      return
    }
    if (syncedUserRef.current === userId) return
    syncedUserRef.current = userId
    const abort = new AbortController()
    void loadUserPreferences(abort.signal)
      .then((prefs) => {
        if (abort.signal.aborted) return
        if (prefs.language) {
          void setLocale(normalizeLocale(prefs.language)).catch(() => {})
        }
        if (
          prefs.currency &&
          DISPLAY_CURRENCIES.some((item) => item.code === prefs.currency?.toUpperCase())
        ) {
          setDisplayCurrency(prefs.currency.toUpperCase() as DisplayCurrencyCode)
        }
      })
      .catch(() => {})
    return () => abort.abort()
  }, [session])
  if (import.meta.env.DEV && location === "/design-system") {
    return (
      <Suspense fallback={<div className="container section" aria-busy="true" />}>
        <DesignSystemPage />
      </Suspense>
    )
  }
  return (
    <>
      <LegalUpdateDialog />
      <AppRoutes location={location} />
    </>
  )
}

function isAccountAreaPath(path: string): boolean {
  return (
    path === "/user" ||
    path === "/user/profile" ||
    path === "/affiliate" ||
    path === "/assets" ||
    path === "/assets/ledger" ||
    path === "/assets/deposit" ||
    path === "/assets/withdraw" ||
    path === "/assets/transfer" ||
    path === "/security" ||
    path === "/account/security" ||
    path === "/security/account" ||
    path === "/security/devices" ||
    path === "/api" ||
    path === "/sub-accounts" ||
    path === "/account/sub-accounts" ||
    path === "/compliance" ||
    path === "/account/kyc" ||
    path === "/compliance/verify" ||
    path === "/account/kyc/verify" ||
    path === "/orders" ||
    path === "/assets/orders"
  )
}

function AppRoutes({ location }: { readonly location: string }) {
  useLocale()
  const session = useSession()
  const path = window.location.pathname
  const accountArea = isAccountAreaPath(path)
  const isTradeRoute =
    path.startsWith("/trade/") && isSupportedTradeRoute(path.slice("/trade/".length))

  const renderPage = () => {
    if (path === "/legal" || path.startsWith("/legal/")) return <LegalPage />
    if (path === "/developers") return <DevelopersPage />
    if (path.startsWith("/auth/")) return <AuthPage mode={authMode(path)} />
    if (path === "/") return <HomePage />
    if (path === "/markets") return <MarketsPage />
    if (path === "/proof-of-reserves" || path === "/por") return <ProofOfReservesPage />
    if (path === "/vip") return <VipTierPage />
    if (isTradeRoute) return <TradePage key={path} productKey={path.slice("/trade/".length)} />
    if (path === "/user" || path === "/user/profile") return <UserProfilePage />
    if (path === "/affiliate")
      return <AffiliatePage key={String(session?.user.userId ?? "guest")} />
    if (path === "/assets")
      return <AssetsPage account={new URLSearchParams(window.location.search).get("account")} />
    if (path === "/c2c" || path === "/c2c/messages") return <C2cPage />
    if (path === "/assets/ledger") return <LedgerPage />
    if (path === "/assets/deposit") return <FundingPage mode="deposit" />
    if (path === "/assets/withdraw") return <FundingPage mode="withdraw" />
    if (path === "/assets/transfer") return <FundingPage mode="transfer" />
    if (path === "/security" || path === "/account/security" || path === "/security/account")
      return <AccountSecurityPage />
    if (path === "/security/devices") return <DeviceManagementPage />
    if (path === "/api") return <DeveloperApiPage />
    if (path === "/sub-accounts" || path === "/account/sub-accounts") return <SubAccountPage />
    if (path === "/compliance" || path === "/account/kyc") return <CompliancePage />
    if (path === "/compliance/verify" || path === "/account/kyc/verify")
      return <CompliancePage flow />
    if (path === "/orders" || path === "/assets/orders") return <OrdersPage />
    if (path === "/notifications") return <NotificationsPage />
    if (path === "/announcements") return <AnnouncementsPage />
    if (path === "/help") return <HelpPage />
    return <NotFoundPage key={location} />
  }

  return (
    <AppShell accountArea={accountArea} showFooter={!isTradeRoute}>
      <Suspense fallback={<div className="container section" aria-busy="true" />}>
        {renderPage()}
      </Suspense>
    </AppShell>
  )
}

function authMode(path: string): "login" | "register" | "forgot" | "reset" | "verify" {
  if (path === "/auth/register") return "register"
  if (path === "/auth/reset-password") return "reset"
  if (path === "/auth/forgot-password") return "forgot"
  if (path === "/auth/verify-email") return "verify"
  return "login"
}

function isSupportedTradeRoute(productKey: string): boolean {
  return new Set([
    "spot",
    "usd-perpetual",
    "usd-m-perpetuals",
    "coin-perpetual",
    "coin-m-perpetuals",
    "delivery-futures",
    "coin-m-delivery",
    "options",
  ]).has(productKey)
}

function NotFoundPage() {
  return (
    <div className="container section">
      <div className="not-found">
        <span className="eyebrow">404</span>
        <h1>{t("Page not found")}</h1>
        <p>{t("The requested route is not part of the current AETERN workspace.")}</p>
        <a className="route-link" href="/">
          {" "}
          {t("Return home")}{" "}
        </a>
      </div>
    </div>
  )
}
