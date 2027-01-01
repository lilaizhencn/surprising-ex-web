import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  Copy,
  Crown,
  Download,
  ExternalLink,
  Handshake,
  IdCard,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Unlink,
  Wallet,
  Zap,
} from "lucide-react"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { loadMyVipStatus } from "../../api/accountApi"
import { loadKyc } from "../../api/authApi"
import {
  completeGoogleBind,
  type IntegrationSummary,
  loadIntegrationSummary,
  loadNotificationPreferences,
  loadSocialBindings,
  loadTelegramApproval,
  type NotificationPreferenceRecord,
  requestTelegramApproval,
  type SocialProviderRecord,
  type StartBindPayload,
  sendTelegramTestNotification,
  startSocialBind,
  type TelegramApprovalRecord,
  unbindSocialProvider,
  updateNotificationPreferences,
} from "../../api/socialApi"
import { useConfirmDialog } from "../../components/ui/ConfirmDialog"
import { Button } from "../../components/ui/Primitives"
import { StandardDialog } from "../../components/ui/StandardDialog"
import { t, useLocale } from "../../i18n"
import { useSession } from "../../state/session"
import { SecurityScoreBar } from "../security/SecurityScoreBar"
import { TradeToast } from "../trading/TradePageOverlays"
import "./UserProfilePage.css"

type PlatformTab = "TELEGRAM" | "GOOGLE" | "X"

type TelegramPrefKey =
  | "telegramSecurityAlert"
  | "telegramAssetTransfer"
  | "telegramLiquidationRisk"
  | "telegramTradingFill"
  | "telegramC2cOrder"
  | "telegramMarketVolatility"
  | "telegramKycStatus"

const TELEGRAM_CATEGORIES: readonly {
  readonly key: TelegramPrefKey
  readonly titleZh: string
  readonly titleEn: string
  readonly tone: string
  readonly icon: ReactNode
}[] = [
  {
    key: "telegramSecurityAlert",
    titleZh: "安全告警",
    titleEn: "Security",
    tone: "amber",
    icon: <ShieldAlert size={15} />,
  },
  {
    key: "telegramAssetTransfer",
    titleZh: "资产变动",
    titleEn: "Assets",
    tone: "emerald",
    icon: <Wallet size={15} />,
  },
  {
    key: "telegramLiquidationRisk",
    titleZh: "风控强平",
    titleEn: "Risk & Liq",
    tone: "rose",
    icon: <AlertTriangle size={15} />,
  },
  {
    key: "telegramTradingFill",
    titleZh: "交易成交",
    titleEn: "Fills",
    tone: "cyan",
    icon: <Zap size={15} />,
  },
  {
    key: "telegramC2cOrder",
    titleZh: "C2C 订单",
    titleEn: "C2C",
    tone: "violet",
    icon: <Handshake size={15} />,
  },
  {
    key: "telegramMarketVolatility",
    titleZh: "行情异动",
    titleEn: "Volatility",
    tone: "sky",
    icon: <TrendingUp size={15} />,
  },
  {
    key: "telegramKycStatus",
    titleZh: "身份认证",
    titleEn: "KYC",
    tone: "teal",
    icon: <IdCard size={15} />,
  },
]

function ProviderGlyph({
  provider,
  size = 20,
}: {
  readonly provider: string
  readonly size?: number
}) {
  switch (provider) {
    case "GOOGLE":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path
            fill="#4285F4"
            d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.5c-.2 1.2-1 2.3-2 3v2.5h3.3c1.9-1.8 3-4.4 3-7.3z"
          />
          <path
            fill="#34A853"
            d="M12 22c2.8 0 5.1-.9 6.8-2.5l-3.3-2.5c-.9.6-2.1 1-3.5 1-2.7 0-5-1.8-5.8-4.3H2.8v2.6C4.5 19.7 8 22 12 22z"
          />
          <path
            fill="#FBBC05"
            d="M6.2 13.7c-.2-.6-.3-1.1-.3-1.7s.1-1.2.3-1.7V7.7H2.8C2.1 9 1.8 10.5 1.8 12s.3 3 1 4.3l3.4-2.6z"
          />
          <path
            fill="#EA4335"
            d="M12 5.9c1.5 0 2.9.5 3.9 1.5l2.9-2.9C17.1 2.9 14.8 2 12 2 8 2 4.5 4.3 2.8 7.7l3.4 2.6C7 7.8 9.3 5.9 12 5.9z"
          />
        </svg>
      )
    case "TELEGRAM":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path
            fill="#26A5E4"
            d="M20.7 4.4c.4-.2.8.1.7.6l-2.9 13.8c-.1.5-.6.8-1.1.5l-4.5-3.3-2.2 2.1c-.2.2-.6.1-.7-.2l-.8-4.5 8.2-7.4c.3-.2.1-.6-.2-.4L6.7 12l-3.9-1.2c-.5-.2-.5-.8 0-1l17.9-5.4z"
          />
        </svg>
      )
    case "X":
      return (
        <svg viewBox="0 0 24 24" width={size - 2} height={size - 2} aria-hidden="true">
          <path
            fill="currentColor"
            d="M18.2 3h3.3l-7.2 8.2L22.8 21h-6.6l-5.2-6.8L5 21H1.7l7.7-8.8L1.2 3H8l4.7 6.2L18.2 3zm-1.2 16.2h1.8L7.1 4.7H5.2l11.8 14.5z"
          />
        </svg>
      )
    case "INSTAGRAM":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <defs>
            <linearGradient id="ig-grad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FD5949" />
              <stop offset="50%" stopColor="#D6249F" />
              <stop offset="100%" stopColor="#285AEB" />
            </linearGradient>
          </defs>
          <rect
            x="2.5"
            y="2.5"
            width="19"
            height="19"
            rx="5.5"
            fill="none"
            stroke="url(#ig-grad)"
            strokeWidth="2"
          />
          <circle cx="12" cy="12" r="4.2" fill="none" stroke="url(#ig-grad)" strokeWidth="2" />
          <circle cx="17.5" cy="6.6" r="1.2" fill="url(#ig-grad)" />
        </svg>
      )
    default:
      return null
  }
}

function providerTitle(provider: string): string {
  switch (provider) {
    case "GOOGLE":
      return "Google"
    case "TELEGRAM":
      return "Telegram"
    case "X":
      return "X"
    case "INSTAGRAM":
      return "Instagram"
    default:
      return provider
  }
}

export function UserProfilePage() {
  const locale = useLocale()
  const isZh = locale.startsWith("zh")
  const session = useSession()
  const { confirm, dialog: confirmDialog } = useConfirmDialog()
  const [vipLevel, setVipLevel] = useState(0)
  const [kycStatus, setKycStatus] = useState<
    "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED" | "EXPIRED" | null
  >(null)
  const [kycLevel, setKycLevel] = useState("")
  const [activeTab, setActiveTab] = useState<PlatformTab>("TELEGRAM")
  const [providers, setProviders] = useState<readonly SocialProviderRecord[]>([])
  const [prefs, setPrefs] = useState<NotificationPreferenceRecord | null>(null)
  const [integrations, setIntegrations] = useState<IntegrationSummary | null>(null)
  const [activeApproval, setActiveApproval] = useState<TelegramApprovalRecord | null>(null)
  const [requestingApproval, setRequestingApproval] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busyProvider, setBusyProvider] = useState<string | null>(null)
  const [savingPref, setSavingPref] = useState<string | null>(null)
  const [testingTelegram, setTestingTelegram] = useState(false)
  const [copiedUid, setCopiedUid] = useState(false)
  const [telegramModal, setTelegramModal] = useState<StartBindPayload | null>(null)
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null)

  const notify = useCallback((message: string, error = false) => {
    setToast({ message, error })
  }, [])

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const [bindings, notifications, vip, integrationData, kyc] = await Promise.all([
          loadSocialBindings(signal),
          loadNotificationPreferences(signal),
          loadMyVipStatus().catch(() => ({ currentTierLevel: 0 })),
          loadIntegrationSummary(signal).catch(() => null),
          loadKyc(signal).catch(() => null),
        ])
        if (signal?.aborted) return
        setProviders(bindings)
        setPrefs(notifications)
        setVipLevel(Number(vip.currentTierLevel ?? 0) || 0)
        setKycStatus(kyc?.status ?? "UNVERIFIED")
        const rawLevel = kyc && typeof kyc["kycLevel"] === "string" ? String(kyc["kycLevel"]) : ""
        setKycLevel(rawLevel)
        if (integrationData) setIntegrations(integrationData)
      } catch (reason) {
        if (!signal?.aborted) {
          notify(reason instanceof Error ? reason.message : t("Unable to load user profile."), true)
        }
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [notify],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadAll(controller.signal)
    return () => controller.abort()
  }, [loadAll])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const bind = params.get("bind")
    const status = params.get("status")
    if (!bind || !status) return
    const upper = bind.toUpperCase()
    const label = providerTitle(upper)
    if (upper === "TELEGRAM" || upper === "GOOGLE" || upper === "X") {
      setActiveTab(upper)
    }
    notify(
      status === "ok"
        ? isZh
          ? `${label} 绑定成功`
          : `${label} connected`
        : isZh
          ? `${label} 绑定失败`
          : `${label} connection failed`,
      status !== "ok",
    )
    window.history.replaceState({}, "", "/user/profile")
  }, [isZh, notify])

  useEffect(() => {
    if (!telegramModal) return
    const timer = window.setInterval(() => {
      void loadSocialBindings()
        .then((next) => {
          const tg = next.find((item) => item.provider === "TELEGRAM")
          if (tg?.bound && tg.telegramChatReady) {
            setProviders(next)
            setTelegramModal(null)
            void loadNotificationPreferences()
              .then(setPrefs)
              .catch(() => {})
            void loadIntegrationSummary()
              .then(setIntegrations)
              .catch(() => {})
            notify(isZh ? "Telegram 绑定成功" : "Telegram connected")
          }
        })
        .catch(() => {})
    }, 2500)
    return () => window.clearInterval(timer)
  }, [telegramModal, isZh, notify])

  useEffect(() => {
    if (activeApproval?.status !== "PENDING") return
    const approvalId = activeApproval.approvalId
    const timer = window.setInterval(() => {
      void loadTelegramApproval(approvalId)
        .then((next) => {
          if (next.status !== "PENDING") {
            setActiveApproval(next)
            void loadIntegrationSummary()
              .then(setIntegrations)
              .catch(() => {})
            notify(
              next.status === "APPROVED"
                ? isZh
                  ? "Telegram 审批已批准"
                  : "Approved via Telegram"
                : isZh
                  ? "Telegram 审批已拒绝"
                  : "Rejected via Telegram",
              next.status !== "APPROVED",
            )
          }
        })
        .catch(() => {})
    }, 2000)
    return () => window.clearInterval(timer)
  }, [activeApproval, isZh, notify])

  const handleUnbind = async (record: SocialProviderRecord) => {
    const handle = record.username
      ? `@${record.username.replace(/^@/, "")}`
      : record.email || record.displayName || ""
    const ok = await confirm({
      title: isZh
        ? `解绑 ${providerTitle(record.provider)}？`
        : `Disconnect ${providerTitle(record.provider)}?`,
      description: handle
        ? `${handle}${record.provider === "TELEGRAM" ? (isZh ? "（解绑将关闭 Telegram 通知）" : " (disables Telegram alerts)") : ""}`
        : isZh
          ? "可随时重新绑定。"
          : "You can reconnect anytime.",
      confirmLabel: isZh ? "解绑" : "Disconnect",
      danger: true,
    })
    if (!ok) return
    setBusyProvider(record.provider)
    try {
      await unbindSocialProvider(record.provider)
      notify(isZh ? `已解绑 ${providerTitle(record.provider)}` : "Disconnected")
      await loadAll()
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t("Unable to disconnect."), true)
    } finally {
      setBusyProvider(null)
    }
  }

  const handleBind = async (record: SocialProviderRecord) => {
    if (!record.configured) {
      notify(
        isZh
          ? `${providerTitle(record.provider)} 暂未配置`
          : `${providerTitle(record.provider)} not configured`,
        false,
      )
      return
    }
    setBusyProvider(record.provider)
    try {
      const started = await startSocialBind(record.provider)
      if (started.mode === "TELEGRAM_DEEP_LINK" && started.botDeepLink) {
        setTelegramModal(started)
        return
      }
      if (started.mode === "OAUTH_REDIRECT" && started.authorizeUrl) {
        window.location.href = started.authorizeUrl
        return
      }
      if (started.mode === "GOOGLE_ID_TOKEN" && started.googleClientId && started.stateToken) {
        const googleId = window.google?.accounts?.id
        if (!googleId) {
          notify(isZh ? "请刷新页面后重试 Google 绑定" : "Refresh to load Google Sign-In", true)
          return
        }
        googleId.initialize({
          client_id: started.googleClientId,
          nonce: started.stateToken,
          auto_select: false,
          cancel_on_tap_outside: true,
          itp_support: true,
          callback: (resp: { credential: string }) => {
            if (!resp.credential || !started.stateToken) return
            void completeGoogleBind(resp.credential, started.stateToken).then(
              () => {
                notify(isZh ? "Google 绑定成功" : "Google connected")
                void loadAll()
              },
              (err: unknown) => {
                notify(err instanceof Error ? err.message : t("Google binding failed."), true)
              },
            )
          },
        })
        googleId.prompt()
      }
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t("Unable to start binding."), true)
    } finally {
      setBusyProvider(null)
    }
  }

  const handleLogoClick = async (record: SocialProviderRecord) => {
    if (busyProvider) return
    if (record.provider === "TELEGRAM" || record.provider === "GOOGLE" || record.provider === "X") {
      setActiveTab(record.provider)
    }
    if (record.bound) {
      await handleUnbind(record)
      return
    }
    await handleBind(record)
  }

  const togglePref = async (key: "telegramEnabled" | TelegramPrefKey, nextValue: boolean) => {
    if (!prefs) return
    const previous = prefs
    setPrefs({ ...prefs, [key]: nextValue })
    setSavingPref(key)
    try {
      const updated = await updateNotificationPreferences({ [key]: nextValue })
      setPrefs(updated)
    } catch (reason) {
      setPrefs(previous)
      notify(reason instanceof Error ? reason.message : t("Failed to save preference."), true)
    } finally {
      setSavingPref(null)
    }
  }

  const handleTestTelegram = async () => {
    setTestingTelegram(true)
    try {
      const res = await sendTelegramTestNotification()
      notify(
        res.sent
          ? isZh
            ? "测试消息已发送"
            : "Test alert sent"
          : res.reason || (isZh ? "发送失败" : "Delivery failed"),
        !res.sent,
      )
      if (!res.sent) void loadAll()
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t("Test message failed."), true)
    } finally {
      setTestingTelegram(false)
    }
  }

  const handleRequestApproval = async () => {
    setRequestingApproval(true)
    try {
      const res = await requestTelegramApproval(
        "SECURITY_CHECK",
        isZh ? "高危操作 Telegram 一键审批确认" : "High-risk action approval check",
      )
      if (res.sent && res.approval) {
        setActiveApproval(res.approval)
        notify(isZh ? "审批请求已发至 Telegram，请点击批准或拒绝" : "Approval sent to Telegram")
      } else {
        notify(res.reason || (isZh ? "发送失败" : "Failed to send"), true)
      }
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t("Approval request failed."), true)
    } finally {
      setRequestingApproval(false)
    }
  }

  const byProvider = Object.fromEntries(providers.map((item) => [item.provider, item]))
  const telegramRecord = byProvider["TELEGRAM"]
  const googleRecord = byProvider["GOOGLE"]
  const xRecord = byProvider["X"]
  const telegramBound = Boolean(telegramRecord?.bound && telegramRecord.telegramChatReady)
  const displayName =
    session?.user.displayName || session?.user.email || `UID ${session?.user.userId ?? ""}`
  const uidText = String(session?.user.userId ?? "")

  return (
    <div className="account-content user-profile-page">
      {toast ? (
        <TradeToast message={toast.message} error={toast.error} onClose={() => setToast(null)} />
      ) : null}

      <section className="user-header-block">
        <div className="user-hero-identity">
          <div className="user-hero-avatar" aria-hidden="true">
            {displayName.trim().slice(0, 1).toUpperCase() || "U"}
          </div>
          <div className="user-hero-meta">
            <div className="user-hero-name-row">
              <h1>{displayName}</h1>
              <span className="user-vip-badge">
                <Crown size={12} aria-hidden="true" />
                VIP {vipLevel}
              </span>
              {kycStatus ? (
                <a href="/account/kyc" className={`user-kyc-badge tone-${kycStatus.toLowerCase()}`}>
                  {kycStatus === "VERIFIED" ? (
                    <ShieldCheck size={12} aria-hidden="true" />
                  ) : (
                    <IdCard size={12} aria-hidden="true" />
                  )}
                  <span>
                    {kycStatus === "VERIFIED"
                      ? isZh
                        ? `已认证${kycLevel ? ` · ${kycLevel}` : ""}`
                        : `Verified${kycLevel ? ` · ${kycLevel}` : ""}`
                      : kycStatus === "PENDING"
                        ? isZh
                          ? "认证审核中"
                          : "Pending KYC"
                        : kycStatus === "REJECTED"
                          ? isZh
                            ? "认证未通过 · 重新提交"
                            : "Rejected · Retry"
                          : kycStatus === "EXPIRED"
                            ? isZh
                              ? "认证已过期 · 去更新"
                              : "Expired · Renew"
                            : isZh
                              ? "未实名认证 · 去认证"
                              : "Unverified · Verify"}
                  </span>
                </a>
              ) : null}
            </div>
            <div className="user-hero-sub-row">
              {session?.user.email ? <span>{session.user.email}</span> : null}
              <button
                type="button"
                className="user-uid-chip"
                onClick={() => {
                  void navigator.clipboard.writeText(uidText).then(() => {
                    setCopiedUid(true)
                    window.setTimeout(() => setCopiedUid(false), 1800)
                  })
                }}
              >
                <span className="mono">UID {uidText}</span>
                {copiedUid ? <Check size={12} /> : <Copy size={12} />}
              </button>
            </div>
          </div>
        </div>

        <div className="social-logo-dock">
          {loading && providers.length === 0
            ? [0, 1, 2, 3].map((idx) => <span className="social-logo-skel" key={idx} />)
            : providers.map((item) => {
                const title = providerTitle(item.provider)
                const handle = item.username
                  ? `@${item.username.replace(/^@/, "")}`
                  : item.email || item.displayName || ""
                const tip = item.bound
                  ? `${title}${handle ? ` (${handle})` : ""} · ${isZh ? "已绑定，点击解绑" : "Connected"}`
                  : item.configured
                    ? `${isZh ? "绑定" : "Connect"} ${title}`
                    : `${title} · ${isZh ? "暂未配置" : "Not configured"}`
                return (
                  <button
                    key={item.provider}
                    type="button"
                    className={`social-logo-btn provider-${item.provider.toLowerCase()}${
                      item.bound ? " is-bound" : ""
                    }${!item.configured && !item.bound ? " is-unconfigured" : ""}`}
                    title={tip}
                    aria-label={tip}
                    aria-pressed={item.bound}
                    disabled={busyProvider === item.provider}
                    onClick={() => void handleLogoClick(item)}
                  >
                    <ProviderGlyph provider={item.provider} />
                    {item.provider !== "X" ? (
                      <span className="social-logo-name">{title}</span>
                    ) : null}
                    {item.bound ? (
                      <span className="social-bound-dot" aria-hidden="true">
                        <Check size={9} strokeWidth={3} />
                      </span>
                    ) : null}
                  </button>
                )
              })}
        </div>
      </section>

      <SecurityScoreBar
        score={integrations?.securityScore ?? null}
        currentPath="/user/profile"
        onSelectItem={(item) => {
          if (item.code === "TELEGRAM_ALERT") {
            setActiveTab("TELEGRAM")
            if (telegramRecord?.configured && !telegramBound) {
              void handleBind(telegramRecord)
            }
          } else if (item.code === "GOOGLE_BIND") {
            setActiveTab("GOOGLE")
            if (googleRecord?.configured && !googleRecord.bound) {
              void handleBind(googleRecord)
            }
          }
        }}
      />

      <section className="platform-tabs-section">
        <div
          className="platform-tab-bar"
          role="tablist"
          aria-label={isZh ? "平台功能设置" : "Platform settings"}
        >
          {(["TELEGRAM", "GOOGLE", "X"] as const).map((tab) => {
            const rec = byProvider[tab]
            const active = activeTab === tab
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={providerTitle(tab)}
                className={`platform-tab-btn${active ? " is-active" : ""}`}
                onClick={() => setActiveTab(tab)}
              >
                <ProviderGlyph provider={tab} size={16} />
                {tab !== "X" ? <span>{providerTitle(tab)}</span> : null}
                {rec?.bound ? <span className="platform-tab-dot" aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>

        <div className="platform-tab-panel" role="tabpanel">
          {activeTab === "TELEGRAM" ? (
            <div className="platform-pane">
              <div className="platform-pane-head">
                <div className="platform-pane-title">
                  <Bell size={16} aria-hidden="true" />
                  <strong>{isZh ? "Telegram 实时通知" : "Telegram Alerts"}</strong>
                  {telegramBound && telegramRecord?.username ? (
                    <span className="tg-handle-chip">
                      @{telegramRecord.username.replace(/^@/, "")}
                    </span>
                  ) : null}
                </div>
                <div className="platform-pane-actions">
                  {telegramBound ? (
                    <>
                      <Button
                        tone="outline"
                        loading={testingTelegram}
                        disabled={testingTelegram}
                        onClick={() => void handleTestTelegram()}
                      >
                        <Send size={13} aria-hidden="true" />
                        {isZh ? "测试" : "Test"}
                      </Button>
                      <input
                        type="checkbox"
                        {...({ switch: "" } as Record<string, string>)}
                        className="ux-switch"
                        aria-label={isZh ? "开启 Telegram 通知" : "Enable Telegram alerts"}
                        checked={Boolean(prefs?.telegramEnabled)}
                        disabled={savingPref === "telegramEnabled"}
                        onChange={(event) =>
                          void togglePref("telegramEnabled", event.target.checked)
                        }
                      />
                    </>
                  ) : telegramRecord ? (
                    <Button
                      tone="outline"
                      loading={busyProvider === "TELEGRAM"}
                      disabled={!telegramRecord.configured}
                      onClick={() => void handleBind(telegramRecord)}
                    >
                      {isZh ? "去绑定 Telegram" : "Connect Telegram"}
                    </Button>
                  ) : null}
                </div>
              </div>

              {telegramRecord?.botBlocked ? (
                <div className="tg-blocked-banner" role="alert">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>
                    {isZh
                      ? "Bot 已被屏蔽，请在 Telegram 发送 /start 后点击「测试」恢复。"
                      : "Bot is blocked. Send /start in Telegram, then tap Test."}
                  </span>
                </div>
              ) : null}

              <div
                className={`tg-category-grid${
                  telegramBound && prefs?.telegramEnabled ? "" : " is-muted"
                }`}
              >
                {TELEGRAM_CATEGORIES.map((cat) => (
                  <label className="tg-category-tile" key={cat.key}>
                    <span className={`tg-cat-icon tone-${cat.tone}`} aria-hidden="true">
                      {cat.icon}
                    </span>
                    <span className="tg-cat-label">{isZh ? cat.titleZh : cat.titleEn}</span>
                    <input
                      type="checkbox"
                      {...({ switch: "" } as Record<string, string>)}
                      className="ux-switch"
                      checked={Boolean(prefs?.[cat.key])}
                      disabled={!telegramBound || !prefs?.telegramEnabled || savingPref === cat.key}
                      onChange={(event) => void togglePref(cat.key, event.target.checked)}
                    />
                  </label>
                ))}
              </div>

              <div className="platform-sub-row">
                <div className="platform-sub-actions">
                  <Button
                    tone="outline"
                    loading={requestingApproval}
                    disabled={!telegramBound || requestingApproval}
                    onClick={() => void handleRequestApproval()}
                  >
                    <ShieldCheck size={14} aria-hidden="true" />
                    {isZh ? "高危审批确认测试" : "Test Approval"}
                  </Button>
                  {integrations ? (
                    <a
                      className="eco-link-btn"
                      href={`https://t.me/${integrations.telegram.botUsername}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink size={13} aria-hidden="true" />
                      {isZh ? "打开 Bot / Mini App" : "Open Bot / Mini App"}
                    </a>
                  ) : null}
                  {activeApproval ? (
                    <span className={`eco-pill tone-${activeApproval.status.toLowerCase()}`}>
                      {activeApproval.status === "PENDING"
                        ? isZh
                          ? "等待 Telegram 确认"
                          : "Pending"
                        : activeApproval.status === "APPROVED"
                          ? isZh
                            ? "已批准"
                            : "Approved"
                          : isZh
                            ? "已拒绝"
                            : "Rejected"}
                    </span>
                  ) : null}
                </div>
                {telegramRecord?.bound ? (
                  <button
                    type="button"
                    className="platform-unbind-link"
                    onClick={() => void handleUnbind(telegramRecord)}
                  >
                    <Unlink size={13} aria-hidden="true" />
                    {isZh ? "解绑" : "Disconnect"}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {activeTab === "GOOGLE" ? (
            <div className="platform-pane">
              <div className="platform-pane-head">
                <div className="platform-pane-title">
                  <ProviderGlyph provider="GOOGLE" size={16} />
                  <strong>{isZh ? "Google 工具与报表" : "Google Tools & Exports"}</strong>
                  {googleRecord?.bound ? (
                    <span className="eco-pill tone-approved">
                      {googleRecord.email ||
                        googleRecord.displayName ||
                        (isZh ? "已绑定" : "Connected")}
                    </span>
                  ) : null}
                </div>
                <div className="platform-pane-actions">
                  {googleRecord?.bound ? (
                    <button
                      type="button"
                      className="platform-unbind-link"
                      onClick={() => void handleUnbind(googleRecord)}
                    >
                      <Unlink size={13} aria-hidden="true" />
                      {isZh ? "解绑" : "Disconnect"}
                    </button>
                  ) : googleRecord ? (
                    <Button
                      tone="outline"
                      loading={busyProvider === "GOOGLE"}
                      disabled={!googleRecord.configured}
                      onClick={() => void handleBind(googleRecord)}
                    >
                      {isZh ? "去绑定 Google" : "Connect Google"}
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="platform-tool-list">
                <div className="platform-tool-row">
                  <div className="platform-tool-meta">
                    <strong>{isZh ? "对账与税务报表（CSV）" : "Account Statement (CSV)"}</strong>
                    <span>
                      {isZh
                        ? "导出最近 90 天资金账本，可直接导入 Google Drive / Sheets"
                        : "Export 90-day ledger CSV ready for Google Drive & Sheets"}
                    </span>
                  </div>
                  <a
                    className="eco-link-btn"
                    href="/api/v1/user/integrations/google/statement.csv?days=90"
                    download="aetern-statement-90d.csv"
                  >
                    <Download size={13} aria-hidden="true" />
                    {isZh ? "导出 CSV" : "Export CSV"}
                  </a>
                </div>

                <div className="platform-tool-row">
                  <div className="platform-tool-meta">
                    <strong>{isZh ? "交割与期权到期日历" : "Expiry Calendar Sync"}</strong>
                    <span>
                      {isZh
                        ? "将即将到期的交割合约与期权一键添加至 Google Calendar"
                        : "Add upcoming futures & options expiries to Google Calendar"}
                    </span>
                  </div>
                  <div className="platform-sub-actions">
                    <a
                      className="eco-link-btn"
                      href={
                        integrations?.google.upcomingExpiries[0]?.googleCalendarUrl ??
                        "/api/v1/user/integrations/google/calendar.ics"
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Calendar size={13} aria-hidden="true" />
                      {isZh ? "添加到日历" : "Add to Calendar"}
                    </a>
                    <a
                      className="eco-link-btn"
                      href="/api/v1/user/integrations/google/calendar.ics"
                      download="aetern-expiries.ics"
                    >
                      <Download size={13} aria-hidden="true" />
                      .ics
                    </a>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {activeTab === "X" ? (
            <div className="platform-pane">
              <div className="platform-pane-head">
                <div className="platform-pane-title">
                  <ProviderGlyph provider="X" size={16} />
                  <strong>{isZh ? "分享与 KOL 成长" : "Sharing & KOL"}</strong>
                  {integrations?.x.kolEligible ? (
                    <span className="eco-pill tone-approved">KOL</span>
                  ) : null}
                </div>
                <div className="platform-pane-actions">
                  {xRecord?.bound ? (
                    <button
                      type="button"
                      className="platform-unbind-link"
                      onClick={() => void handleUnbind(xRecord)}
                    >
                      <Unlink size={13} aria-hidden="true" />
                      {isZh ? "解绑" : "Disconnect"}
                    </button>
                  ) : xRecord ? (
                    <Button
                      tone="outline"
                      loading={busyProvider === "X"}
                      disabled={!xRecord.configured}
                      onClick={() => void handleBind(xRecord)}
                    >
                      {xRecord.configured
                        ? isZh
                          ? "去绑定 X"
                          : "Connect X"
                        : isZh
                          ? "暂未配置"
                          : "Not configured"}
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="platform-tool-list">
                <div className="platform-tool-row">
                  <div className="platform-tool-meta">
                    <strong>{isZh ? "一键晒单与专属邀请分享" : "Share PnL & Referral"}</strong>
                    <span>
                      {isZh
                        ? "自动携带您的专属邀请链接发布至 X，好友注册交易即可获得返佣"
                        : "Post with your referral link directly to X"}
                    </span>
                  </div>
                  <div className="platform-sub-actions">
                    {integrations ? (
                      <a
                        className="eco-link-btn primary"
                        href={integrations.x.shareIntentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Share2 size={13} aria-hidden="true" />
                        {isZh ? "发布到 X" : "Post to X"}
                      </a>
                    ) : null}
                    <a className="eco-link-btn" href="/affiliate">
                      <Crown size={13} aria-hidden="true" />
                      {isZh ? "邀请返佣" : "Affiliate"}
                    </a>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {telegramModal ? (
        <StandardDialog
          title={isZh ? "绑定 Telegram" : "Connect Telegram"}
          onClose={() => setTelegramModal(null)}
        >
          <div className="tg-bind-dialog-body">
            <p className="tg-bind-step-desc">
              {isZh
                ? "打开官方 Bot 点击「Start」即可完成绑定，页面将自动刷新。"
                : "Open the official Bot and tap Start to complete binding."}
            </p>
            <div className="tg-bind-actions">
              <a
                className="tg-open-bot-btn"
                href={telegramModal.botDeepLink ?? "#"}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={15} aria-hidden="true" />
                {isZh ? "打开 Telegram" : "Open Telegram"}
              </a>
              <Button
                tone="outline"
                onClick={() => {
                  if (!telegramModal.botDeepLink) return
                  void navigator.clipboard.writeText(telegramModal.botDeepLink).then(() => {
                    notify(isZh ? "链接已复制" : "Link copied")
                  })
                }}
              >
                <Copy size={14} aria-hidden="true" />
                {isZh ? "复制链接" : "Copy"}
              </Button>
            </div>
            <div className="tg-bind-waiting">
              <span className="tg-pulse-dot" aria-hidden="true" />
              <span>{isZh ? "等待确认中..." : "Waiting..."}</span>
            </div>
          </div>
        </StandardDialog>
      ) : null}

      {confirmDialog}
    </div>
  )
}
