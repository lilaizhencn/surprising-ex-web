/**
 * Surprising Open Platform — Node.js (22+) 完整客户端（零第三方依赖）
 *
 * 核心注意事项（生产必读）：
 * 1. 鉴权隔离：私有请求仅携带 X-API-Key，切勿同时携带 Authorization: Bearer。
 *    所有交易与查询接口均无需传入 userId（网关按 API Key 所属主/子账号自动绑定；传错会返回 403）。
 * 2. int64 精度保护：orderId、金额、序列号等均为 64 位整数，切勿用原生 Number 参与运算或截断；
 *    本客户端默认返回原始 JSON 文本，如需解析请配合 JSON.parse reviver 或 BigInt 精确处理。
 * 3. 价格与数量单位：priceTicks 与 quantitySteps 均为整数，必须先调用 getInstruments() 与
 *    getAssetScales() 获取合约步长，严禁假设所有币种都是 8 位小数。
 * 4. 幂等与重试：下单/撤单若遇超时或 5xx，切勿盲目重发！应使用相同的 clientOrderId
 *    调用 getOrderByClientOrderId() 或 getCommandReceipt() 核实最终状态。
 * 5. 频控与防刷冷却：单产品线最多 20 笔未成交挂单（reduceOnly 豁免）。若收到 HTTP 429
 *    （含 TRADING_COOLDOWN），请严格遵守响应头 Retry-After 退避后再发起交易请求。
 * 6. IP 白名单：拥有 TRADE / WITHDRAW 权限的 API Key 必须配置非空 IP/CIDR 白名单。
 */

import { createHash, createHmac } from "node:crypto"
import { pathToFileURL } from "node:url"

/** 统一 API 错误对象，便于区分 429 冷却、403 权限/冻结、409 业务拒绝与 5xx 不确定状态 */
export class SurprisingApiError extends Error {
  constructor({ status, code = "", group = "", retryAfterSeconds = null, body = "" }) {
    super(
      `HTTP ${status}${code ? ` [${code}]` : ""}${group ? ` (${group})` : ""}${
        retryAfterSeconds != null ? ` retryAfter=${retryAfterSeconds}s` : ""
      }: ${body}`,
    )
    this.name = "SurprisingApiError"
    this.status = status
    this.code = code
    this.group = group
    this.retryAfterSeconds = retryAfterSeconds
    this.body = body
  }

  /** 是否触发自动交易冷却（需严格等待 retryAfterSeconds 后再发交易写请求） */
  isTradingCooldown() {
    return this.status === 429 && this.group === "TRADING_COOLDOWN"
  }
}

export class SurprisingClient {
  /**
   * @param {object} options
   * @param {string} options.baseUrl       REST 网关地址，如 https://api.example.com
   * @param {string} options.apiKey        API Key（格式 sx_...）
   * @param {string} options.apiSecret     API Secret（保留原始 UTF-8 文本，切勿做 Base64 解码）
   * @param {string} [options.productLine] 产品线：SPOT | LINEAR_PERPETUAL | INVERSE_PERPETUAL | LINEAR_DELIVERY | INVERSE_DELIVERY | OPTION
   * @param {number} [options.recvWindow]  签名有效期（毫秒，1..60000，默认 5000）
   * @param {number} [options.timeoutMs]   HTTP 请求超时（毫秒，默认 10000）
   */
  constructor({
    baseUrl,
    apiKey,
    apiSecret,
    productLine = "LINEAR_PERPETUAL",
    recvWindow = 5000,
    timeoutMs = 10_000,
  }) {
    this.baseUrl = baseUrl.replace(/\/+$/, "")
    this.apiKey = apiKey
    this.apiSecret = apiSecret
    this.productLine = productLine
    this.recvWindow = recvWindow
    this.timeoutMs = timeoutMs
    this.clockOffsetMs = 0
  }

  /** 计算原生 REST HMAC-SHA256 签名（小写 Hex） */
  signRest(method, path, queryParams, rawBody = "") {
    const sorted = new URLSearchParams()
    const entries = [...queryParams.entries()]
      .filter(([k]) => k !== "signature")
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    for (const [k, v] of entries) sorted.append(k, v)
    // URLSearchParams 按 application/x-www-form-urlencoded 编码（空格转为 '+'），与服务端一致
    const bodyHash = createHash("sha256").update(rawBody, "utf8").digest("hex")
    const canonical = `${method.toUpperCase()}\n${path}\n${sorted.toString()}\n${bodyHash}`
    return createHmac("sha256", this.apiSecret).update(canonical, "utf8").digest("hex")
  }

  /** 计算 WebSocket Challenge-Response 签名 */
  signWebSocket(challenge, timestampMs) {
    const canonical = `WS\n/ws/v1\n${challenge}\n${this.apiKey}\n${timestampMs}`
    return createHmac("sha256", this.apiSecret).update(canonical, "utf8").digest("hex")
  }

  /** 构造 WebSocket authenticateApiKey 报文 */
  buildWsAuthMessage(challenge, timestampMs = this.nowMs()) {
    return JSON.stringify({
      op: "authenticateApiKey",
      id: "auth",
      apiKey: this.apiKey,
      timestamp: timestampMs,
      signature: this.signWebSocket(challenge, timestampMs),
    })
  }

  /** 获取校准后的当前毫秒时间戳 */
  nowMs() {
    return Date.now() + this.clockOffsetMs
  }

  /** 与服务器同步时钟，避免本地时间漂移导致签名过期 */
  async syncServerTime() {
    const raw = await this.getServerTime()
    const parsed = JSON.parse(raw)
    if (typeof parsed.serverTime === "number") {
      this.clockOffsetMs = parsed.serverTime - Date.now()
    }
    return raw
  }

  /** 统一底层请求方法（返回原始 JSON 文本，确保 int64 字段无精度损失） */
  async request(method, path, { params = {}, body = null, signed = true, scoped = true } = {}) {
    const query = new URLSearchParams()
    if (scoped && this.productLine) query.set("productLine", this.productLine)
    for (const [key, val] of Object.entries(params)) {
      if (val !== undefined && val !== null && val !== "") {
        query.set(key, String(val))
      }
    }

    // 关键：仅序列化一次 JSON，签名哈希与实际发送字节流必须完全一致
    const rawBody = body === null ? "" : JSON.stringify(body)
    const headers = {}
    if (body !== null) headers["Content-Type"] = "application/json"

    if (signed) {
      query.set("timestamp", String(this.nowMs()))
      query.set("recvWindow", String(this.recvWindow))
      query.set("signature", this.signRest(method, path, query, rawBody))
      headers["X-API-Key"] = this.apiKey
    }

    const url = new URL(path, this.baseUrl)
    const qs = query.toString()
    if (qs) url.search = qs

    const res = await fetch(url, {
      method: method.toUpperCase(),
      headers,
      body: body === null ? undefined : rawBody,
      signal: AbortSignal.timeout(this.timeoutMs),
    })

    const text = await res.text()
    if (!res.ok) {
      let code = ""
      let group = ""
      let retryAfterSeconds = null
      const retryHeader = res.headers.get("Retry-After")
      if (retryHeader && /^\d+$/.test(retryHeader.trim())) {
        retryAfterSeconds = Number(retryHeader.trim())
      }
      try {
        const errObj = JSON.parse(text)
        code = typeof errObj.code === "string" ? errObj.code : ""
        group = typeof errObj.group === "string" ? errObj.group : ""
        if (typeof errObj.retryAfterSeconds === "number") {
          retryAfterSeconds = errObj.retryAfterSeconds
        }
      } catch {
        // 非 JSON 错误响应保留原文
      }
      throw new SurprisingApiError({
        status: res.status,
        code,
        group,
        retryAfterSeconds,
        body: text,
      })
    }
    return text
  }

  // ==================== 1. 公共行情与配置（无需签名） ====================

  /** 获取服务器毫秒时间戳 */
  getServerTime() {
    return this.request("GET", "/api/v1/time", { signed: false, scoped: false })
  }

  /** 获取当前产品线合约目录与价格/数量步长精度 */
  getInstruments() {
    return this.request("GET", "/api/v1/instruments/list", { signed: false, scoped: true })
  }

  /** 获取全平台币种最小精度配置 */
  getAssetScales() {
    return this.request("GET", "/api/v1/instruments/asset-scales", { signed: false, scoped: false })
  }

  /** 获取 L2 深度盘口快照 */
  getOrderBook(instrumentId, depth = 30) {
    return this.request("GET", "/api/v1/trading/market/orderbook", {
      signed: false,
      scoped: true,
      params: { instrumentId, depth },
    })
  }

  // ==================== 2. 账户、持仓与强平（READ 权限） ====================

  /** 查询当前 API Key 所属主/子账号余额 */
  getBalances() {
    return this.request("GET", "/api/v1/accounts/balances")
  }

  /** 查询当前持仓明细（衍生品） */
  getPositions() {
    return this.request("GET", "/api/v1/accounts/positions")
  }

  /** 查询风控强平记录（用于区分主动止盈止损与系统强平） */
  getLiquidations(limit = 50) {
    return this.request("GET", "/api/v1/liquidations/orders", { params: { limit } })
  }

  // ==================== 3. 交易委托与仓位（READ / TRADE 权限） ====================

  /** 查询当前未成交委托 */
  getOpenOrders(instrumentId = "", limit = 100) {
    return this.request("GET", "/api/v1/trading/orders/open", {
      params: { instrumentId, limit },
    })
  }

  /** 按 clientOrderId 查询订单（超时后幂等对账必用） */
  getOrderByClientOrderId(clientOrderId) {
    return this.request("GET", "/api/v1/trading/orders/by-client-order-id", {
      params: { clientOrderId },
    })
  }

  /** 查询异步指令权威回执 */
  getCommandReceipt(commandId) {
    return this.request("GET", `/api/v1/trading/orders/commands/${encodeURIComponent(commandId)}`)
  }

  /**
   * 下单（无需传入 userId；支持附带开仓止盈止损）
   * @param {object} order
   * @param {string} order.clientOrderId        客户端唯一幂等 ID（<= 64 字符）
   * @param {string} order.instrumentId         合约目录中的 instrumentId
   * @param {"BUY"|"SELL"} order.side
   * @param {"LIMIT"|"MARKET"} order.orderType
   * @param {"GTC"|"IOC"|"FOK"} order.timeInForce
   * @param {number} order.priceTicks           整数价格档位（市价单填 0）
   * @param {number} order.quantitySteps        整数数量步长（> 0）
   */
  placeOrder(order) {
    // takeProfitPriceTicks / stopLossPriceTicks 默认补 0，避免未传时被校验拒绝
    const payload = {
      marginMode: "CROSS",
      positionSide: "NET",
      reduceOnly: false,
      postOnly: false,
      takeProfitPriceTicks: 0,
      stopLossPriceTicks: 0,
      tpSlPriceSource: "MARK",
      ...order,
    }
    return this.request("POST", "/api/v1/trading/orders", { body: payload })
  }

  /** 撤销单笔未成交委托 */
  cancelOrder(orderId) {
    return this.request("POST", "/api/v1/trading/orders/cancel", { body: { orderId } })
  }

  /** 市价全平指定持仓（自动先撤冲突的 reduceOnly 挂单并清空该仓位 TP/SL） */
  closePosition(instrumentId, clientOrderId, marginMode = "CROSS", positionSide = "NET") {
    return this.request("POST", "/api/v1/trading/orders/close-position", {
      body: { instrumentId, clientOrderId, marginMode, positionSide },
    })
  }

  // ==================== 4. 未成交委托 TP/SL 绑定与多档条件单 ====================

  /** 查询未成交委托绑定的止盈止损 */
  getOrderBrackets(instrumentId = "") {
    return this.request("GET", "/api/v1/trading/orders/brackets", { params: { instrumentId } })
  }

  /** 为未成交委托新增或修改止盈止损（传 0 表示取消对应方向） */
  upsertOrderBracket(orderId, takeProfitPriceTicks, stopLossPriceTicks, tpSlPriceSource = "MARK") {
    return this.request("PUT", `/api/v1/trading/orders/${encodeURIComponent(orderId)}/bracket`, {
      body: { takeProfitPriceTicks, stopLossPriceTicks, tpSlPriceSource },
    })
  }

  /** 移除未成交委托绑定的止盈止损 */
  deleteOrderBracket(orderId) {
    return this.request("DELETE", `/api/v1/trading/orders/${encodeURIComponent(orderId)}/bracket`)
  }

  /** 查询待触发条件单（含多档止盈止损 / OCO） */
  getOpenTriggerOrders(instrumentId = "", limit = 100) {
    return this.request("GET", "/api/v1/trading/trigger-orders/open", {
      params: { instrumentId, limit },
    })
  }

  /** 批量创建多档止盈止损或原子 OCO 条件单（单边上限 5 档，总张数不得超过持仓） */
  placeTriggerOrderBatch(orders, atomic = false) {
    return this.request("POST", "/api/v1/trading/trigger-orders/batch", {
      body: { orders, atomic },
    })
  }

  // ==================== 5. 网格机器人自动化策略 ====================

  /** 创建并启动网格策略 */
  createGrid(req, currentPriceTicks = 0) {
    return this.request("POST", "/api/v1/trading/grid/create", {
      params: { currentPriceTicks },
      body: { productLine: this.productLine, ...req },
    })
  }

  /** 查询网格策略列表 */
  listGrids() {
    return this.request("GET", "/api/v1/trading/grid/list")
  }

  /** 暂停运行中的网格策略并撤回网格挂单 */
  pauseGrid(strategyId) {
    return this.request("POST", `/api/v1/trading/grid/${encodeURIComponent(strategyId)}/pause`)
  }

  /** 按最新市价恢复已暂停的网格策略 */
  resumeGrid(strategyId, currentPriceTicks = 0) {
    return this.request("POST", `/api/v1/trading/grid/${encodeURIComponent(strategyId)}/resume`, {
      params: { currentPriceTicks },
    })
  }

  /** 停止网格策略并撤销全部挂单 */
  stopGrid(strategyId) {
    return this.request("POST", `/api/v1/trading/grid/${encodeURIComponent(strategyId)}/stop`)
  }

  /** 删除已停止的网格策略记录 */
  deleteGrid(strategyId) {
    return this.request("DELETE", `/api/v1/trading/grid/${encodeURIComponent(strategyId)}`)
  }

  // ==================== 6. WebSocket 实时订阅（自动 Challenge 鉴权 + 心跳） ====================

  /**
   * 订阅私有频道（如 accountState / orders / positions）
   * 注意：单次 API Key 会话有效期 15 分钟，断线或到期后请重新建连并获取新 challenge，切勿复用旧签名。
   */
  watchAccount({ wsUrl, channels = ["accountState", "orders"], durationMs = 60_000, onMessage }) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(wsUrl)
      const lifetime = setTimeout(() => socket.close(1000, "example finished"), durationMs)
      let heartbeat
      socket.addEventListener("open", () => {
        socket.send(JSON.stringify({ op: "apiChallenge", id: "challenge" }))
        heartbeat = setInterval(
          () => socket.send(JSON.stringify({ op: "ping", id: "heartbeat" })),
          20_000,
        )
      })
      socket.addEventListener("message", ({ data }) => {
        const raw = String(data)
        const envelope = JSON.parse(raw)
        if (envelope.op === "apiChallenge" && envelope.data?.challenge) {
          socket.send(this.buildWsAuthMessage(envelope.data.challenge))
        } else if (envelope.op === "authenticated") {
          for (const channel of channels) {
            socket.send(
              JSON.stringify({
                op: "subscribe",
                id: `sub-${channel}`,
                channel,
                productLine: this.productLine,
              }),
            )
          }
        }
        if (onMessage) onMessage(raw)
        else console.log(raw)
      })
      socket.addEventListener("error", () => socket.close())
      socket.addEventListener("close", ({ code, reason }) => {
        clearTimeout(lifetime)
        clearInterval(heartbeat)
        if (code === 1000) resolve()
        else reject(new Error(`WebSocket closed (${code}): ${reason}`))
      })
    })
  }
}

// ==================== 直接运行示例 ====================
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {
    API_BASE_URL,
    API_KEY,
    API_SECRET,
    PRODUCT_LINE = "LINEAR_PERPETUAL",
    MODE = "rest",
  } = process.env
  if (!API_BASE_URL || !API_KEY || !API_SECRET) {
    throw new Error("请先设置环境变量 API_BASE_URL、API_KEY 与 API_SECRET")
  }
  const client = new SurprisingClient({
    baseUrl: API_BASE_URL,
    apiKey: API_KEY,
    apiSecret: API_SECRET,
    productLine: PRODUCT_LINE,
  })
  await client.syncServerTime()
  if (MODE === "rest") {
    console.log("Balances:", await client.getBalances())
    console.log("Open Orders:", await client.getOpenOrders())
  } else if (MODE === "ws") {
    const wsUrl = new URL("/ws/v1", API_BASE_URL)
    wsUrl.protocol = wsUrl.protocol === "https:" ? "wss:" : "ws:"
    await client.watchAccount({ wsUrl: wsUrl.toString() })
  } else {
    throw new Error("MODE 仅支持 rest 或 ws")
  }
}
