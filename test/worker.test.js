import { expect, it, vi } from "vitest"
import worker from "../worker.js"

it.each(["/assets/index-old.js", "/assets/endpoints-old.js", "/assets/app-old.css"])(
  "does not send the app shell for a missing resource %s",
  async (path) => {
    const env = { ASSETS: { fetch: vi.fn() } }
    for (const headers of [{}, { "Sec-Fetch-Mode": "cors" }]) {
      const response = await worker.fetch(
        new Request(`https://example.test${path}`, { headers }),
        env,
      )
      expect(response.status).toBe(404)
      expect(response.headers.get("Cache-Control")).toBe("no-store")
    }
    expect(env.ASSETS.fetch).not.toHaveBeenCalled()
  },
)

it.each(["/assets/ledger", "/trade/spot"])(
  "keeps deep links without fetch metadata %s",
  async (path) => {
    const env = { ASSETS: { fetch: vi.fn().mockResolvedValue(new Response("app")) } }
    const response = await worker.fetch(new Request(`https://example.test${path}`), env)
    expect(await response.text()).toBe("app")
    expect(env.ASSETS.fetch).toHaveBeenCalledWith(new URL("https://example.test/"), {
      method: "GET",
    })
  },
)
