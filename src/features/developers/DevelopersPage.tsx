import {
  AlertTriangle,
  Check,
  Code2,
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
import javaSdkSource from "./sdks/SurprisingClient.java?raw"
import goSdkSource from "./sdks/surprising_client.go?raw"
import pySdkSource from "./sdks/surprising_client.py?raw"
import jsSdkSource from "./sdks/surprising-client.mjs?raw"
import "./DevelopersPage.css"

const sections = [
  ["connect", "Connection"],
  ["subaccounts", "Sub-accounts & Permissions"],
  ["authentication", "Signing and permissions"],
  ["rest", "REST API"],
  ["websocket", "WebSocket"],
  ["limits", "Rate limits"],
  ["errors", "Error codes"],
  ["example", "Multi-language SDKs"],
] as const

type SdkLanguage = "node" | "python" | "go" | "java"

interface SdkSpec {
  readonly id: SdkLanguage
  readonly label: string
  readonly runtime: string
  readonly filename: string
  readonly mime: string
  readonly runCmd: string
  readonly source: string
}

const sdkSpecs: readonly [SdkSpec, ...SdkSpec[]] = [
  {
    id: "node",
    label: "Node.js",
    runtime: "Node.js 22+ · 0 deps",
    filename: "surprising-client.mjs",
    mime: "text/javascript;charset=utf-8",
    runCmd:
      "API_BASE_URL=https://... API_KEY=sx_... API_SECRET=... PRODUCT_LINE=LINEAR_PERPETUAL MODE=rest node surprising-client.mjs",
    source: jsSdkSource,
  },
  {
    id: "python",
    label: "Python",
    runtime: "Python 3.10+ · stdlib",
    filename: "surprising_client.py",
    mime: "text/x-python;charset=utf-8",
    runCmd:
      "API_BASE_URL=https://... API_KEY=sx_... API_SECRET=... PRODUCT_LINE=LINEAR_PERPETUAL python3 surprising_client.py",
    source: pySdkSource,
  },
  {
    id: "go",
    label: "Go",
    runtime: "Go 1.22+ · stdlib",
    filename: "surprising_client.go",
    mime: "text/plain;charset=utf-8",
    runCmd:
      "API_BASE_URL=https://... API_KEY=sx_... API_SECRET=... PRODUCT_LINE=LINEAR_PERPETUAL go run surprising_client.go",
    source: goSdkSource,
  },
  {
    id: "java",
    label: "Java",
    runtime: "Java 17+ · stdlib",
    filename: "SurprisingClient.java",
    mime: "text/x-java-source;charset=utf-8",
    runCmd:
      "API_BASE_URL=https://... API_KEY=sx_... API_SECRET=... PRODUCT_LINE=LINEAR_PERPETUAL java SurprisingClient.java",
    source: javaSdkSource,
  },
]

interface ErrorCodeDoc {
  readonly status: string
  readonly code: string
  readonly causeZh: string
  readonly causeEn: string
  readonly actionZh: string
  readonly actionEn: string
}

const errorCodeDocs: readonly ErrorCodeDoc[] = [
  {
    status: "400",
    code: "INVALID_REQUEST / INVALID_ORDER_PRICE",
    causeZh: "请求 JSON 格式错误、字段缺失、价格超出合约保护区间或批量大小超限。",
    causeEn:
      "Malformed JSON, missing required fields, price outside contract bands, or batch too large.",
    actionZh: "检查合约步长与必填字段（如 takeProfitPriceTicks 默认传 0），修正参数后再提交。",
    actionEn:
      "Validate contract tick/step bounds and required fields (default TP/SL ticks to 0) before retrying.",
  },
  {
    status: "400",
    code: "OPEN_ORDER_LIMIT_EXCEEDED",
    causeZh: "单账号在单条产品线下未成交挂单数量已达到上限（20 笔，reduceOnly 豁免）。",
    causeEn:
      "Account reached the 20 open-order cap for this product line (reduceOnly orders exempt).",
    actionZh: "先撤销部分不活跃挂单或停止冗余网格策略后再提交新委托。",
    actionEn:
      "Cancel stale open orders or pause/stop unused grid strategies before placing new orders.",
  },
  {
    status: "401",
    code: "UNAUTHORIZED",
    causeZh:
      "API Key 无效、签名不匹配、时间戳超出 recvWindow（默认 5000ms）或混用了 Bearer Token。",
    causeEn:
      "Invalid API Key, signature mismatch, timestamp outside recvWindow (default 5000ms), or mixed Bearer auth.",
    actionZh: "调用 /api/v1/time 校准时钟，确保仅携带 X-API-Key 且签名体与发送字节流完全一致。",
    actionEn:
      "Sync clock with /api/v1/time, send only X-API-Key, and hash the exact transmitted JSON bytes.",
  },
  {
    status: "403",
    code: "ACCOUNT_FROZEN / ACCESS_DENIED",
    causeZh:
      "账号/子账号已冻结、API Key 权限不足（如 READONLY 调写接口）、IP 不在白名单或传入了不匹配的 userId。",
    causeEn:
      "Account/sub-account frozen, insufficient API Key scope, IP not in allowlist, or mismatched userId.",
    actionZh:
      "核对子账号状态、API Key 权限与 IP 白名单；请求体切勿传入他人 userId（建议直接省略）。",
    actionEn:
      "Check sub-account status, key scopes, and IP allowlist; omit userId from request bodies.",
  },
  {
    status: "404",
    code: "ORDER_NOT_FOUND / INSTRUMENT_NOT_FOUND",
    causeZh: "目标订单已成交/已撤单、策略不存在或指定合约/产品线不可用。",
    causeEn:
      "Order already filled/canceled, strategy missing, or contract/product line unavailable.",
    actionZh: "刷新未成交委托与合约列表，切勿重复撤单。",
    actionEn:
      "Refresh open orders and instrument catalog; do not retry canceling a terminal order.",
  },
  {
    status: "409",
    code: "INSUFFICIENT_AVAILABLE_BALANCE",
    causeZh: "可用余额或可用保证金不足（不含账户未开立情况）。",
    causeEn:
      "Insufficient available balance or margin (distinct from missing account/asset balance).",
    actionZh: "减少下单数量或先完成资产划转后再下单。",
    actionEn: "Reduce order size or transfer collateral into the product line before retrying.",
  },
  {
    status: "409",
    code: "USER_NOT_FOUND / BALANCE_NOT_FOUND",
    causeZh: "当前产品线交易账户尚未开通，或该币种尚未产生资产记录。",
    causeEn: "Trading account or asset balance has not been initialized in this product line.",
    actionZh: "请先划转对应资产激活产品线账户，切勿误判为普通余额不足。",
    actionEn:
      "Transfer funds to initialize the account/asset balance instead of treating as margin shortfall.",
  },
  {
    status: "409",
    code: "REDUCE_ONLY_CAPACITY_EXCEEDED",
    causeZh: "只减仓数量或方向与当前持仓/已有平仓挂单冲突。",
    causeEn:
      "Reduce-only quantity or side conflicts with current position or existing closing orders.",
    actionZh: "查询当前持仓与未成交平仓单，或直接调用 close-position 市价全平。",
    actionEn:
      "Reconcile position & open reduce-only orders, or use close-position for full market close.",
  },
  {
    status: "409",
    code: "SELF_TRADE_PREVENTED",
    causeZh: "新委托将与本人已有挂单自成交，被防自成交保护拦截。",
    causeEn: "Order would match against your own resting order and was blocked by STP.",
    actionZh: "调整委托价格或先撤回对侧挂单。",
    actionEn: "Adjust order price or cancel your opposing resting order first.",
  },
  {
    status: "409",
    code: "DUPLICATE_CLIENT_ORDER_ID",
    causeZh: "clientOrderId 已存在或与此前请求参数冲突。",
    causeEn: "clientOrderId already used or conflicts with an earlier request.",
    actionZh:
      "调用 /api/v1/trading/orders/by-client-order-id 查询原单终态；新订单请生成全局唯一 ID。",
    actionEn:
      "Query /api/v1/trading/orders/by-client-order-id for the existing order; use a unique ID for new orders.",
  },
  {
    status: "409",
    code: "LEVERAGE_UPDATE_BLOCKED / POSITION_MODE_SWITCH_BLOCKED",
    causeZh: "存在未平持仓或未成交委托时，禁止切换持仓模式或调高/变更杠杆。",
    causeEn:
      "Open positions or resting orders prevent switching position mode or changing leverage.",
    actionZh: "先撤销全部挂单并平掉持仓后再修改杠杆或持仓模式。",
    actionEn:
      "Cancel all open orders and close positions before changing leverage or position mode.",
  },
  {
    status: "429",
    code: "RATE_LIMITED (group: TRADING_COOLDOWN)",
    causeZh:
      "超出接口频率限制；若 2 分钟内连续 3 次触发下单/撤单限流，将自动进入 30s~300s 交易冷却。",
    causeEn:
      "Rate limit exceeded; 3 order/cancel violations within 2 min trigger 30s–300s automatic trading cooldown.",
    actionZh:
      "读取响应头 Retry-After 或 retryAfterSeconds 退避等待；冷却期间只读接口仍可正常调用。",
    actionEn:
      "Back off for Retry-After / retryAfterSeconds; read endpoints remain available during cooldown.",
  },
  {
    status: "503 / 504",
    code: "RESULT_UNKNOWN / MATCHING_BACKPRESSURE",
    causeZh: "请求超时或撮合链路短暂繁忙，无法确认写操作是否已落盘。",
    causeEn: "Timeout or temporary backpressure; write outcome is not yet confirmed.",
    actionZh: "严禁盲目重发！必须通过 getCommandReceipt 或 getOrderByClientOrderId 查询权威回执。",
    actionEn:
      "NEVER blind-retry! Query getCommandReceipt or getOrderByClientOrderId to confirm final state.",
  },
]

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
    purposeEn: "L2 Order book snapshot (instrumentId & depth)",
    purposeZh: "L2 深度盘口快照（instrumentId 与 depth）",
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
    path: "/api/v1/trading/orders/by-client-order-id",
    permission: "READ",
    category: "TRADING",
    purposeEn: "Query order by clientOrderId (idempotency check)",
    purposeZh: "按 clientOrderId 查询订单（超时幂等对账必用）",
  },
  {
    method: "GET",
    path: "/api/v1/trading/orders/brackets",
    permission: "READ",
    category: "TRADING",
    purposeEn: "List TP/SL brackets bound to resting open orders",
    purposeZh: "查询未成交委托绑定的止盈止损",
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
    method: "GET",
    path: "/api/v1/trading/trigger-orders/open",
    permission: "READ",
    category: "TRADING",
    purposeEn: "List active trigger / TP / SL / OCO orders",
    purposeZh: "查询待触发条件单（含多档止盈止损与 OCO）",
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
    method: "GET",
    path: "/api/v1/trading/grid/list",
    permission: "READ",
    category: "AUTOMATION",
    purposeEn: "List all grid trading strategies for the account",
    purposeZh: "查询账号下全部网格策略",
  },
  {
    method: "POST",
    path: "/api/v1/trading/grid/create",
    permission: "TRADE",
    category: "AUTOMATION",
    purposeEn: "Create and start a grid trading bot",
    purposeZh: "创建并启动网格机器人策略",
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
  {
    method: "DELETE",
    path: "/api/v1/trading/grid/{strategyId}",
    permission: "TRADE",
    category: "AUTOMATION",
    purposeEn: "Delete a stopped grid strategy record",
    purposeZh: "删除已停止的网格策略记录",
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
  const [activeSdkLang, setActiveSdkLang] = useState<SdkLanguage>("node")
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const activeSdk = useMemo(
    () => sdkSpecs.find((spec) => spec.id === activeSdkLang) ?? sdkSpecs[0],
    [activeSdkLang],
  )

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
              {id === "subaccounts" && isZh
                ? "子账号与权限隔离"
                : id === "errors" && isZh
                  ? "错误码参考"
                  : id === "example" && isZh
                    ? "多语言 SDK 示例"
                    : t(title)}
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
                    ? "主账号可在「开发者 API」为指定子账号签发独立 API Key。该 Key 自动绑定子账号身份，调用下单/撤单/查余额等所有接口均无需传入 userId（网关按鉴权身份自动注入）；若显式传入不匹配的 userId 将直接返回 403 拒绝。"
                    : "Master accounts can issue API keys scoped to a specific sub-account. Callers do not need to pass userId in REST requests—the gateway injects the authenticated identity automatically and rejects any mismatched userId with 403."}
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
                    ? "主账号在子账号管理页冻结某子账号后，冻结状态实时生效：该子账号名下所有 API Key 的 REST 读/写请求与私有 WebSocket 订阅将立即全部拒绝（403 / 1008），无需等待缓存过期。"
                    : "Freezing a sub-account takes effect immediately: all REST reads, writes, and private WebSocket sessions for its API keys are rejected right away (403 / 1008)."}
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
                ? "所有接口均受全局统一频控策略保护。当同一账号 2 分钟内连续触发 3 次下单/撤单限流时，自动进入渐进式交易冷却（30s → 60s → 120s → 240s → 300s），冷却期间仅拦截交易写操作，只读接口不受影响，到期自动解除。"
                : "All requests are protected by unified global rate limits. Triggering 3 order/cancel rejections within 2 minutes activates progressive trading cooldown (30s up to 300s); read endpoints remain unaffected."}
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

          <section id="errors" className="dev-card">
            <div className="dev-section-head">
              <h2>{isZh ? "错误码与状态码参考" : "Error Codes & HTTP Status"}</h2>
              <span className="dev-section-tag">
                <AlertTriangle size={11} aria-hidden="true" />{" "}
                {isZh ? "结构化错误体" : "Structured Errors"}
              </span>
            </div>
            <p>
              {isZh
                ? "所有非 2xx 响应均返回结构化 JSON（包含 code、message，限流/冷却额外包含 group 与 retryAfterSeconds）。请优先按 HTTP 状态码与 code 枚举分支处理，切勿依赖自由文本匹配。"
                : "All non-2xx responses return structured JSON (including code, message, and group/retryAfterSeconds for throttling). Branch on HTTP status and structured code rather than parsing message text."}
            </p>
            <div className="developers-table">
              <table>
                <thead>
                  <tr>
                    <th>HTTP</th>
                    <th>{isZh ? "错误码（code）" : "Error Code"}</th>
                    <th>{isZh ? "常见原因" : "Cause"}</th>
                    <th>{isZh ? "建议处理方式" : "Recommended Action"}</th>
                  </tr>
                </thead>
                <tbody>
                  {errorCodeDocs.map((item) => (
                    <tr key={`${item.status}:${item.code}`}>
                      <td className="mono">{item.status}</td>
                      <td>
                        <code className="mono dev-error-code">{item.code}</code>
                      </td>
                      <td>{isZh ? item.causeZh : item.causeEn}</td>
                      <td>{isZh ? item.actionZh : item.actionEn}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="example" className="dev-card">
            <div className="dev-section-head">
              <h2>{isZh ? "多语言 SDK 与完整示例" : "Multi-language SDKs"}</h2>
              <span className="dev-section-tag is-up">
                <Code2 size={11} aria-hidden="true" /> {activeSdk.runtime}
              </span>
            </div>
            <p>
              {isZh
                ? "以下提供 Node.js、Python、Go、Java 四大主流语言的零依赖统一客户端：已完整封装公共行情、账户持仓、强平记录、下单/撤单/全平、未成交 TP/SL 绑定、多档条件单、网格机器人及 WebSocket Challenge 签名，接口命名与错误处理结构完全一致，可直接复制或下载接入生产。"
                : "Zero-dependency, unified-structure SDK clients in Node.js, Python, Go, and Java—covering public market data, balances, positions, liquidations, order/cancel/close, resting TP/SL brackets, multi-tier triggers, grid bots, and WebSocket challenge auth."}
            </p>

            <div className="dev-sdk-toolbar">
              <div className="dev-filter-tabs" role="tablist" aria-label="SDK language">
                {sdkSpecs.map((spec) => (
                  <button
                    key={spec.id}
                    type="button"
                    role="tab"
                    aria-selected={activeSdkLang === spec.id}
                    className={activeSdkLang === spec.id ? "active" : ""}
                    onClick={() => setActiveSdkLang(spec.id)}
                  >
                    {spec.label}
                  </button>
                ))}
              </div>
              <div className="dev-example-actions">
                <a
                  className="button button-primary"
                  href={`data:${activeSdk.mime},${encodeURIComponent(activeSdk.source)}`}
                  download={activeSdk.filename}
                >
                  <Download size={15} aria-hidden="true" /> {activeSdk.filename}
                </a>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => copyText(`sdk-${activeSdk.id}`, activeSdk.source)}
                >
                  {copiedId === `sdk-${activeSdk.id}` ? <Check size={15} /> : <Copy size={15} />}
                  <span>
                    {copiedId === `sdk-${activeSdk.id}`
                      ? isZh
                        ? "已复制源码"
                        : "Source copied"
                      : isZh
                        ? "复制完整代码"
                        : "Copy full SDK"}
                  </span>
                </button>
              </div>
            </div>

            <div className="dev-code-wrap">
              <div className="dev-code-bar">
                <span>{isZh ? "本地运行命令" : "Run locally"}</span>
                <button
                  type="button"
                  className="dev-copy-btn"
                  onClick={() => copyText(`cmd-${activeSdk.id}`, activeSdk.runCmd)}
                >
                  {copiedId === `cmd-${activeSdk.id}` ? <Check size={12} /> : <Copy size={12} />}
                  <span>
                    {copiedId === `cmd-${activeSdk.id}`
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
                <code>{activeSdk.runCmd}</code>
              </pre>
            </div>

            <div className="dev-checklist">
              <h3>{isZh ? "生产接入必读检查清单" : "Production Integration Checklist"}</h3>
              <ul>
                <li>
                  {isZh
                    ? "无需传 userId：网关根据 API Key 所属主/子账号自动绑定身份，切勿混传 Authorization: Bearer。"
                    : "Omit userId: gateway injects the authenticated master/sub-account identity automatically. Never mix Bearer and API Key auth."}
                </li>
                <li>
                  {isZh
                    ? "int64 精度安全：orderId、金额与序列号均为 64 位整数，JS/Go 请保留原始文本或使用 UseNumber/int64，切勿经浮点数中转。"
                    : "int64 safety: keep orderId, amounts, and sequences integer-safe (raw text/BigInt in JS, UseNumber/int64 in Go, long in Java)."}
                </li>
                <li>
                  {isZh
                    ? "超时/5xx 严禁盲目重试：务必先用相同 clientOrderId 调用 getOrderByClientOrderId 或 getCommandReceipt 核对终态。"
                    : "Never blind-retry on timeout/5xx: query getOrderByClientOrderId or getCommandReceipt first."}
                </li>
                <li>
                  {isZh
                    ? "429 冷却退避：检测到 TRADING_COOLDOWN 时请严格等待 retryAfterSeconds 秒再发交易写请求。"
                    : "429 cooldown backoff: wait retryAfterSeconds before sending new trade writes when TRADING_COOLDOWN is returned."}
                </li>
              </ul>
            </div>

            <div className="dev-code-wrap dev-sdk-code">
              <div className="dev-code-bar">
                <span className="mono">{activeSdk.filename}</span>
                <button
                  type="button"
                  className="dev-copy-btn"
                  onClick={() => copyText(`sdk-bar-${activeSdk.id}`, activeSdk.source)}
                >
                  {copiedId === `sdk-bar-${activeSdk.id}` ? (
                    <Check size={12} />
                  ) : (
                    <Copy size={12} />
                  )}
                  <span>
                    {copiedId === `sdk-bar-${activeSdk.id}`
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
                <code>{activeSdk.source}</code>
              </pre>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
