import { describe, expect, it, vi } from "vitest"
import {
  markNotificationReadBeforeNavigation,
  resolveNotificationRouteLabel,
} from "./NotificationsPage"

describe("markNotificationReadBeforeNavigation", () => {
  it("completes mark-read and notifies listeners even after the page unmounts", async () => {
    let resolveRequest!: () => void
    const markRead = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRequest = resolve
        }),
    )
    const onUpdated = vi.fn()
    const pageLifetime = new AbortController()
    const onCompletedWhileMounted = vi.fn(() => {
      if (!pageLifetime.signal.aborted) {
        throw new Error("Expected page to be unmounted")
      }
    })

    const task = markNotificationReadBeforeNavigation("42", {
      markRead,
      onUpdated,
      onCompletedWhileMounted,
    })

    // Simulate immediate SPA navigation unmounting NotificationsPage before the request finishes.
    pageLifetime.abort()
    resolveRequest()
    await task

    expect(markRead).toHaveBeenCalledTimes(1)
    expect(markRead).toHaveBeenCalledWith("42")
    expect(onUpdated).toHaveBeenCalledTimes(1)
    expect(onCompletedWhileMounted).toHaveBeenCalledTimes(1)
  })

  it("swallows errors cleanly without dispatching an update event", async () => {
    const markRead = vi.fn(() => Promise.reject(new Error("network down")))
    const onUpdated = vi.fn()
    const onCompletedWhileMounted = vi.fn()

    await markNotificationReadBeforeNavigation("99", {
      markRead,
      onUpdated,
      onCompletedWhileMounted,
    })

    expect(markRead).toHaveBeenCalledWith("99")
    expect(onUpdated).not.toHaveBeenCalled()
    expect(onCompletedWhileMounted).not.toHaveBeenCalled()
  })
})

describe("resolveNotificationRouteLabel", () => {
  it("maps known routes to explicit destination labels instead of a generic View details label", () => {
    expect(resolveNotificationRouteLabel("/security")).toBe("Security Center")
    expect(resolveNotificationRouteLabel("/account/security")).toBe("Security Center")
    expect(resolveNotificationRouteLabel("/assets/withdraw")).toBe("Assets")
    expect(resolveNotificationRouteLabel("/orders")).toBe("Orders")
    expect(resolveNotificationRouteLabel("/c2c")).toBe("C2C")
    expect(resolveNotificationRouteLabel("/notifications")).toBeNull()
  })
})
