import {
  AlertTriangle,
  Bell,
  Check,
  Copy,
  Crown,
  ExternalLink,
  Handshake,
  IdCard,
  Link2,
  Send,
  ShieldAlert,
  TrendingUp,
  Unlink,
  Wallet,
  Zap,
} from "lucide-react"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { loadMyVipStatus } from "../../api/accountApi"
import {
  completeGoogleBind,
  loadNotificationPreferences,
  loadSocialBindings,
  type NotificationPreferenceRecord,
  type SocialProviderRecord,
  type StartBindPayload,
  sendTelegramTestNotification,
  startSocialBind,
  unbindSocialProvider,
  updateNotificationPreferences,
} from "../../api/socialApi"
import { useConfirmDialog } from "../../components/ui/ConfirmDialog"
import { Button, Panel } from "../../components/ui/Primitives"
import { StandardDialog } from "../../components/ui/StandardDialog"
import { t, useLocale } from "../../i18n"
import { useSession } from "../../state/session"
import { TradeToast } from "../trading/TradePageOverlays"
import "./UserProfilePage.css"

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
  readonly descZh: string
  readonly descEn: string
  readonly tone: string
  readonly icon: ReactNode
}[] = [
  {
    key: "telegramSecurityAlert",
    titleZh: "安全告警",
    titleEn: "Security alerts",
    descZh: "新设备或异地登录、改密、2FA 变更与 API 密钥创建",
    descEn: "New device logins, password or 2FA updates, and API key creation",
    tone: "amber",
    icon: <ShieldAlert size={16} />,
  },
  {
    key: "telegramAssetTransfer",
    titleZh: "资产变动",
    titleEn: "Asset movements",
    descZh: "链上充币到账、提币审核与打币结果、账户划转通知",
    descEn: "On-chain deposits, withdrawal status updates, and transfers",
    tone: "emerald",
    icon: <Wallet size={16} />,
  },
  {
    key: "telegramLiquidationRisk",
    titleZh: "风控与强平预警",
    titleEn: "Margin & liquidation alerts",
    descZh: "保证金率预警、强平触发与自动减仓（ADL）提醒",
    descEn: "Margin ratio warnings, liquidation triggers, and ADL notices",
    tone: "rose",
    icon: <AlertTriangle size={16} />,
  },
  {
    key: "telegramTradingFill",
    titleZh: "交易成交与策略",
    titleEn: "Order fills & triggers",
    descZh: "委托完全成交、止盈止损触发及网格策略状态变更",
    descEn: "Order fills, TP/SL triggers, and grid strategy updates",
    tone: "cyan",
    icon: <Zap size={16} />,
  },
  {
    key: "telegramC2cOrder",
    titleZh: "C2C 订单提醒",
    titleEn: "C2C order updates",
    descZh: "新订单创建、对方已付款、放币完成与申诉进展",
    descEn: "New orders, buyer payment confirmations, release, and appeals",
    tone: "violet",
    icon: <Handshake size={16} />,
  },
  {
    key: "telegramMarketVolatility",
    titleZh: "行情异动提醒",
    titleEn: "Market volatility",
    descZh: "关注或持仓合约短时涨跌幅超过设定阈值时推送",
    descEn: "Alerts when watched or held symbols move beyond your threshold",
    tone: "sky",
    icon: <TrendingUp size={16} />,
  },
  {
    key: "telegramKycStatus",
    titleZh: "身份认证（KYC）",
    titleEn: "Identity verification",
    descZh: "身份认证审核结果及证件即将到期或过期提醒",
    descEn: "KYC review outcomes and document expiration reminders",
    tone: "teal",
    icon: <IdCard size={16} />,
  },
]

function ProviderGlyph({ provider }: { readonly provider: string }) {
  switch (provider) {
    case "GOOGLE":
      return (
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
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
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            fill="#26A5E4"
            d="M20.7 4.4c.4-.2.8.1.7.6l-2.9 13.8c-.1.5-.6.8-1.1.5l-4.5-3.3-2.2 2.1c-.2.2-.6.1-.7-.2l-.8-4.5 8.2-7.4c.3-.2.1-.6-.2-.4L6.7 12l-3.9-1.2c-.5-.2-.5-.8 0-1l17.9-5.4z"
          />
        </svg>
      )
    case "X":
      return (
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
          <path
            fill="currentColor"
            d="M18.2 3h3.3l-7.2 8.2L22.8 21h-6.6l-5.2-6.8L5 21H1.7l7.7-8.8L1.2 3H8l4.7 6.2L18.2 3zm-1.2 16.2h1.8L7.1 4.7H5.2l11.8 14.5z"
          />
        </svg>
      )
    case "INSTAGRAM":
      return (
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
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
      return <Link2 size={16} />
  }
}

function providerTitle(provider: string): string {
  switch (provider) {
    case "GOOGLE":
      return "Google"
    case "TELEGRAM":
      return "Telegram"
    case "X":
      return "X (Twitter)"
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
  const [providers, setProviders] = useState<readonly SocialProviderRecord[]>([])
  const [prefs, setPrefs] = useState<NotificationPreferenceRecord | null>(null)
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
        const [bindings, notifications, vip] = await Promise.all([
          loadSocialBindings(signal),
          loadNotificationPreferences(signal),
          loadMyVipStatus().catch(() => ({ currentTierLevel: 0 })),
        ])
        if (signal?.aborted) return
        setProviders(bindings)
        setPrefs(notifications)
        setVipLevel(Number(vip.currentTierLevel ?? 0) || 0)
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

  // Check OAuth callback query status (?bind=x&status=ok)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const bind = params.get("bind")
    const status = params.get("status")
    if (!bind || !status) return
    const label = providerTitle(bind.toUpperCase())
    if (status === "ok") {
      notify(isZh ? `${label} 账号绑定成功` : `${label} account connected`)
    } else {
      notify(isZh ? `${label} 绑定未完成，请重试` : `${label} connection failed`, true)
    }
    window.history.replaceState({}, "", "/user/profile")
  }, [isZh, notify])

  // Poll binding status while Telegram deep-link modal is open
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
            notify(
              isZh
                ? "Telegram 绑定成功，实时通知通道已自动开启"
                : "Telegram connected and real-time notifications enabled",
            )
          }
        })
        .catch(() => {})
    }, 2500)
    return () => window.clearInterval(timer)
  }, [telegramModal, isZh, notify])

  const handleBind = async (record: SocialProviderRecord) => {
    if (!record.configured) {
      notify(
        isZh
          ? `${providerTitle(record.provider)} 暂未配置应用密钥，配置后即可一键绑定`
          : `${providerTitle(record.provider)} OAuth credentials are not configured yet`,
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
          notify(
            isZh
              ? "请先在登录页或刷新页面加载 Google 授权组件后再试"
              : "Google Identity script is not loaded yet",
            true,
          )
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
                notify(isZh ? "Google 账号绑定成功" : "Google account connected")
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

  const handleUnbind = async (record: SocialProviderRecord) => {
    const ok = await confirm({
      title: isZh
        ? `解除 ${providerTitle(record.provider)} 绑定？`
        : `Disconnect ${providerTitle(record.provider)}?`,
      description:
        record.provider === "TELEGRAM"
          ? isZh
            ? "解绑后将自动关闭 Telegram 实时通知推送，可随时重新绑定。"
            : "Telegram real-time alerts will be turned off until you reconnect."
          : isZh
            ? "解绑后将无法使用该第三方账号快捷登录，可随时重新绑定。"
            : "You can reconnect this provider anytime.",
      confirmLabel: isZh ? "确认解绑" : "Disconnect",
      danger: true,
    })
    if (!ok) return
    setBusyProvider(record.provider)
    try {
      await unbindSocialProvider(record.provider)
      notify(isZh ? `已解除 ${providerTitle(record.provider)} 绑定` : "Account disconnected")
      await loadAll()
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t("Unable to disconnect."), true)
    } finally {
      setBusyProvider(null)
    }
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
      if (res.sent) {
        notify(
          isZh ? "测试通知已发送至您的 Telegram，请查收" : "Test alert delivered to your Telegram",
        )
      } else {
        notify(res.reason || (isZh ? "发送失败，请检查绑定状态" : "Delivery failed"), true)
        void loadAll()
      }
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t("Test message failed."), true)
    } finally {
      setTestingTelegram(false)
    }
  }

  const telegramRecord = providers.find((item) => item.provider === "TELEGRAM")
  const telegramBound = Boolean(telegramRecord?.bound && telegramRecord.telegramChatReady)
  const displayName =
    session?.user.displayName || session?.user.email || `UID ${session?.user.userId ?? ""}`
  const uidText = String(session?.user.userId ?? "")

  return (
    <div className="account-content user-profile-page">
      {toast ? (
        <TradeToast message={toast.message} error={toast.error} onClose={() => setToast(null)} />
      ) : null}

      <Panel className="user-hero-card">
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
      </Panel>

      <section className="user-section" aria-label={isZh ? "第三方账号绑定" : "Connected accounts"}>
        <div className="user-section-head">
          <h2>{isZh ? "第三方账号绑定" : "Connected accounts"}</h2>
          <p>
            {isZh
              ? "绑定主流平台账号以支持快捷登录，绑定 Telegram 后即可开启交易所实时通知推送。"
              : "Link third-party accounts for quick sign-in and connect Telegram to enable real-time alerts."}
          </p>
        </div>

        <div className="social-binding-grid">
          {loading && providers.length === 0
            ? [0, 1, 2, 3].map((idx) => (
                <Panel className="social-binding-card is-skeleton" key={idx}>
                  <span className="social-skel-circle" />
                  <span className="social-skel-line" />
                </Panel>
              ))
            : providers.map((item) => {
                const accountDesc = item.bound
                  ? item.username
                    ? `@${item.username.replace(/^@/, "")}`
                    : item.email || item.displayName || (isZh ? "已绑定" : "Connected")
                  : item.configured
                    ? isZh
                      ? "未绑定"
                      : "Not connected"
                    : isZh
                      ? "暂未配置应用密钥"
                      : "Pending OAuth setup"

                return (
                  <Panel className="social-binding-card" key={item.provider}>
                    <div className="social-card-left">
                      <span className={`social-brand-icon provider-${item.provider.toLowerCase()}`}>
                        <ProviderGlyph provider={item.provider} />
                      </span>
                      <div className="social-card-meta">
                        <div className="social-card-title-row">
                          <strong>{providerTitle(item.provider)}</strong>
                          <span
                            className={`social-status-pill ${
                              item.bound
                                ? "tone-bound"
                                : item.configured
                                  ? "tone-idle"
                                  : "tone-pending"
                            }`}
                          >
                            {item.bound
                              ? isZh
                                ? "已绑定"
                                : "Connected"
                              : item.configured
                                ? isZh
                                  ? "未绑定"
                                  : "Not linked"
                                : isZh
                                  ? "待配置"
                                  : "Setup required"}
                          </span>
                        </div>
                        <span className="social-card-sub">{accountDesc}</span>
                      </div>
                    </div>
                    <div className="social-card-actions">
                      {item.bound ? (
                        <Button
                          tone="outline"
                          disabled={busyProvider === item.provider}
                          onClick={() => void handleUnbind(item)}
                        >
                          <Unlink size={14} aria-hidden="true" />
                          {isZh ? "解绑" : "Disconnect"}
                        </Button>
                      ) : (
                        <Button
                          tone={item.configured ? "primary" : "outline"}
                          loading={busyProvider === item.provider}
                          disabled={Boolean(busyProvider) || !item.configured}
                          onClick={() => void handleBind(item)}
                        >
                          <Link2 size={14} aria-hidden="true" />
                          {item.configured
                            ? isZh
                              ? "去绑定"
                              : "Connect"
                            : isZh
                              ? "即将开放"
                              : "Coming soon"}
                        </Button>
                      )}
                    </div>
                  </Panel>
                )
              })}
        </div>
      </section>

      <section className="user-section" aria-label={isZh ? "Telegram 实时通知" : "Telegram alerts"}>
        <div className="user-section-head">
          <div className="user-section-title-row">
            <h2>
              <Bell size={18} aria-hidden="true" />
              {isZh ? "Telegram 实时通知" : "Telegram real-time alerts"}
            </h2>
            {telegramBound ? (
              <Button
                tone="outline"
                loading={testingTelegram}
                disabled={testingTelegram}
                onClick={() => void handleTestTelegram()}
              >
                <Send size={14} aria-hidden="true" />
                {isZh ? "发送测试消息" : "Send test alert"}
              </Button>
            ) : null}
          </div>
          <p>
            {isZh
              ? "通过官方 Telegram Bot 毫秒级推送安全、资产、风控强平、成交与 C2C 动态。"
              : "Receive instant security, funding, margin risk, trade, and C2C alerts via our official Telegram Bot."}
          </p>
        </div>

        {!telegramBound ? (
          <Panel className="tg-unbound-callout">
            <div className="tg-unbound-copy">
              <ProviderGlyph provider="TELEGRAM" />
              <div>
                <strong>
                  {isZh ? "绑定 Telegram 后即可开启实时推送" : "Connect Telegram to enable alerts"}
                </strong>
                <p>
                  {isZh
                    ? "点击下方按钮跳转 Telegram Bot 并发送 /start，页面将自动完成绑定并解锁全部通知开关。"
                    : "Open our Telegram Bot and tap Start; this page will detect the connection automatically."}
                </p>
              </div>
            </div>
            {telegramRecord ? (
              <Button
                loading={busyProvider === "TELEGRAM"}
                disabled={!telegramRecord.configured}
                onClick={() => void handleBind(telegramRecord)}
              >
                <ExternalLink size={14} aria-hidden="true" />
                {isZh ? "立即绑定 Telegram" : "Connect Telegram"}
              </Button>
            ) : null}
          </Panel>
        ) : (
          <Panel className="tg-pref-panel">
            {telegramRecord?.botBlocked ? (
              <div className="tg-blocked-banner" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>
                  {isZh
                    ? "检测到您已屏蔽或停用 Telegram Bot，请重新向 Bot 发送 /start 后点击「发送测试消息」恢复推送。"
                    : "Our Telegram Bot appears blocked. Unblock it and send /start, then click Send test alert."}
                </span>
              </div>
            ) : null}

            <label className="tg-master-row">
              <div className="tg-pref-info">
                <strong>{isZh ? "开启 Telegram 实时通知" : "Enable Telegram notifications"}</strong>
                <span>
                  {isZh
                    ? `当前接收账号：${telegramRecord?.username ? `@${telegramRecord.username.replace(/^@/, "")}` : telegramRecord?.displayName || "已绑定"}`
                    : `Delivering to ${telegramRecord?.username ? `@${telegramRecord.username.replace(/^@/, "")}` : telegramRecord?.displayName || "connected account"}`}
                </span>
              </div>
              <input
                type="checkbox"
                {...({ switch: "" } as Record<string, string>)}
                className="ux-switch"
                checked={Boolean(prefs?.telegramEnabled)}
                disabled={savingPref === "telegramEnabled"}
                onChange={(event) => void togglePref("telegramEnabled", event.target.checked)}
              />
            </label>

            <div className={`tg-category-list${prefs?.telegramEnabled ? "" : " is-muted"}`}>
              {TELEGRAM_CATEGORIES.map((cat) => (
                <label className="tg-category-row" key={cat.key}>
                  <span className={`tg-cat-icon tone-${cat.tone}`} aria-hidden="true">
                    {cat.icon}
                  </span>
                  <div className="tg-pref-info">
                    <strong>{isZh ? cat.titleZh : cat.titleEn}</strong>
                    <span>{isZh ? cat.descZh : cat.descEn}</span>
                  </div>
                  <input
                    type="checkbox"
                    {...({ switch: "" } as Record<string, string>)}
                    className="ux-switch"
                    checked={Boolean(prefs?.[cat.key])}
                    disabled={!prefs?.telegramEnabled || savingPref === cat.key}
                    onChange={(event) => void togglePref(cat.key, event.target.checked)}
                  />
                </label>
              ))}
            </div>
          </Panel>
        )}
      </section>

      {telegramModal ? (
        <StandardDialog
          title={isZh ? "绑定 Telegram 账号" : "Connect Telegram"}
          onClose={() => setTelegramModal(null)}
        >
          <div className="tg-bind-dialog-body">
            <p className="tg-bind-step-desc">
              {isZh
                ? "点击下方按钮打开 Telegram 官方 Bot 并点击「开始 / Start」，完成后本页面将自动同步绑定状态（有效期 10 分钟）。"
                : "Open our official Telegram Bot below and tap Start. This page will automatically detect completion."}
            </p>
            <div className="tg-bind-actions">
              <a
                className="tg-open-bot-btn"
                href={telegramModal.botDeepLink ?? "#"}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={15} aria-hidden="true" />
                {isZh ? "打开 Telegram 完成绑定" : "Open Telegram Bot"}
              </a>
              <Button
                tone="outline"
                onClick={() => {
                  if (!telegramModal.botDeepLink) return
                  void navigator.clipboard.writeText(telegramModal.botDeepLink).then(() => {
                    notify(isZh ? "绑定链接已复制" : "Binding link copied")
                  })
                }}
              >
                <Copy size={14} aria-hidden="true" />
                {isZh ? "复制链接" : "Copy link"}
              </Button>
            </div>
            <div className="tg-bind-waiting">
              <span className="tg-pulse-dot" aria-hidden="true" />
              <span>
                {isZh ? "等待 Telegram 确认中..." : "Waiting for Telegram confirmation..."}
              </span>
            </div>
          </div>
        </StandardDialog>
      ) : null}

      {confirmDialog}
    </div>
  )
}
