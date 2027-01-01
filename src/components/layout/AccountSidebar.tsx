import {
  Activity,
  BookOpen,
  CalendarClock,
  Code2,
  Coins,
  Gift,
  Handshake,
  IdCard,
  Layers,
  LayoutDashboard,
  ListChecks,
  Lock,
  MonitorSmartphone,
  TrendingUp,
  UserCog,
  Users,
} from "lucide-react"
import type { ReactNode } from "react"
import { useBrowserNavigation } from "../../hooks/useBrowserNavigation"
import { t } from "../../i18n"
import { assetNavigation, userCenterNavigation } from "./navigation"

function assetChildIcon(href: string): { icon: ReactNode; tone: string } {
  if (href.includes("account=spot")) return { icon: <Coins size={15} />, tone: "emerald" }
  if (href.includes("account=c2c")) return { icon: <Handshake size={15} />, tone: "gold" }
  if (href.includes("account=usd-perpetual"))
    return { icon: <TrendingUp size={15} />, tone: "cyan" }
  if (href.includes("account=coin-perpetual"))
    return { icon: <Activity size={15} />, tone: "indigo" }
  if (href.includes("account=usd-delivery"))
    return { icon: <CalendarClock size={15} />, tone: "amber" }
  if (href.includes("account=coin-delivery"))
    return { icon: <CalendarClock size={15} />, tone: "orange" }
  if (href.includes("account=options")) return { icon: <Layers size={15} />, tone: "violet" }
  if (href === "/assets/ledger") return { icon: <BookOpen size={15} />, tone: "sky" }
  if (href === "/orders") return { icon: <ListChecks size={15} />, tone: "teal" }
  return { icon: <Coins size={15} />, tone: "emerald" }
}

function userCenterIcon(href: string): { icon: ReactNode; tone: string } {
  if (href === "/user/profile") return { icon: <UserCog size={16} />, tone: "cyan" }
  if (href === "/security/account") return { icon: <Lock size={16} />, tone: "amber" }
  if (href === "/account/kyc") return { icon: <IdCard size={16} />, tone: "teal" }
  if (href === "/affiliate") return { icon: <Gift size={16} />, tone: "gold" }
  if (href === "/sub-accounts") return { icon: <Users size={16} />, tone: "violet" }
  if (href === "/api") return { icon: <Code2 size={16} />, tone: "indigo" }
  if (href === "/security/devices") return { icon: <MonitorSmartphone size={16} />, tone: "sky" }
  return { icon: <UserCog size={16} />, tone: "cyan" }
}

function isUserCenterPath(pathname: string): boolean {
  return (
    pathname.startsWith("/user") ||
    pathname.startsWith("/security") ||
    pathname.startsWith("/account") ||
    pathname.startsWith("/compliance") ||
    pathname === "/affiliate" ||
    pathname === "/sub-accounts" ||
    pathname === "/api"
  )
}

export function AccountSidebar() {
  useBrowserNavigation()
  const pathname = window.location.pathname
  const account = new URLSearchParams(window.location.search).get("account")
  const inUserCenter = isUserCenterPath(pathname)

  if (inUserCenter) {
    return (
      <aside className="account-sidebar">
        <nav aria-label={t("User Center")}>
          {userCenterNavigation.map((item) => {
            const active =
              item.href === "/account/kyc"
                ? pathname.startsWith("/account/kyc") || pathname.startsWith("/compliance")
                : item.href === "/security/account"
                  ? pathname === "/security/account" ||
                    pathname === "/security" ||
                    pathname === "/account/security"
                  : item.href === "/sub-accounts"
                    ? pathname === "/sub-accounts" || pathname === "/account/sub-accounts"
                    : item.href === "/user/profile"
                      ? pathname === "/user" || pathname === "/user/profile"
                      : pathname === item.href
            const badge = userCenterIcon(item.href)
            return (
              <a className={active ? "active" : ""} href={item.href} key={item.href}>
                <span className={`sidebar-icon tone-${badge.tone}`} aria-hidden="true">
                  {badge.icon}
                </span>
                <span>{t(item.label)}</span>
              </a>
            )
          })}
        </nav>
      </aside>
    )
  }

  return (
    <aside className="account-sidebar">
      <nav aria-label={t("Assets")}>
        <a className={pathname === "/assets" && !account ? "active" : ""} href="/assets">
          <span className="sidebar-icon tone-emerald" aria-hidden="true">
            <LayoutDashboard size={16} />
          </span>
          <span>{t("Overview")}</span>
        </a>
        {assetNavigation.map((item) => {
          const itemUrl = new URL(item.href, window.location.origin)
          const itemAccount = itemUrl.searchParams.get("account")
          const active =
            item.href === "/orders"
              ? pathname === item.href || pathname === "/assets/orders"
              : itemAccount
                ? pathname === "/assets" && account === itemAccount
                : pathname === itemUrl.pathname
          const badge = assetChildIcon(item.href)
          return (
            <a className={active ? "active" : ""} href={item.href} key={item.href}>
              <span className={`sidebar-icon tone-${badge.tone}`} aria-hidden="true">
                {badge.icon}
              </span>
              <span>{t(item.label)}</span>
            </a>
          )
        })}
      </nav>
    </aside>
  )
}
