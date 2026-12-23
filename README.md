# Surprising EX Web

User-facing trading terminal for [Surprising EX](https://github.com/lilaizhencn/surprising-ex). This repository is the web frontend. The exchange API and matching engine live in `surprising-ex`.

The app is React 19, TypeScript, and Vite. It covers six product lines: spot, USDT-margined perpetual, coin-margined perpetual, USDT-margined delivery, coin-margined delivery, and options. Markets, the trading ticket, assets, transfers, deposits, withdrawals, C2C, affiliate, developer API keys, announcements, and identity verification are in this app.

The gateway stores the login session in an HttpOnly cookie. Write requests send that cookie with `credentials: include` and `X-CSRF-Token`.

## Related Projects

| Application | Repository | Local path when cloned alongside this project |
| --- | --- | --- |
| Exchange backend | [surprising-ex](https://github.com/lilaizhencn/surprising-ex) | `../surprising-ex/` |
| Mobile app (iOS and Android) | [surprising-client](https://github.com/lilaizhencn/surprising-client) | `../surprising-client/` |
| Admin console | [surprising-admin-web](https://github.com/lilaizhencn/surprising-admin-web) | `../surprising-admin-web/` |

## Requirements

- Node.js 22.16+
- Bun

## Run locally

```bash
bun install --frozen-lockfile
cp .env.example .env.local
bun run dev
```

The dev server listens on `127.0.0.1`. It proxies `/api` to `http://localhost:9094` and `/ws` to `ws://localhost:9094`, unless `VITE_API_PROXY_TARGET` or `VITE_WS_PROXY_TARGET` is set. Product-specific WebSocket prefixes use their own local ports; see `vite.config.ts`.

Set `VITE_ENABLE_DEMO_DATA=true` only for visual work when the backend is unavailable. The default is off, and demo figures are labeled on the page.

## Checks

```bash
bun run typecheck
bun run lint
bun run test
bun run build
```

## Deploy

[`wrangler.jsonc`](wrangler.jsonc) publishes `dist` as a Cloudflare Worker static site. Browser navigations fall back to the single-page app. Missing module requests return an uncached 404. If the entry module fails before React starts, the page retries once per minute at most. Production API and WebSocket origins are the public values in [`.env.production`](.env.production): `https://ex-api.tokdou.com` and `wss://ex-api.tokdou.com/ws/v1`. The browser calls those origins directly. Response headers are in [`public/_headers`](public/_headers). Keep tokens and other secrets out of the repository.

## Documentation

| Topic | Document |
|---|---|
| API contracts | [docs/api/README.md](docs/api/README.md) |
| Realtime subscriptions | [REALTIME.md](REALTIME.md) |
| Frontend architecture | [docs/architecture/README.md](docs/architecture/README.md) |
| Flow records | [docs/validation](docs/validation) |
| Additional notes | [README_CN.md](README_CN.md) |
