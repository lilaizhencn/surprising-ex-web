import { z } from "zod"
import { request } from "./client"

export const SocialProviderSchema = z.object({
  provider: z.string(),
  configured: z.boolean(),
  bound: z.boolean(),
  username: z.string().nullable().optional(),
  displayName: z.string().nullable().optional(),
  avatarUrl: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  telegramChatReady: z.boolean().optional().default(false),
  botBlocked: z.boolean().optional().default(false),
  boundAt: z.string().nullable().optional(),
})

export type SocialProviderRecord = z.infer<typeof SocialProviderSchema>

const SocialBindingListSchema = z.object({
  providers: z.array(SocialProviderSchema),
})

const StartBindSchema = z.object({
  provider: z.string(),
  mode: z.string(),
  authorizeUrl: z.string().nullable().optional(),
  botDeepLink: z.string().nullable().optional(),
  botUsername: z.string().nullable().optional(),
  stateToken: z.string().nullable().optional(),
  googleClientId: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
})

export type StartBindPayload = z.infer<typeof StartBindSchema>

export const NotificationPreferenceSchema = z.object({
  userId: z.union([z.number(), z.string()]).optional(),
  marketVolatilityPush: z.boolean().optional(),
  marketVolatilityInApp: z.boolean().optional(),
  marketVolatilityThresholdPct: z.union([z.number(), z.string()]).optional(),
  securityLoginPush: z.boolean().optional(),
  securityLoginEmail: z.boolean().optional(),
  tradingFillPush: z.boolean().optional(),
  tradingFillInApp: z.boolean().optional(),
  liquidationRiskPush: z.boolean().optional(),
  liquidationRiskInApp: z.boolean().optional(),
  assetTransferPush: z.boolean().optional(),
  assetTransferInApp: z.boolean().optional(),
  c2cOrderPush: z.boolean().optional(),
  c2cOrderInApp: z.boolean().optional(),
  telegramEnabled: z.boolean().default(false),
  telegramSecurityAlert: z.boolean().default(true),
  telegramAssetTransfer: z.boolean().default(true),
  telegramLiquidationRisk: z.boolean().default(true),
  telegramTradingFill: z.boolean().default(false),
  telegramC2cOrder: z.boolean().default(true),
  telegramMarketVolatility: z.boolean().default(false),
  telegramKycStatus: z.boolean().default(true),
  updatedAt: z.string().nullable().optional(),
})

export type NotificationPreferenceRecord = z.infer<typeof NotificationPreferenceSchema>

const TelegramTestResultSchema = z.object({
  sent: z.boolean(),
  reason: z.string().optional(),
})

export async function loadSocialBindings(
  signal?: AbortSignal,
): Promise<readonly SocialProviderRecord[]> {
  const res = await request("/api/v1/user/social-bindings", SocialBindingListSchema, {
    ...(signal ? { signal } : {}),
  })
  return res.providers
}

export async function startSocialBind(provider: string): Promise<StartBindPayload> {
  return request(
    `/api/v1/user/social-bindings/${encodeURIComponent(provider)}/start`,
    StartBindSchema,
    {
      method: "POST",
    },
  )
}

export async function completeGoogleBind(
  credential: string,
  nonce: string,
): Promise<SocialProviderRecord> {
  return request("/api/v1/user/social-bindings/google/complete", SocialProviderSchema, {
    method: "POST",
    body: { credential, nonce, platform: "WEB" },
  })
}

export async function unbindSocialProvider(provider: string): Promise<void> {
  await request(
    `/api/v1/user/social-bindings/${encodeURIComponent(provider)}`,
    z.object({ unbound: z.boolean() }),
    { method: "DELETE" },
  )
}

export async function loadNotificationPreferences(
  signal?: AbortSignal,
): Promise<NotificationPreferenceRecord> {
  return request("/api/v1/user/notification-preferences", NotificationPreferenceSchema, {
    ...(signal ? { signal } : {}),
  })
}

export async function updateNotificationPreferences(
  patch: Partial<NotificationPreferenceRecord>,
): Promise<NotificationPreferenceRecord> {
  return request("/api/v1/user/notification-preferences", NotificationPreferenceSchema, {
    method: "PUT",
    body: patch,
  })
}

export async function sendTelegramTestNotification(): Promise<{
  sent: boolean
  reason?: string | undefined
}> {
  return request("/api/v1/user/notification-preferences/telegram/test", TelegramTestResultSchema, {
    method: "POST",
  })
}

const TelegramApprovalSchema = z.object({
  approvalId: z.string(),
  actionType: z.string(),
  summary: z.string(),
  status: z.string(),
  createdAt: z.string().nullable().optional(),
  decidedAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
})

export type TelegramApprovalRecord = z.infer<typeof TelegramApprovalSchema>

const SecurityScoreItemSchema = z.object({
  code: z.string(),
  titleZh: z.string(),
  titleEn: z.string(),
  weight: z.number(),
  completed: z.boolean(),
  actionPath: z.string(),
})

export const SecurityScoreSchema = z.object({
  score: z.number(),
  maxScore: z.number().default(100),
  level: z.enum(["LOW", "MEDIUM", "HIGH"]),
  completedCount: z.number(),
  totalCount: z.number(),
  items: z.array(SecurityScoreItemSchema),
})

export type SecurityScoreItem = z.infer<typeof SecurityScoreItemSchema>
export type SecurityScore = z.infer<typeof SecurityScoreSchema>

const IntegrationSummarySchema = z.object({
  securityScore: SecurityScoreSchema.optional(),
  telegram: z.object({
    bound: z.boolean(),
    botUsername: z.string(),
    miniAppUrl: z.string(),
    recentApprovals: z.array(TelegramApprovalSchema),
  }),
  google: z.object({
    bound: z.boolean(),
    upcomingExpiries: z.array(
      z.object({
        symbol: z.string(),
        contractType: z.string(),
        expiryTime: z.string(),
        googleCalendarUrl: z.string(),
      }),
    ),
  }),
  x: z.object({
    bound: z.boolean(),
    username: z.string(),
    kolEligible: z.boolean(),
    inviteCode: z.string(),
    referralUrl: z.string(),
    shareIntentUrl: z.string(),
  }),
})

export type IntegrationSummary = z.infer<typeof IntegrationSummarySchema>

export async function loadSecurityScore(signal?: AbortSignal): Promise<SecurityScore> {
  return request("/api/v1/user/integrations/security-score", SecurityScoreSchema, {
    ...(signal ? { signal } : {}),
  })
}

export async function loadIntegrationSummary(signal?: AbortSignal): Promise<IntegrationSummary> {
  return request("/api/v1/user/integrations/summary", IntegrationSummarySchema, {
    ...(signal ? { signal } : {}),
  })
}

export async function requestTelegramApproval(
  actionType = "TEST_APPROVAL",
  summary?: string,
): Promise<{
  sent: boolean
  reason?: string | undefined
  approval?: TelegramApprovalRecord | undefined
}> {
  return request(
    "/api/v1/user/integrations/telegram/approvals",
    z.object({
      sent: z.boolean(),
      reason: z.string().optional(),
      approval: TelegramApprovalSchema.optional(),
    }),
    {
      method: "POST",
      body: { actionType, ...(summary ? { summary } : {}) },
    },
  )
}

export async function loadTelegramApproval(approvalId: string): Promise<TelegramApprovalRecord> {
  return request(
    `/api/v1/user/integrations/telegram/approvals/${encodeURIComponent(approvalId)}`,
    TelegramApprovalSchema,
  )
}

export async function claimSocialTask(taskCode: string): Promise<{
  claimed: boolean
  taskCode: string
  rewardLabel: string
}> {
  return request(
    `/api/v1/user/integrations/tasks/${encodeURIComponent(taskCode)}/claim`,
    z.object({
      claimed: z.boolean(),
      taskCode: z.string(),
      rewardLabel: z.string(),
    }),
    { method: "POST" },
  )
}
