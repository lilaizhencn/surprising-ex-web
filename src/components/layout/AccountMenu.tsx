import {
  Check,
  ChevronRight,
  CircleUserRound,
  ClipboardList,
  Crown,
  LogOut,
  UserCog,
  Wallet,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { loadMyVipStatus, loadSubAccounts, type SubAccountRecord } from "../../api/accountApi"
import { switchOperatingAccount } from "../../api/subAccountApi"
import type { AuthSession } from "../../api/types"
import { t } from "../../i18n"
import { currentAccountUserId, isParentOperatingAccount } from "../../state/session"
import "./AccountMenu.css"

export function AccountMenu({
  session,
  pathname,
  onLogout,
}: {
  readonly session: AuthSession
  readonly pathname: string
  readonly onLogout: () => void
}) {
  const [open, setOpen] = useState(false)
  const [vipLevel, setVipLevel] = useState<number>(0)
  const [subAccounts, setSubAccounts] = useState<readonly SubAccountRecord[]>([])
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => setOpen(false), [pathname])
  useEffect(() => {
    let cancelled = false
    void loadMyVipStatus()
      .then((status) => {
        if (cancelled) return
        const level = Number(status.currentTierLevel ?? 0)
        if (Number.isFinite(level) && level >= 0) setVipLevel(level)
      })
      .catch(() => {
        // default VIP 0
      })
    void loadSubAccounts()
      .then((list) => {
        if (!cancelled) setSubAccounts(list)
      })
      .catch(() => {
        // keep empty list on background prefetch failure
      })
    return () => {
      cancelled = true
    }
  }, [session.user.userId])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false)
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false)
        trigger.current?.focus()
      }
    }
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener("focusin", onFocus)
    document.addEventListener("pointerdown", outside)
    document.addEventListener("keydown", onEscape)
    return () => {
      document.removeEventListener("focusin", onFocus)
      document.removeEventListener("pointerdown", outside)
      document.removeEventListener("keydown", onEscape)
    }
  }, [open])
  const operating = session.operatingAccount
  const isMain = isParentOperatingAccount(session)
  const accountLabel =
    (!isMain && (operating?.displayName || operating?.username)) ||
    session.user.displayName ||
    session.user.email ||
    `UID ${session.user.userId}`
  const initials = accountLabel.trim().slice(0, 1).toUpperCase() || "U"
  const items = [
    { label: "User Center", href: "/user/profile", Icon: UserCog, tone: "cyan" },
    { label: "Assets", href: "/assets", Icon: Wallet, tone: "emerald" },
    { label: "Orders", href: "/orders", Icon: ClipboardList, tone: "violet" },
  ] as const
  return (
    <div ref={container} className="nav-account-wrap">
      <button
        ref={trigger}
        type="button"
        className="nav-account"
        aria-label={t("Overview")}
        title={accountLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
      >
        <CircleUserRound size={20} className="nav-account-trigger-icon" />
      </button>
      {open ? (
        <div className="nav-account-menu" role="menu">
          <div className="nav-account-header" title={accountLabel}>
            <span className="nav-account-avatar" aria-hidden="true">
              {initials}
            </span>
            <div className="nav-account-meta">
              <div className="nav-account-name-row">
                <strong>{accountLabel}</strong>
                {isMain ? (
                  <span className="nav-account-vip-pill">
                    <Crown size={11} aria-hidden="true" />
                    VIP {vipLevel}
                  </span>
                ) : (
                  <span className="nav-account-role-pill sub">{t("Sub-account")}</span>
                )}
              </div>
              {session.user.email && session.user.email !== accountLabel ? (
                <small>{session.user.email}</small>
              ) : null}
            </div>
          </div>
          <AccountSwitcher session={session} accounts={subAccounts} />
          <hr className="nav-account-divider" />
          <div className="nav-account-links">
            {items.map(({ label, href, Icon, tone }) => (
              <a
                key={href}
                href={href}
                role="menuitem"
                aria-current={pathname.startsWith(href) ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                <span className={`nav-menu-icon tone-${tone}`} aria-hidden="true">
                  <Icon size={15} />
                </span>
                <span className="nav-menu-label">{t(label)}</span>
                <ChevronRight size={14} className="nav-menu-arrow" aria-hidden="true" />
              </a>
            ))}
          </div>
          <hr className="nav-account-divider" />
          <button
            type="button"
            role="menuitem"
            className="nav-account-signout"
            onClick={() => {
              setOpen(false)
              onLogout()
            }}
          >
            <span className="nav-menu-icon tone-rose" aria-hidden="true">
              <LogOut size={15} />
            </span>
            <span className="nav-menu-label">{t("Sign out")}</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function AccountSwitcher({
  session,
  accounts,
  switchingUserId,
  error,
  onSelect,
}: {
  readonly session: AuthSession
  readonly accounts?: readonly SubAccountRecord[]
  readonly switchingUserId?: string | number | null
  readonly error?: string | null
  readonly onSelect?: (userId: string | number) => void
}) {
  const [loaded, setLoaded] = useState<readonly SubAccountRecord[] | null>(accounts ?? null)
  const [loadError, setLoadError] = useState<string | null>(error ?? null)
  const [pending, setPending] = useState<string | number | null>(switchingUserId ?? null)
  useEffect(() => {
    if (accounts) {
      setLoaded(accounts)
      return
    }
    let cancelled = false
    void loadSubAccounts().then(
      (list) => {
        if (!cancelled) setLoaded(list)
      },
      (reason: unknown) => {
        if (!cancelled)
          setLoadError(reason instanceof Error ? reason.message : t("Unable to load sub-accounts."))
      },
    )
    return () => {
      cancelled = true
    }
  }, [accounts, session.user.userId])
  const selected = String(currentAccountUserId(session) ?? "")
  const parentId = session.user.userId
  const parentLabel =
    session.user.displayName || session.user.username || session.user.email || `UID ${parentId}`
  const select = async (userId: string | number) => {
    if (String(userId) === selected || pending != null) return
    if (onSelect) {
      onSelect(userId)
      return
    }
    setPending(userId)
    setLoadError(null)
    try {
      await switchOperatingAccount(userId)
    } catch (reason) {
      setLoadError(reason instanceof Error ? reason.message : t("Unable to switch account."))
    } finally {
      setPending(null)
    }
  }
  return (
    <div className="nav-account-switcher">
      <div className="nav-account-switcher-label">{t("Switch account")}</div>
      <AccountChoice
        label={parentLabel}
        badge={t("Main account")}
        badgeTone="main"
        selected={selected === String(parentId)}
        pending={pending != null && String(pending) === String(parentId)}
        onSelect={() => void select(parentId)}
      />
      {(loaded ?? [])
        .filter((account) => account.status.toUpperCase() !== "FROZEN")
        .map((account) => {
          const isReadOnly = account.permissions.toUpperCase() === "READONLY"
          return (
            <AccountChoice
              key={String(account.subUserId)}
              label={account.subAccountName || t("Sub-account")}
              badge={isReadOnly ? t("Read only") : t("Sub-account")}
              badgeTone={isReadOnly ? "readonly" : "sub"}
              selected={selected === String(account.subUserId)}
              pending={pending != null && String(pending) === String(account.subUserId)}
              onSelect={() => void select(account.subUserId)}
            />
          )
        })}
      {loadError ? <div className="nav-account-switcher-error">{loadError}</div> : null}
    </div>
  )
}

export function AccountChoice({
  label,
  badge,
  badgeTone,
  selected,
  pending,
  onSelect,
}: {
  readonly label: string
  readonly badge: string
  readonly badgeTone: "main" | "sub" | "readonly"
  readonly selected: boolean
  readonly pending?: boolean
  readonly onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      className="nav-account-choice"
      aria-current={selected ? "true" : undefined}
      aria-checked={selected}
      disabled={pending}
      onClick={onSelect}
    >
      <span className={`nav-choice-dot ${selected ? "active" : ""}`} aria-hidden="true">
        {label.trim().slice(0, 1).toUpperCase()}
      </span>
      <span className="nav-account-choice-label">
        <span className="nav-account-choice-name">{label}</span>
        <span className={`nav-choice-badge tone-${badgeTone}`}>{badge}</span>
      </span>
      {selected ? <Check size={14} className="nav-choice-check" aria-hidden="true" /> : null}
    </button>
  )
}
