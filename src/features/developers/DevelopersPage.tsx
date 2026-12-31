import {
  Check,
  Copy,
  Download,
  KeyRound,
  Layers,
  Lock,
  Radio,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react"
import { useMemo, useState } from "react"
import { t, useLocale } from "../../i18n"
import { config } from "../../lib/config"
import clientSource from "./native-client.mjs?raw"
import "./DevelopersPage.css"

const sections = [
  ["connect", "Connection"],
  ["subaccounts", "Sub-accounts & Permissions"],
  ["authentication", "Signing and permissions"],
  ["rest", "REST API"],
  ["websocket", "WebSocket"],
  ["limits", "Rate limits"],
  ["example", "Executable example"],
] as const

const products = [
  "SPOT",
  "LINEAR_PERPETUAL",
  "INVERSE_PERPETUAL",
  "LINEAR_DELIVERY",
  "INVERSE_DELIVERY",
  "OPTION",
] as const

type ProductCode = (typeof products)[number]
type EndpointCategory = "ALL" | "PUBLIC" | "ACCOUNT" | "TRADING" | "AUTOMATION"

interface EndpointDoc {
  readonly method: "GET" | "POST" | "PUT" | "DELETE"
  readonly path: string
  readonly permission: "Public" | "READ" | "TRADE"
  readonly category: Exclude<EndpointCategory, "ALL">
  readonly purposeEn: string
  readonly purposeZh: string
}

const endpoints: readonly EndpointDoc[] = [
  {
    method: "GET",
    path: "/api/v1/time",
    permission: "Public",
    category: "PUBLIC",
    purposeEn: "Server time in milliseconds",
    purposeZh: "获取服务器毫秒时间戳",
  },
  {
    method: "GET",
    path: "/api/v1/instruments/list",
    permission: "Public",
    category: "PUBLIC",
    purposeEn: "Instrument catalog and precision rules",
    purposeZh: "合约列表与价格/数量步长精度",
  },
  {
    method: "GET",
    path: "/api/v1/instruments/asset-scales",
    permission: "Public",
    category: "PUBLIC",
    purposeEn: "Asset decimal scales",
    purposeZh: "币种最小精度配置",
  },
  {
    method: "GET",
    path: "/api/v1/trading/market/orderbook",
    permission: "Public",
    category: "PUBLIC",
    purposeEn: "L2 Order book snapshot (symbol & depth)",
    purposeZh: "L2 深度盘口快照",
  },
  {
    method: "GET",
    path: "/api/v1/accounts/balances",
    permission: "READ",
    category: "ACCOUNT",
    purposeEn: "Authenticated account (or sub-account) balances",
    purposeZh: "查询当前认证账号（或子账号）资产余额",
  },
  {
    method: "GET",
    path: "/api/v1/accounts/positions",
    permission: "READ",
    category: "ACCOUNT",
    purposeEn: "Open derivative positions",
    purposeZh: "查询当前持仓明细",
  },
  {
    method: "GET",
    path: "/api/v1/liquidations/orders",
    permission: "READ",
    category: "ACCOUNT",
    purposeEn: "User risk liquidation history",
    purposeZh: "查询风控强平记录（区分止盈止损）",
  },
  {
    method: "GET",
    path: "/api/v1/trading/orders/open",
    permission: "READ",
    category: "TRADING",
    purposeEn: "Open resting orders",
    purposeZh: "查询当前未成交委托",
  },
  {
    method: "POST",
    path: "/api/v1/trading/orders",
    permission: "TRADE",
    category: "TRADING",
    purposeEn: "Place order (supports attached TP/SL bracket)",
    purposeZh: "下单（支持附加开仓止盈止损，单产品线限 20 笔未成交）",
  },
  {
    method: "POST",
    path: "/api/v1/trading/orders/cancel",
    permission: "TRADE",
    category: "TRADING",
    purposeEn: "Cancel an open order",
    purposeZh: "撤销单笔未成交委托",
  },
  {
    method: "POST",
    path: "/api/v1/trading/orders/close-position",
    permission: "TRADE",
    category: "TRADING",
    purposeEn: "Market close position (auto-cancels conflicting reduceOnly)",
    purposeZh: "市价全平（自动先撤未成交平仓挂单并清空 TP/SL）",
  },
  {
    method: "GET",
    path: "/api/v1/trading/orders/commands/{commandId}",
    permission: "READ",
    category: "TRADING",
    purposeEn: "Query authoritative command receipt",
    purposeZh: "查询异步指令权威回执",
  },
  {
    method: "GET",
    path: "/api/v1/trading/orders/brackets",
    permission: "READ",
    category: "TRADING",
    purposeEn: "List TP/SL brackets bound to resting open orders",
    purposeZh: "查询未成交委托绑定的止盈止损（Valkey 持久化）",
  },
  {
    method: "PUT",
    path: "/api/v1/trading/orders/{orderId}/bracket",
    permission: "TRADE",
    category: "TRADING",
    purposeEn: "Add or update TP/SL on a resting open order",
    purposeZh: "新增或修改未成交委托绑定的止盈止损",
  },
  {
    method: "DELETE",
    path: "/api/v1/trading/orders/{orderId}/bracket",
    permission: "TRADE",
    category: "TRADING",
    purposeEn: "Remove TP/SL from a resting open order",
    purposeZh: "取消未成交委托绑定的止盈止损",
  },
  {
    method: "POST",
    path: "/api/v1/trading/trigger-orders/batch",
    permission: "TRADE",
    category: "TRADING",
    purposeEn: "Place multi-tier TP/SL or atomic OCO trigger orders",
    purposeZh: "批量创建多档止盈止损或原子 OCO 条件单（单边上限 5 档）",
  },
  {
    method: "POST",
    path: "/api/v1/trading/grid/create",
    permission: "TRADE",
    category: "AUTOMATION",
    purposeEn: "Create and start a grid trading bot",
    purposeZh: "创建并启动网格机器人策略（Valkey 持久化）",
  },
  {
    method: "POST",
    path: "/api/v1/trading/grid/{strategyId}/pause",
    permission: "TRADE",
    category: "AUTOMATION",
    purposeEn: "Pause a running grid bot and cancel resting grid orders",
    purposeZh: "暂停网格策略并撤回网格挂单",
  },
  {
    method: "POST",
    path: "/api/v1/trading/grid/{strategyId}/resume",
    permission: "TRADE",
    category: "AUTOMATION",
    purposeEn: "Resume a paused grid bot at latest market price",
    purposeZh: "按最新市价恢复已暂停的网格策略",
  },
  {
    method: "POST",
    path: "/api/v1/trading/grid/{strategyId}/stop",
    permission: "TRADE",
    category: "AUTOMATION",
    purposeEn: "Stop a grid bot and cancel all grid orders",
    purposeZh: "停止网格策略并撤销全部挂单",
  },
]

const limits = [
  ["READ", "100 / 200", "50 / 100", "—"],
  ["ORDER", "10 / 20", "5 / 10", "120 / min"],
  ["CANCEL", "15 / 30", "7 / 15", "180 / min"],
  ["CANCEL_ALL", "1 / 5", "1 / 2", "—"],
  ["RECEIPT", "20 / 40", "10 / 20", "—"],
  ["FUNDS", "2 / 5", "1 / 2", "—"],
  ["SECURITY", "2 / 10", "1 / 5", "—"],
  ["WEBSOCKET", "20 / 512", "10 / 256", "—"],
] as const

export function DevelopersPage() {
  const locale = useLocale()
  const isZh = locale.toLowerCase().startsWith("zh")
  const origin = config.apiBaseUrl || window.location.origin
  const [activeProduct, setActiveProduct] = useState<ProductCode>("LINEAR_PERPETUAL")
  const [endpointFilter, setEndpointFilter] = useState<EndpointCategory>("ALL")
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const copyText = (id: string, value: string) => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedId(id)
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600)
    })
  }

  const filteredEndpoints = useMemo(
    () =>
      endpointFilter === "ALL"
        ? endpoints
        : endpoints.filter((item) => item.category === endpointFilter),
    [endpointFilter],
  )

  const orderExample = useMemo(
    () =>
      JSON.stringify(
        {
          userId: "<authenticated userId or subUserId>",
          clientOrderId: "strategy-20261231-001",
          instrumentId: "<catalog instrumentId>",
          side: "BUY",
          orderType: "LIMIT",
          timeInForce: "GTC",
          priceTicks: 485000,
          quantitySteps: 1,
          marginMode: "CROSS",
          positionSide: "NET",
          reduceOnly: false,
          postOnly: false,
          takeProfitPriceTicks: activeProduct === "SPOT" ? 0 : 520000,
          stopLossPriceTicks: activeProduct === "SPOT" ? 0 : 465000,
          tpSlPriceSource: "MARK",
        },
        null,
        2,
      ),
    [activeProduct],
  )

  const wsExample = useMemo(
    () =>
      `{"op":"apiChallenge","id":"challenge"}\n\nHMAC-SHA256(Secret, "WS\\n/ws/v1\\n" + challenge + "\\n" + apiKey + "\\n" + timestamp)\n\n{"op":"authenticateApiKey","id":"auth","apiKey":"<Key>","timestamp":<milliseconds>,"signature":"<hex>"}\n{"op":"subscribe","id":"depth","channel":"depth","productLine":"${activeProduct}","instrumentId":"<catalog instrumentId>"}\n{"op":"subscribe","id":"account","channel":"accountState","productLine":"${activeProduct}"}\n{"op":"ping","id":"heartbeat"}`,
    [activeProduct],
  )

  return (
    <div className="container section developers-page">
      <div className="developers-hero">
        <div className="developers-hero-main">
          <div className="developers-hero-badges">
            <span className="dev-pill is-cyan">
              <Radio size={12} aria-hidden="true" /> REST · WebSocket
            </span>
            <span className="dev-pill">
              <Layers size={12} aria-hidden="true" />
              {isZh ? "6 条产品线统一网关" : "6 Product Lines"}
            </span>
            <span className="dev-pill is-up">
              <ShieldCheck size={12} aria-hidden="true" />
              {isZh ? "支持子账号独立 API Key" : "Sub-Account API Ready"}
            </span>
          </div>
          <h1>{t("Open platform")}</h1>
          <p className="developers-hero-sub">
            {isZh
              ? "一套 HMAC-SHA256 鉴权与统一网关，低延迟接入现货、U/币本位永续、交割与期权六大产品线，原生支持主/子账号权限隔离与实时风控保护。"
              : t("Connect to six product lines with one API Key and one gateway.")}
          </p>
        </div>
        <div className="developers-hero-actions">
          <a className="button button-primary" href="/api">
            <KeyRound size={15} aria-hidden="true" />
            <span>{t("Manage API keys")}</span>
          </a>
          <a className="button button-outline" href="#example">
            <Terminal size={15} aria-hidden="true" />
            <span>{isZh ? "快速示例" : "Quickstart"}</span>
          </a>
        </div>
      </div>

      <div className="developers-layout">
        <nav className="developers-toc" aria-label={t("Documentation sections")}>
          <span className="developers-toc-title">{isZh ? "文档目录" : "Contents"}</span>
          {sections.map(([id, title]) => (
            <a key={id} href={`#${id}`}>
              {id === "subaccounts" && isZh ? "子账号与权限隔离" : t(title)}
            </a>
          ))}
        </nav>

        <div className="developers-content">
          <section id="connect" className="dev-card">
            <div className="dev-section-head">
              <h2>{t("Connection")}</h2>
              <span className="dev-section-tag">HTTPS / WSS</span>
            </div>

            <div className="dev-endpoint-cards">
              <div className="dev-endpoint-card">
                <span className="dev-endpoint-label">REST Base URL</span>
                <div className="dev-endpoint-value">
                  <code className="mono">{origin}</code>
                  <button
                    type="button"
                    className="dev-copy-btn"
                    onClick={() => copyText("rest-url", origin)}
                  >
                    {copiedId === "rest-url" ? <Check size={13} /> : <Copy size={13} />}
                    <span>
                      {copiedId === "rest-url"
                        ? isZh
                          ? "已复制"
                          : "Copied"
                        : isZh
                          ? "复制"
                          : "Copy"}
                    </span>
                  </button>
                </div>
              </div>
              <div className="dev-endpoint-card">
                <span className="dev-endpoint-label">WebSocket URL</span>
                <div className="dev-endpoint-value">
                  <code className="mono">{config.wsBaseUrl}</code>
                  <button
                    type="button"
                    className="dev-copy-btn"
                    onClick={() => copyText("ws-url", config.wsBaseUrl)}
                  >
                    {copiedId === "ws-url" ? <Check size={13} /> : <Copy size={13} />}
                    <span>
                      {copiedId === "ws-url"
                        ? isZh
                          ? "已复制"
                          : "Copied"
                        : isZh
                          ? "复制"
                          : "Copy"}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <div className="dev-product-picker">
              <span className="dev-picker-label">
                {isZh ? "选择产品线预览代码（productLine）：" : "Select productLine for examples:"}
              </span>
              <div className="developers-products" role="tablist">
                {products.map((product) => (
                  <button
                    key={product}
                    type="button"
                    role="tab"
                    aria-selected={activeProduct === product}
                    className={activeProduct === product ? "active" : ""}
                    onClick={() => setActiveProduct(product)}
                  >
                    {product}
                  </button>
                ))}
              </div>
            </div>

            <p>
              {t(
                "Read the instrument catalog before trading. priceTicks and quantitySteps are integers; priceTickUnits, quantityStepUnits and asset scales determine their units. Do not assume every asset has 8 decimals. Preserve int64 IDs, sequences and amounts with an integer-safe JSON parser; never round them through JavaScript Number.",
              )}
            </p>
          </section>

          <section id="subaccounts" className="dev-card">
            <div className="dev-section-head">
              <h2>{isZh ? "子账号与 API Key 权限闭环" : "Sub-accounts & API Key Isolation"}</h2>
              <span className="dev-section-tag is-up">
                <Lock size={11} aria-hidden="true" /> {isZh ? "严格隔离" : "Isolated"}
              </span>
            </div>

            <div className="dev-rules-grid">
              <div className="dev-rule-box">
                <h3>
                  {isZh ? "1. 资金与仓位严格按 subUserId 隔离" : "1. Isolated Funds & Positions"}
                </h3>
                <p>
                  {isZh
                    ? "主账号可在「开发者 API」为指定子账号签发独立 API Key。该 Key 自动绑定子账号的 subUserId，查询余额、持仓、委托和下单全部仅作用于该子账号自身资产；网关同时强制校验 URL Query 与 JSON Body 中的 userId，杜绝跨账号越权。"
                    : "Master accounts can issue API keys scoped to a specific subUserId. Balances, positions, orders, and trades stay strictly isolated to that sub-account, with gateway enforcement on both query and JSON body userId."}
                </p>
              </div>
              <div className="dev-rule-box">
                <h3>
                  {isZh
                    ? "2. 权限取交集（现货 / 合约分权）"
                    : "2. Effective Permission Intersection"}
                </h3>
                <p>
                  {isZh
                    ? "子账号 API Key 生效权限 = Key 权限 ∩ 子账号权限：只开启 TRADE_SPOT 的子账号无法在永续/交割/期权下单；只读（READONLY）子账号无法签发或执行 TRADE 写操作；所有子账号 API Key 禁止授予 WITHDRAW 对外提币权限。"
                    : "Effective access equals API Key Scope ∩ Sub-Account Permissions. TRADE_SPOT sub-accounts cannot trade derivatives; READONLY sub-accounts cannot place orders; WITHDRAW is never granted to sub-account API keys."}
                </p>
              </div>
              <div className="dev-rule-box">
                <h3>{isZh ? "3. 冻结即时熔断（REST + WS）" : "3. Instant Freeze Kill-Switch"}</h3>
                <p>
                  {isZh
                    ? "主账号在子账号管理页冻结某子账号后，状态实时同步至 Valkey：该子账号名下所有 API Key 的 REST 读/写请求与私有 WebSocket 订阅立即全部拒绝（403 / 1008），无需等待缓存过期。"
                    : "Freezing a sub-account immediately invalidates all REST reads, writes, and private WebSocket sessions for its API keys via Valkey state checks."}
                </p>
              </div>
              <div className="dev-rule-box">
                <h3>{isZh ? "4. 挂单上限与自动防刷冷却" : "4. Open Order Cap & Auto-Cooldown"}</h3>
                <p>
                  {isZh
                    ? "单账号在单条产品线下最多允许 20 笔未成交挂单（reduceOnly 平仓单豁免）；2 分钟内连续触发 3 次下单/撤单限流将自动进入渐进冷却（30s → 60s → 120s → 240s → 300s），到期自动恢复。"
                    : "Up to 20 open orders per product line (reduceOnly exempt). Three rate-limit violations within 2 minutes trigger automatic progressive trading cooldown (30s up to 300s) with automatic recovery."}
                </p>
              </div>
            </div>
          </section>

          <section id="authentication" className="dev-card">
            <div className="dev-section-head">
              <h2>{t("Signing and permissions")}</h2>
              <span className="dev-section-tag">HMAC-SHA256</span>
            </div>
            <p>
              {t(
                "READ permits private queries and subscriptions. TRADE is required for placing and cancelling orders and own-account transfers. WITHDRAW is required for the supported withdrawal API and does not bypass withdrawal verification. TRADE and WITHDRAW require a non-empty IP/CIDR allowlist; /0 is rejected. A Key never grants administrator access or cross-user transfers.",
              )}
            </p>
            <div className="dev-code-wrap">
              <div className="dev-code-bar">
                <span>{isZh ? "原生 REST 规范签名串" : "Native REST Canonical String"}</span>
                <button
                  type="button"
                  className="dev-copy-btn"
                  onClick={() =>
                    copyText(
                      "canonical",
                      "UPPERCASE_METHOD\n/path/without/query\nsorted_form_encoded_query_without_signature\nhex_sha256_of_exact_body_bytes",
                    )
                  }
                >
                  {copiedId === "canonical" ? <Check size={12} /> : <Copy size={12} />}
                  <span>
                    {copiedId === "canonical"
                      ? isZh
                        ? "已复制"
                        : "Copied"
                      : isZh
                        ? "复制"
                        : "Copy"}
                  </span>
                </button>
              </div>
              <pre>
                <code>
                  {
                    "UPPERCASE_METHOD\n/path/without/query\nsorted_form_encoded_query_without_signature\nhex_sha256_of_exact_body_bytes"
                  }
                </code>
              </pre>
            </div>
            <p>
              {t(
                "Sort decoded query parameter names lexicographically, retain repeated values in their original order, then form-encode UTF-8 names and values (space becomes +). timestamp, recvWindow and signature may occur only once. Hash the exact body bytes sent, or an empty body for GET. Do not change JSON whitespace after signing. Include productLine in the signed query and do not send a conflicting product header. Bearer and API Key authentication cannot be mixed.",
              )}
            </p>
          </section>

          <section id="rest" className="dev-card">
            <div className="dev-section-head">
              <h2>{t("REST API")}</h2>
              <div className="dev-filter-tabs" role="tablist">
                {(
                  [
                    ["ALL", isZh ? "全部" : "All"],
                    ["PUBLIC", isZh ? "公共行情" : "Public"],
                    ["ACCOUNT", isZh ? "账户与强平" : "Account"],
                    ["TRADING", isZh ? "交易与 TP/SL" : "Trading"],
                    ["AUTOMATION", isZh ? "网格机器人" : "Grid Bot"],
                  ] as const
                ).map(([code, label]) => (
                  <button
                    key={code}
                    type="button"
                    role="tab"
                    aria-selected={endpointFilter === code}
                    className={endpointFilter === code ? "active" : ""}
                    onClick={() => setEndpointFilter(code)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="developers-table">
              <table>
                <thead>
                  <tr>
                    <th>{t("Method")}</th>
                    <th>{t("Path")}</th>
                    <th>{t("Permission")}</th>
                    <th>{t("Purpose")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEndpoints.map((ep) => (
                    <tr key={`${ep.method}:${ep.path}`}>
                      <td>
                        <span className={`dev-method is-${ep.method.toLowerCase()}`}>
                          {ep.method}
                        </span>
                      </td>
                      <td>
                        <code className="mono">{ep.path}</code>
                      </td>
                      <td>
                        <span className={`dev-scope is-${ep.permission.toLowerCase()}`}>
                          {t(ep.permission)}
                        </span>
                      </td>
                      <td>{isZh ? ep.purposeZh : ep.purposeEn}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="dev-code-wrap">
              <div className="dev-code-bar">
                <span>
                  {isZh
                    ? `下单请求体示例（${activeProduct}）`
                    : `Order Body Example (${activeProduct})`}
                </span>
                <button
                  type="button"
                  className="dev-copy-btn"
                  onClick={() => copyText("order-body", orderExample)}
                >
                  {copiedId === "order-body" ? <Check size={12} /> : <Copy size={12} />}
                  <span>
                    {copiedId === "order-body"
                      ? isZh
                        ? "已复制"
                        : "Copied"
                      : isZh
                        ? "复制"
                        : "Copy"}
                  </span>
                </button>
              </div>
              <pre>
                <code>{orderExample}</code>
              </pre>
            </div>
          </section>

          <section id="websocket" className="dev-card">
            <div className="dev-section-head">
              <h2>WebSocket</h2>
              <span className="dev-section-tag">Challenge-Response</span>
            </div>
            <p>
              {t(
                "Public subscriptions need no authentication. Send apiChallenge, sign the returned data.challenge, then authenticateApiKey on the same connection. The challenge expires after 60 seconds and is single-use; the proof timestamp window is 5 seconds. An authenticated Key session expires after 15 minutes. Reconnect and obtain a new challenge rather than reusing a proof.",
              )}
            </p>
            <div className="dev-code-wrap">
              <div className="dev-code-bar">
                <span>
                  {isZh
                    ? `WebSocket 认证与订阅（${activeProduct}）`
                    : `WS Auth & Subscribe (${activeProduct})`}
                </span>
                <button
                  type="button"
                  className="dev-copy-btn"
                  onClick={() => copyText("ws-ex", wsExample)}
                >
                  {copiedId === "ws-ex" ? <Check size={12} /> : <Copy size={12} />}
                  <span>
                    {copiedId === "ws-ex" ? (isZh ? "已复制" : "Copied") : isZh ? "复制" : "Copy"}
                  </span>
                </button>
              </div>
              <pre>
                <code>{wsExample}</code>
              </pre>
            </div>
            <p>
              {t(
                "Public channels: marketList (one product-line quote list; derivatives use the mark as price), depth, trades, bookTicker, candles (also pass period), index, mark, funding and openInterest. Private channels: accountState, orders, triggerOrders, executionReports, positions, accountRisk and positionRisk. Availability follows the product. Private subscriptions bind to the authenticated user; API Keys cannot use C2C commands. Existing JWT clients continue using authenticate with token.",
              )}
            </p>
          </section>

          <section id="limits" className="dev-card">
            <div className="dev-section-head">
              <h2>{t("Rate limits")}</h2>
              <span className="dev-section-tag is-warn">
                <Zap size={11} aria-hidden="true" />{" "}
                {isZh ? "自动渐进冷却已开启" : "Auto-Cooldown Active"}
              </span>
            </div>
            <p>
              {isZh
                ? "所有请求采用 Redis Lua 原子令牌桶跨网关限流。当同一账号 2 分钟内连续触发 3 次下单/撤单限流时，自动进入渐进式交易冷却（30s → 60s → 120s → 240s → 300s），冷却期间仅拦截交易写操作，读接口不受影响，到期自动解除。"
                : "All requests share atomic Redis Lua token buckets across Gateway nodes. Triggering 3 order/cancel rejections within 2 minutes activates progressive trading cooldown (30s up to 300s); read endpoints remain unaffected."}
            </p>
            <div className="developers-table">
              <table>
                <thead>
                  <tr>
                    <th>{t("Operation")}</th>
                    <th>{t("User: rate / burst")}</th>
                    <th>{t("Key: rate / burst")}</th>
                    <th>{isZh ? "分钟级上限" : "Per-minute cap"}</th>
                  </tr>
                </thead>
                <tbody>
                  {limits.map(([group, user, key, perMin]) => (
                    <tr key={group}>
                      <td className="mono">{group}</td>
                      <td className="mono">{user}</td>
                      <td className="mono">{key}</td>
                      <td className="mono">{perMin}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="dev-code-wrap">
              <div className="dev-code-bar">
                <span>
                  {isZh ? "限流 / 冷却响应示例（HTTP 429）" : "Rate Limit / Cooldown Response"}
                </span>
              </div>
              <pre>
                <code>{`HTTP 429 Too Many Requests\nRetry-After: 30\n{"code":"RATE_LIMITED","group":"TRADING_COOLDOWN","retryAfterSeconds":30}`}</code>
              </pre>
            </div>
          </section>

          <section id="example" className="dev-card">
            <div className="dev-section-head">
              <h2>{t("Executable example")}</h2>
              <span className="dev-section-tag">Node.js 22+</span>
            </div>
            <p>
              {t(
                "Download the Node.js 22+ example. Set API_BASE_URL, API_KEY, API_SECRET and PRODUCT_LINE locally; MODE=rest reads balances and MODE=ws authenticates and watches accountState for one minute. Keep your clock synchronized for WS proofs. The example prints financial JSON as raw text and performs no automatic retries.",
              )}
            </p>
            <div className="dev-example-actions">
              <a
                className="button button-primary"
                href={`data:text/javascript;charset=utf-8,${encodeURIComponent(clientSource)}`}
                download="native-client.mjs"
              >
                <Download size={15} aria-hidden="true" /> native-client.mjs
              </a>
              <button
                type="button"
                className="button button-outline"
                onClick={() => copyText("client-src", clientSource)}
              >
                {copiedId === "client-src" ? <Check size={15} /> : <Copy size={15} />}
                <span>
                  {copiedId === "client-src"
                    ? isZh
                      ? "已复制源码"
                      : "Source copied"
                    : isZh
                      ? "复制完整源码"
                      : "Copy source"}
                </span>
              </button>
            </div>
            <details className="dev-source-details">
              <summary>{t("View source")}</summary>
              <pre>
                <code>{clientSource}</code>
              </pre>
            </details>
          </section>
        </div>
      </div>
    </div>
  )
}
