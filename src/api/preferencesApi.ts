import { z } from "zod"
import { request } from "./client"

const UserPreferencesSchema = z.object({
  language: z.string().nullable().optional(),
  currency: z.string().nullable().optional(),
})

export type UserPreferencesPayload = z.infer<typeof UserPreferencesSchema>

export async function loadUserPreferences(signal?: AbortSignal): Promise<UserPreferencesPayload> {
  return request("/api/v1/auth/preferences", UserPreferencesSchema, {
    method: "GET",
    ...(signal ? { signal } : {}),
  })
}

export async function saveUserPreferences(patch: {
  readonly language?: string
  readonly currency?: string
}): Promise<UserPreferencesPayload> {
  return request("/api/v1/auth/preferences", UserPreferencesSchema, {
    method: "PUT",
    body: JSON.stringify(patch),
  })
}
