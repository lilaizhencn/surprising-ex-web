// Cloudflare serves existing files and SPA navigations before invoking this handler.
// Keep extensionless deep links working for clients without Sec-Fetch-Mode.
// biome-ignore lint/style/noDefaultExport: Cloudflare Workers requires a default handler.
export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (
      (request.method === "GET" || request.method === "HEAD") &&
      !request.headers.has("Sec-Fetch-Mode") &&
      !/\/[^/]+\.[^/]+$/.test(url.pathname)
    ) {
      return env.ASSETS.fetch(new URL("/", url), { method: request.method })
    }
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } })
  },
}
