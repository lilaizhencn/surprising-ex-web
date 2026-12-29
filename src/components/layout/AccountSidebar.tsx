import {
  Activity,
  Award,
  BookOpen,
  CalendarClock,
  ChevronDown,
  Code2,
  Coins,
  Gift,
  IdCard,
  Layers,
  LayoutDashboard,
  ListChecks,
  Lock,
  MonitorSmartphone,
  ShieldCheck,
  TrendingUp,
  Users,
  Vault,
  WalletCards,
} from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { useBrowserNavigation } from "../../hooks/useBrowserNavigation"
import { t } from "../../i18n"
import { assetNavigation, securityNavigation } from "./navigation"

function assetChildIcon(href: string): { icon: ReactNode; tone: string } {
  if (href.includes("account=spot")) return { icon: <Coins size={15} />, tone: "emerald" }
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
  return { icon: <Users size={15} />, tone: "rose" }
}

function securityChildIcon(href: string): { icon: ReactNode; tone: string } {
  if (href === "/security/account") return { icon: <Lock size={15} />, tone: "amber" }
  if (href === "/security/devices") return { icon: <MonitorSmartphone size={15} />, tone: "sky" }
  return { icon: <Users size={15} />, tone: "violet" }
}

export function AccountSidebar() {
  useBrowserNavigation()
  const pathname = window.location.pathname
  const account = new URLSearchParams(window.location.search).get("account")
  const inAssetsGroup =
    pathname === "/assets" ||
    pathname === "/assets/ledger" ||
    pathname === "/orders" ||
    pathname === "/assets/orders" ||
    Boolean(account)
  const inSecurityGroup = pathname.startsWith("/security/")
  const [assetsOpen, setAssetsOpen] = useState(inAssetsGroup)
  const [securityOpen, setSecurityOpen] = useState(inSecurityGroup)
  useEffect(() => {
    if (inAssetsGroup) setAssetsOpen(true)
  }, [inAssetsGroup])
  useEffect(() => {
    if (inSecurityGroup) setSecurityOpen(true)
  }, [inSecurityGroup])
  return (
    <aside className="account-sidebar">
      <nav aria-label={t("Account navigation")}>
        <a className={pathname === "/affiliate" ? "active" : ""} href="/affiliate">
          <span className="sidebar-icon tone-gold" aria-hidden="true">
            <Gift size={16} />
          </span>
          <span>{t("邀请返佣")}</span>
        </a>
        <a className={pathname === "/assets" && !account ? "active" : ""} href="/assets">
          <span className="sidebar-icon tone-emerald" aria-hidden="true">
            <LayoutDashboard size={16} />
          </span>
          <span>{t("Overview")}</span>
        </a>
        <div className="account-sidebar-group">
          <button
            className="account-sidebar-group-title"
            type="button"
            aria-expanded={assetsOpen}
            onClick={() => setAssetsOpen((open) => !open)}
          >
            <span className="sidebar-icon tone-cyan" aria-hidden="true">
              <WalletCards size={16} />
            </span>
            <span>{t("Assets")}</span>
            <ChevronDown size={15} className={assetsOpen ? "expanded" : ""} />
          </button>
          {assetsOpen ? (
            <div className="account-sidebar-children">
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
                  <a
                    className={`account-sidebar-child${active ? " active" : ""}`}
                    href={item.href}
                    key={item.href}
                  >
                    <span
                      className={`sidebar-icon sidebar-icon-sm tone-${badge.tone}`}
                      aria-hidden="true"
                    >
                      {badge.icon}
                    </span>
                    <span>{t(item.label)}</span>
                  </a>
                )
              })}
            </div>
          ) : null}
        </div>
        <div className="account-sidebar-group">
          <button
            className="account-sidebar-group-title"
            type="button"
            aria-expanded={securityOpen}
            onClick={() => setSecurityOpen((open) => !open)}
          >
            <span className="sidebar-icon tone-amber" aria-hidden="true">
              <ShieldCheck size={16} />
            </span>
            <span>{t("Security Center")}</span>
            <ChevronDown size={15} className={securityOpen ? "expanded" : ""} />
          </button>
          {securityOpen ? (
            <div className="account-sidebar-children">
              {securityNavigation.map((item) => {
                const badge = securityChildIcon(item.href)
                return (
                  <a
                    className={
                      pathname === item.href
                        ? "active account-sidebar-child"
                        : "account-sidebar-child"
                    }
                    href={item.href}
                    key={item.href}
                  >
                    <span
                      className={`sidebar-icon sidebar-icon-sm tone-${badge.tone}`}
                      aria-hidden="true"
                    >
                      {badge.icon}
                    </span>
                    <span>{t(item.label)}</span>
                  </a>
                )
              })}
            </div>
          ) : null}
        </div>
        <a
          className={
            pathname.startsWith("/account/kyc") || pathname.startsWith("/compliance")
              ? "active"
              : ""
          }
          href="/account/kyc"
        >
          <span className="sidebar-icon tone-teal" aria-hidden="true">
            <IdCard size={16} />
          </span>
          <span>{t("Identity Verification")}</span>
        </a>
        <a className={pathname === "/api" ? "active" : ""} href="/api">
          <span className="sidebar-icon tone-indigo" aria-hidden="true">
            <Code2 size={16} />
          </span>
          <span>{t("Developer API")}</span>
        </a>
        <a className={pathname === "/sub-accounts" ? "active" : ""} href="/sub-accounts">
          <span className="sidebar-icon tone-violet" aria-hidden="true">
            <Users size={16} />
          </span>
          <span>{t("Sub-Accounts")}</span>
        </a>
        <a className={pathname === "/vip" ? "active" : ""} href="/vip">
          <span className="sidebar-icon tone-gold" aria-hidden="true">
            <Award size={16} />
          </span>
          <span>{t("VIP Benefits")}</span>
        </a>
        <a className={pathname === "/proof-of-reserves" ? "active" : ""} href="/proof-of-reserves">
          <span className="sidebar-icon tone-sky" aria-hidden="true">
            <Vault size={16} />
          </span>
          <span>{t("Proof of Reserves")}</span>
        </a>
      </nav>
    </aside>
  )
}
