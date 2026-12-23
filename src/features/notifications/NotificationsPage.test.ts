import { describe, expect, it, vi } from "vitest"
import { markNotificationReadBeforeNavigation } from "./NotificationsPage"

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
