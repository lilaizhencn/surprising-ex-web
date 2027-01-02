import { z } from "zod"
import { request } from "./client"
import { AuthSessionSchema, LoginChallengeSchema } from "./types"

export type SocialLoginProvider = "x" | "instagram"

const TokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const ProvidersSchema = z.object({
  x: z.object({ enabled: z.boolean() }),
  instagram: z.object({ enabled: z.boolean() }),
})
const FlowSchema = z.object({
  flowId: TokenSchema,
  verifier: TokenSchema,
  authorizationUrl: z.url(),
  expiresAt: z.iso.datetime({ offset: true }),
})
const ResultSchema = z.union([
  AuthSessionSchema,
  LoginChallengeSchema,
  z.object({ pending: z.literal(true) }),
])

export const socialAuthApi = {
  providers: (signal?: AbortSignal) =>
    request("/api/v1/auth/social/providers", ProvidersSchema, {
      ...(signal ? { signal } : {}),
    }),
  start: (provider: SocialLoginProvider, inviteCode?: string, signal?: AbortSignal) =>
    request(`/api/v1/auth/social/${provider}/start`, FlowSchema, {
      method: "POST",
      body: inviteCode?.trim() ? { inviteCode: inviteCode.trim() } : {},
      ...(signal ? { signal } : {}),
    }),
  complete: (
    provider: SocialLoginProvider,
    flow: z.infer<typeof FlowSchema>,
    signal?: AbortSignal,
  ) =>
    request(`/api/v1/auth/social/${provider}/complete`, ResultSchema, {
      method: "POST",
      body: { flowId: flow.flowId, verifier: flow.verifier },
      ...(signal ? { signal } : {}),
    }),
}

export async function waitForSocialLogin(
  provider: SocialLoginProvider,
  flow: z.infer<typeof FlowSchema>,
  signal: AbortSignal,
) {
  while (Date.now() < Date.parse(flow.expiresAt)) {
    signal.throwIfAborted()
    const result = await socialAuthApi.complete(provider, flow, signal)
    if (!("pending" in result)) return result
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer)
        reject(signal.reason)
      }
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort)
        resolve()
      }, 1500)
      signal.addEventListener("abort", onAbort, { once: true })
      if (signal.aborted) onAbort()
    })
  }
  throw new Error("Authorization expired. Please try again.")
}
