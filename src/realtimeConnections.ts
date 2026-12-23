import { ApiError, verifyStoredSession } from "./api/client"
import { decodeSmdbWsEvent, isSmdbBuffer } from "./api/smdbCodec"
import { t } from "./i18n"
import {
  isC2cSubscription,
  isPrivateRealtimeChannel,
  parseRealtimeJson,
  type RealtimeSubscription,
  record,
  subscriptionKey,
  subscriptionProducts,
  type WsEnvelope,
} from "./realtime"
import {
  loadSession,
  SESSION_CHANGED_EVENT,
  sessionRefreshIssue,
  setSessionRefreshIssue,
} from "./state/session"
import type { ProductLine } from "./types/domain"

export type WsTradingOp = "order.place" | "order.cancel" | "order.amend"

/** One application transport; product/channel isolation lives in subscription metadata. */
export class RealtimeConnections {
  private connection: Connection | null = null
  private token: string | null
  private readonly suspend = () => this.connection?.suspend()
  private readonly resume = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return
    if (this.token) {
      const session = loadSession()
      if (!session || session.sessionKey !== this.token || sessionRefreshIssue()) {
        this.updateToken(null)
        if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_CHANGED_EVENT))
      }
    }
    this.connection?.resume()
    this.connection?.checkLiveness()
  }
  constructor(
    private readonly endpoint: (product: ProductLine) => string,
    token: string | null,
    private readonly message: (event: WsEnvelope) => void,
    private readonly connectionState: (products: readonly ProductLine[], live: boolean) => void,
  ) {
    this.token = token
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.resume)
    if (typeof window !== "undefined") {
      window.addEventListener("pageshow", this.resume)
      window.addEventListener("pagehide", this.suspend)
    }
  }
  updateToken(token: string | null) {
    if (this.token === token) return
    this.token = token
    this.connection?.updateToken(token)
  }
  update(subscriptions: readonly RealtimeSubscription[]) {
    const unique = [...new Map(subscriptions.map((s) => [subscriptionKey(s), s])).values()]
    const chats = unique.filter((s) => isC2cSubscription(s) && s.channel === "c2c.messages")
    if (chats.length > 1) throw new Error("Only one chat conversation can be open at a time.")
    if (chats.length && !unique.some((s) => s.channel === "c2c.inbox"))
      unique.push({ channel: "c2c.inbox" })
    if (unique.length > 200)
      throw new Error("Too many realtime subscriptions. Narrow the selected markets.")
    if (!this.connection) {
      const product = unique[0]?.productLine ?? "LINEAR_PERPETUAL"
      this.connection = new Connection(
        this.endpoint(product),
        this.token,
        this.message,
        this.connectionState,
      )
    }
    this.connection.update(unique)
  }
  refresh() {
    this.connection?.refresh()
  }
  isAuthenticatedReady(): boolean {
    return this.connection?.isAuthenticatedReady() ?? false
  }
  sendTradingCommand(
    op: WsTradingOp,
    productLine: ProductLine,
    data: Readonly<Record<string, unknown>>,
    timeoutMs = 10000,
  ): Promise<Record<string, unknown>> {
    if (!this.connection) return Promise.reject(new Error("WebSocket connection is not active"))
    return this.connection.sendTradingCommand(op, productLine, data, timeoutMs)
  }
  resubscribe(subscription: RealtimeSubscription) {
    this.connection?.resubscribe(subscription)
  }
  close() {
    if (typeof document !== "undefined")
      document.removeEventListener("visibilitychange", this.resume)
    if (typeof window !== "undefined") {
      window.removeEventListener("pageshow", this.resume)
      window.removeEventListener("pagehide", this.suspend)
    }
    this.connection?.close()
    this.connection = null
  }
}

class Connection {
  private socket: WebSocket | null = null
  private desired = new Map<string, RealtimeSubscription>()
  private installed = new Map<string, RealtimeSubscription>()
  private authenticated = false
  private awaitingAuthentication = false
  private closed = false
  private suspended = false
  private reconnect: ReturnType<typeof setTimeout> | undefined
  private heartbeat: ReturnType<typeof setInterval> | undefined
  private attempt = 0
  private lastReceivedAt = 0
  private lastPingAt = 0
  private commandSeq = 0
  private readonly pendingCommands = new Map<
    string,
    {
      resolve: (value: Record<string, unknown>) => void
      reject: (reason: unknown) => void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  // Per active depth subscription only: a recovery deadline, not a book or event history.
  private readonly depthProgress = new Map<string, { at: number; awaitingSnapshot: boolean }>()
  constructor(
    private readonly url: string,
    private token: string | null,
    private readonly message: (event: WsEnvelope) => void,
    private readonly state: (products: readonly ProductLine[], live: boolean) => void,
  ) {}
  isAuthenticatedReady(): boolean {
    return (
      !this.closed &&
      !this.suspended &&
      this.socket?.readyState === WebSocket.OPEN &&
      this.token !== null &&
      this.authenticated
    )
  }
  sendTradingCommand(
    op: WsTradingOp,
    productLine: ProductLine,
    data: Readonly<Record<string, unknown>>,
    timeoutMs = 10000,
  ): Promise<Record<string, unknown>> {
    const socket = this.socket
    if (!this.isAuthenticatedReady() || !socket) {
      return Promise.reject(new Error("WebSocket trading channel is not authenticated"))
    }
    const id = `ws-ord-${++this.commandSeq}`
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingCommands.delete(id)
        reject(new Error("WebSocket trading command timed out"))
      }, timeoutMs)
      this.pendingCommands.set(id, { resolve, reject, timer })
      try {
        socket.send(JSON.stringify({ op, id, productLine, data }))
      } catch (error) {
        clearTimeout(timer)
        this.pendingCommands.delete(id)
        reject(error)
      }
    })
  }
  private failPendingCommands(reason: Error) {
    if (!this.pendingCommands.size) return
    const entries = [...this.pendingCommands.values()]
    this.pendingCommands.clear()
    for (const entry of entries) {
      clearTimeout(entry.timer)
      entry.reject(reason)
    }
  }
  private products() {
    return subscriptionProducts([...this.desired.values()])
  }
  update(subscriptions: readonly RealtimeSubscription[]) {
    const previousProducts = new Set(this.products())
    this.desired = new Map(subscriptions.map((s) => [subscriptionKey(s), s]))
    if (!this.suspended && !this.socket && !this.reconnect) this.connect()
    const addedProducts = this.products().filter((product) => !previousProducts.has(product))
    if (addedProducts.length && this.socket?.readyState === WebSocket.OPEN)
      this.state(addedProducts, !this.token || this.authenticated)
    this.reconcile()
  }
  updateToken(token: string | null) {
    if (this.token === token) return
    const previous = this.token
    this.token = token
    this.authenticated = false
    this.awaitingAuthentication = false
    if (previous) {
      // Retire the authenticated identity before logout, account change or token replacement.
      if (this.socket) this.disconnect(this.socket)
    } else if (this.socket?.readyState === WebSocket.OPEN && token) {
      this.authenticate(this.socket)
    }
  }
  private authenticate(socket: WebSocket) {
    if (!this.token || this.awaitingAuthentication || this.authenticated) return
    this.awaitingAuthentication = true
    // The login travels in the HttpOnly session cookie sent with the WebSocket handshake.
    socket.send(JSON.stringify({ op: "authenticate", id: "auth" }))
  }
  private connect() {
    if (this.closed || this.suspended) return
    const socket = new WebSocket(this.url)
    socket.binaryType = "arraybuffer"
    this.socket = socket
    this.lastReceivedAt = Date.now()
    this.lastPingAt = Date.now()
    this.depthProgress.clear()
    this.heartbeat = setInterval(() => this.checkLiveness(), 1000)
    this.authenticated = false
    this.awaitingAuthentication = false
    this.installed.clear()
    this.state(this.products(), false)
    socket.onopen = () => {
      if (this.closed || this.socket !== socket) return
      this.lastReceivedAt = Date.now()
      if (this.token) this.authenticate(socket)
      else this.state(this.products(), true)
      this.reconcile()
    }
    socket.onmessage = (message) => {
      if (this.closed || this.socket !== socket) return
      try {
        let event: WsEnvelope
        if (message.data instanceof ArrayBuffer) {
          if (message.data.byteLength > 32 * 1024 * 1024 || !isSmdbBuffer(message.data))
            throw new Error("Invalid binary realtime message")
          event = decodeSmdbWsEvent(message.data)
        } else if (typeof message.data === "string" && message.data.length <= 32 * 1024 * 1024) {
          event = parseRealtimeJson(message.data)
        } else {
          throw new Error("Invalid realtime message type or size")
        }
        this.lastReceivedAt = Date.now()
        if (["event", "snapshot", "pong"].includes(event.op ?? "")) this.attempt = 0
        if (event.op === "event" && event.channel === "depth" && event.productLine) {
          const key = subscriptionKey({
            channel: "depth",
            productLine: event.productLine,
            ...(event.instrumentId ? { instrumentId: event.instrumentId } : {}),
          })
          const progress = this.depthProgress.get(key)
          const outer = event.data as { value?: unknown; updateType?: string } | undefined
          const data = (outer?.value ?? outer) as { updateType?: string } | undefined
          if (progress && (!progress.awaitingSnapshot || data?.updateType === "SNAPSHOT")) {
            progress.at = Date.now()
            progress.awaitingSnapshot = false
          }
        }
        if (event.op === "authenticated" && this.awaitingAuthentication) {
          this.awaitingAuthentication = false
          this.authenticated = true
          this.state(this.products(), true)
          this.reconcile()
        }
        if (event.op === "order.result" && typeof event.id === "string") {
          const pending = this.pendingCommands.get(event.id)
          if (pending) {
            clearTimeout(pending.timer)
            this.pendingCommands.delete(event.id)
            pending.resolve(record(event.data))
          }
          return
        }
        if (event.op === "order.error" && typeof event.id === "string") {
          const pending = this.pendingCommands.get(event.id)
          if (pending) {
            clearTimeout(pending.timer)
            this.pendingCommands.delete(event.id)
            const body = record(event.data)
            const status = Number(body["httpStatus"])
            const message =
              typeof event["error"] === "string" && event["error"]
                ? event["error"]
                : typeof body["message"] === "string" && body["message"]
                  ? body["message"]
                  : "Order command failed"
            pending.reject(new ApiError(message, Number.isFinite(status) ? status : 409, body))
          }
          return
        }
        if (event.op === "error") {
          const data = event.data as { code?: string; retryAfterSeconds?: number } | null
          if (
            data &&
            [
              "RATE_LIMITED",
              "GATEWAY_BUSY",
              "RATE_LIMIT_STORAGE_UNAVAILABLE",
              "WEBSOCKET_CONNECTION_LIMIT",
            ].includes(data.code ?? "")
          ) {
            const seconds = Number(data.retryAfterSeconds)
            this.disconnect(
              socket,
              Number.isFinite(seconds) ? Math.min(86400, Math.max(1, seconds)) * 1000 : 1000,
            )
            this.message(event)
            return
          }
          if (event["error"] === "realtime receiver unavailable") {
            this.disconnect(socket)
            return
          }
          if (this.awaitingAuthentication) {
            this.retireAuthentication()
          }
          this.state(this.products(), false)
        }
        if (
          (event.userId != null || isPrivateRealtimeChannel(event.channel ?? "")) &&
          event.op !== "authenticated" &&
          !this.authenticated
        )
          return
        this.message(event)
      } catch (error) {
        console.warn("Realtime message rejected; reconnecting", error)
        this.disconnect(socket)
      }
    }
    socket.onerror = () => this.disconnect(socket)
    socket.onclose = (event) => {
      if (event?.code === 1008 && this.token && this.socket === socket) this.retireAuthentication()
      this.disconnect(socket)
    }
  }
  private retireAuthentication() {
    this.failPendingCommands(new Error("WebSocket authentication retired"))
    const rejectedToken = this.token
    this.token = null
    this.awaitingAuthentication = false
    this.authenticated = false
    if (rejectedToken && loadSession()?.sessionKey === rejectedToken) {
      setSessionRefreshIssue(
        t("Session temporarily unavailable. Private operations are paused. Please retry."),
      )
      void verifyStoredSession().catch(() => {})
    }
  }
  checkLiveness() {
    const socket = this.socket
    if (this.closed || !socket) return
    // Wall-clock time catches a suspended tab as soon as timers/visibility resume.
    if (Date.now() - this.lastReceivedAt >= 45000) {
      this.disconnect(socket)
      return
    }
    if (socket.readyState !== WebSocket.OPEN) return
    const now = Date.now()
    if (!this.token || this.authenticated) {
      for (const [key, progress] of this.depthProgress) {
        const deadline = progress.awaitingSnapshot ? 3000 : 10000
        const subscription = this.desired.get(key)
        if (subscription && now - progress.at >= deadline) this.resubscribe(subscription)
      }
    }
    if (now - this.lastPingAt >= 20000) {
      socket.send(JSON.stringify({ op: "ping", id: "heartbeat" }))
      this.lastPingAt = now
    }
  }
  private disconnect(socket: WebSocket, retryAfter = 0) {
    if (this.closed || this.socket !== socket) return
    this.failPendingCommands(new Error("WebSocket disconnected before command completed"))
    clearInterval(this.heartbeat)
    this.socket = null
    this.state(this.products(), false)
    // A half-open socket may never deliver close; retire it before scheduling reconnect.
    socket.close()
    this.reconnect = setTimeout(
      () => {
        this.reconnect = undefined
        this.connect()
      },
      Math.max(retryAfter, Math.min(1000 * 2 ** this.attempt++, 15000)),
    )
  }
  private reconcile() {
    const socket = this.socket
    if (socket?.readyState !== WebSocket.OPEN) return
    const allowed = new Map(
      [...this.desired].filter(
        ([, s]) => !isPrivateRealtimeChannel(s.channel) || (this.token && this.authenticated),
      ),
    )
    for (const [id, s] of this.installed)
      if (!allowed.has(id)) {
        if (!isC2cSubscription(s)) socket.send(JSON.stringify({ op: "unsubscribe", id, ...s }))
        this.depthProgress.delete(id)
      }
    const oldChat = [...this.installed.values()].filter(isC2cSubscription)
    const newChat = [...allowed.values()].filter(isC2cSubscription)
    const oldWatch = oldChat.find((s) => s.channel === "c2c.messages")
    const newWatch = newChat.find((s) => s.channel === "c2c.messages")
    if (oldChat.length && !newChat.length) socket.send(JSON.stringify({ op: "c2c.stop" }))
    else {
      if (!oldChat.length && newChat.length) socket.send(JSON.stringify({ op: "c2c.inbox" }))
      if (oldWatch && oldWatch.conversationId !== newWatch?.conversationId)
        socket.send(JSON.stringify({ op: "c2c.unwatch" }))
      if (newWatch && oldWatch?.conversationId !== newWatch.conversationId)
        socket.send(JSON.stringify({ op: "c2c.watch", ...chatCursor(newWatch) }))
    }
    for (const [id, s] of allowed)
      if (!this.installed.has(id)) {
        if (!isC2cSubscription(s)) socket.send(JSON.stringify({ op: "subscribe", id, ...s }))
        if (s.channel === "depth")
          this.depthProgress.set(id, { at: Date.now(), awaitingSnapshot: true })
      }
    this.installed = allowed
  }
  resubscribe(subscription: RealtimeSubscription) {
    const id = subscriptionKey(subscription)
    const socket = this.socket
    if (
      !this.desired.has(id) ||
      !this.installed.has(id) ||
      socket?.readyState !== WebSocket.OPEN ||
      (isPrivateRealtimeChannel(subscription.channel) && !this.authenticated)
    )
      return
    if (isC2cSubscription(subscription)) {
      socket.send(
        JSON.stringify(
          subscription.channel === "c2c.inbox"
            ? { op: "c2c.inbox" }
            : { op: "c2c.watch", ...chatCursor(subscription) },
        ),
      )
      return
    }
    socket.send(JSON.stringify({ op: "unsubscribe", id, ...subscription }))
    socket.send(JSON.stringify({ op: "subscribe", id, ...subscription }))
    if (subscription.channel === "depth")
      this.depthProgress.set(id, { at: Date.now(), awaitingSnapshot: true })
  }
  refresh() {
    const socket = this.socket
    if (socket?.readyState !== WebSocket.OPEN || !this.authenticated) return
    for (const [id, s] of this.desired)
      if (s.channel === "accountState") {
        socket.send(JSON.stringify({ op: "unsubscribe", id, ...s }))
        socket.send(JSON.stringify({ op: "subscribe", id, ...s }))
      }
  }
  suspend() {
    if (this.closed || this.suspended) return
    this.failPendingCommands(new Error("WebSocket suspended before command completed"))
    this.suspended = true
    clearTimeout(this.reconnect)
    clearInterval(this.heartbeat)
    this.reconnect = undefined
    const socket = this.socket
    this.socket = null
    this.authenticated = false
    this.awaitingAuthentication = false
    this.installed.clear()
    this.depthProgress.clear()
    this.state(this.products(), false)
    if (socket) {
      socket.onopen = null
      socket.onmessage = null
      socket.onclose = null
      socket.onerror = null
      socket.close()
    }
  }
  resume() {
    if (this.closed || !this.suspended) return
    this.suspended = false
    this.connect()
  }
  close() {
    this.suspend()
    this.closed = true
  }
}

function chatCursor(subscription: import("./realtime").C2cSubscription) {
  return {
    conversationId: subscription.conversationId,
    after: subscription.after ?? "0",
    afterEvent: subscription.afterEvent ?? "0",
  }
}
