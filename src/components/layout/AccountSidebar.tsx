import {
  Award,
  ChevronDown,
  Code2,
  Grid2X2,
  IdCard,
  ShieldCheck,
  Users,
  WalletCards,
} from "lucide-react"
import { useEffect, useState } from "react"
import { useBrowserNavigation } from "../../hooks/useBrowserNavigation"
import { t } from "../../i18n"
import { assetNavigation, securityNavigation } from "./navigation"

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
      <div className="account-sidebar-heading">
        <span className="account-badge">UP</span>
        <div>
          <strong>{t("Overview")}</strong>
          <span>{t("Your account and assets")}</span>
        </div>
      </div>
      <nav aria-label={t("Account navigation")}>
        <a className={pathname === "/affiliate" ? "active" : ""} href="/affiliate">
          <Grid2X2 size={21} />
          <span>{t("邀请返佣")}</span>
        </a>
        <a className={pathname === "/assets" && !account ? "active" : ""} href="/assets">
          <Grid2X2 size={21} />
          <span>{t("Overview")}</span>
        </a>
        <div className="account-sidebar-group">
          <button
            className="account-sidebar-group-title"
            type="button"
            aria-expanded={assetsOpen}
            onClick={() => setAssetsOpen((open) => !open)}
          >
            <WalletCards size={21} />
            <span>{t("Assets")}</span>
            <ChevronDown size={16} className={assetsOpen ? "expanded" : ""} />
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
                return (
                  <a
                    className={`account-sidebar-child${active ? " active" : ""}`}
                    href={item.href}
                    key={item.href}
                  >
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
            <ShieldCheck size={21} />
            <span>{t("Security Center")}</span>
            <ChevronDown size={16} className={securityOpen ? "expanded" : ""} />
          </button>
          {securityOpen ? (
            <div className="account-sidebar-children">
              {securityNavigation.map((item) => (
                <a
                  className={
                    pathname === item.href
                      ? "active account-sidebar-child"
                      : "account-sidebar-child"
                  }
                  href={item.href}
                  key={item.href}
                >
                  <span>{t(item.label)}</span>
                </a>
              ))}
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
          <IdCard size={21} />
          <span>{t("Identity Verification")}</span>
        </a>
        <a className={pathname === "/api" ? "active" : ""} href="/api">
          <Code2 size={21} />
          <span>{t("Developer API")}</span>
        </a>
        <a className={pathname === "/sub-accounts" ? "active" : ""} href="/sub-accounts">
          <Users size={21} />
          <span>{t("Sub-Accounts")}</span>
        </a>
        <a className={pathname === "/vip" ? "active" : ""} href="/vip">
          <Award size={21} />
          <span>{t("VIP Benefits")}</span>
        </a>
        <a className={pathname === "/proof-of-reserves" ? "active" : ""} href="/proof-of-reserves">
          <ShieldCheck size={21} />
          <span>{t("Proof of Reserves")}</span>
        </a>
      </nav>
    </aside>
  )
}
