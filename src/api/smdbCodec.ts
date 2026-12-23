import type { WsEnvelope } from "../realtime"
import type { ProductLine } from "../types/domain"
import type { ApiCandle } from "./types"

const TEXT_DECODER = new TextDecoder("utf-8")

const PRODUCT_LINES: readonly ProductLine[] = [
  "SPOT",
  "LINEAR_PERPETUAL",
  "INVERSE_PERPETUAL",
  "LINEAR_DELIVERY",
  "INVERSE_DELIVERY",
  "OPTION",
]

const WS_CHANNELS: Readonly<Record<number, string>> = {
  1: "candles",
  2: "trades",
  3: "depth",
  4: "bookTicker",
  5: "index",
  6: "mark",
  7: "funding",
  8: "openInterest",
  9: "marketList",
}

export const SMDB_MSG_CANDLES_LIST = 0x01
export const SMDB_MSG_CANDLE_SINGLE = 0x02
export const SMDB_MSG_RECENT_TRADES = 0x03
export const SMDB_MSG_WS_EVENT = 0x10

export function isSmdbBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 5) return false
  const bytes = new Uint8Array(buffer, 0, 5)
  return bytes[0] === 0x53 && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x01
}

class SmdbReader {
  private readonly view: DataView
  private readonly bytes: Uint8Array
  private offset = 0

  constructor(buffer: ArrayBuffer) {
    this.view = new DataView(buffer)
    this.bytes = new Uint8Array(buffer)
  }

  skip(n: number) {
    this.offset += n
  }

  readUint8(): number {
    const v = this.view.getUint8(this.offset)
    this.offset += 1
    return v
  }

  readUint16(): number {
    const v = this.view.getUint16(this.offset, true)
    this.offset += 2
    return v
  }

  readInt32(): number {
    const v = this.view.getInt32(this.offset, true)
    this.offset += 4
    return v
  }

  readInt64AsNumber(): number {
    const v = this.view.getBigInt64(this.offset, true)
    this.offset += 8
    return Number(v)
  }

  readInt64AsString(): string {
    const v = this.view.getBigInt64(this.offset, true)
    this.offset += 8
    return v.toString()
  }

  readFloat64(): number {
    const v = this.view.getFloat64(this.offset, true)
    this.offset += 8
    return v
  }

  readString(): string {
    const len = this.readUint16()
    if (len === 0) return ""
    const slice = this.bytes.subarray(this.offset, this.offset + len)
    this.offset += len
    return TEXT_DECODER.decode(slice)
  }

  readBytes(len: number): Uint8Array {
    const slice = this.bytes.subarray(this.offset, this.offset + len)
    this.offset += len
    return slice
  }
}

function readCandleFields(r: SmdbReader, instrumentId: string, period: string): ApiCandle {
  const openMs = r.readInt64AsNumber()
  const closeMs = r.readInt64AsNumber()
  const openPrice = r.readFloat64()
  const highPrice = r.readFloat64()
  const lowPrice = r.readFloat64()
  const closePrice = r.readFloat64()
  const baseVolume = r.readFloat64()
  const quoteVolume = r.readFloat64()
  const tradeCount = r.readInt64AsNumber()
  const status = r.readUint8() === 1 ? "CLOSED" : "PARTIAL"
  const updatedMs = r.readInt64AsNumber()
  return {
    instrumentId,
    period,
    openTime: new Date(openMs).toISOString(),
    closeTime: new Date(closeMs).toISOString(),
    openPrice,
    highPrice,
    lowPrice,
    closePrice,
    baseVolume,
    quoteVolume,
    tradeCount,
    status,
    ...(updatedMs > 0 ? { updatedAt: new Date(updatedMs).toISOString() } : {}),
  } as ApiCandle
}

export function decodeSmdbCandles(buffer: ArrayBuffer): readonly ApiCandle[] {
  if (!isSmdbBuffer(buffer)) {
    throw new Error("Invalid SMDB v1 candles buffer")
  }
  const r = new SmdbReader(buffer)
  r.skip(4)
  const msgType = r.readUint8()
  if (msgType !== SMDB_MSG_CANDLES_LIST) {
    throw new Error(`Unexpected SMDB message type for candles: ${msgType}`)
  }
  const instrumentId = r.readString()
  const period = r.readString()
  r.readInt32() // limit
  const count = r.readInt32()
  const candles: ApiCandle[] = new Array(count)
  for (let i = 0; i < count; i++) {
    candles[i] = readCandleFields(r, instrumentId, period)
  }
  return candles
}

export function decodeSmdbRecentTrades(buffer: ArrayBuffer): readonly Record<string, unknown>[] {
  if (!isSmdbBuffer(buffer)) {
    throw new Error("Invalid SMDB v1 recent trades buffer")
  }
  const r = new SmdbReader(buffer)
  r.skip(4)
  const msgType = r.readUint8()
  if (msgType !== SMDB_MSG_RECENT_TRADES) {
    throw new Error(`Unexpected SMDB message type for recent trades: ${msgType}`)
  }
  const count = r.readInt32()
  const trades: Record<string, unknown>[] = new Array(count)
  for (let i = 0; i < count; i++) {
    const tradeId = r.readString()
    const sequence = r.readInt64AsNumber()
    const instrumentId = r.readString()
    const side = r.readUint8() === 1 ? "SELL" : "BUY"
    const price = r.readFloat64()
    const quantity = r.readFloat64()
    const quantitySteps = r.readInt64AsNumber()
    const eventMs = r.readInt64AsNumber()
    trades[i] = {
      tradeId,
      sequence,
      instrumentId,
      side,
      price,
      quantity,
      quantitySteps,
      eventTime: new Date(eventMs).toISOString(),
    }
  }
  return trades
}

export function decodeSmdbWsEvent(buffer: ArrayBuffer): WsEnvelope {
  if (!isSmdbBuffer(buffer)) {
    throw new Error("Invalid SMDB v1 WebSocket binary frame")
  }
  const r = new SmdbReader(buffer)
  r.skip(4)
  const msgType = r.readUint8()
  if (msgType !== SMDB_MSG_WS_EVENT) {
    throw new Error(`Unexpected SMDB WebSocket message type: ${msgType}`)
  }
  const chCode = r.readUint8()
  const channel = WS_CHANNELS[chCode]
  const plCode = r.readUint8()
  const productLine = plCode < PRODUCT_LINES.length ? PRODUCT_LINES[plCode] : undefined
  const instrumentId = r.readString() || undefined
  const period = r.readString() || undefined
  const eventMs = r.readInt64AsNumber()
  const eventTime = new Date(eventMs).toISOString()

  if (chCode === 1) {
    // Pure binary candle event (73 bytes candle fields)
    const version = r.readString()
    const entityId = r.readString()
    const candle = readCandleFields(r, instrumentId ?? "", period ?? entityId)
    return {
      op: "event",
      ...(channel ? { channel } : {}),
      ...(productLine ? { productLine } : {}),
      ...(instrumentId ? { instrumentId } : {}),
      ...(period ? { period } : {}),
      eventTime,
      data: { version, entityId, value: candle },
    }
  }

  if (chCode === 2) {
    // Pure binary trade event
    const version = r.readString()
    const entityId = r.readString()
    const tradeId = r.readString()
    const tradeInstrumentId = r.readString()
    const priceTicks = r.readInt64AsNumber()
    const quantitySteps = r.readInt64AsNumber()
    const coreSequence = r.readString()
    const side = r.readUint8() === 1 ? "SELL" : "BUY"
    const tradeMs = r.readInt64AsNumber()
    return {
      op: "event",
      ...(channel ? { channel } : {}),
      ...(productLine ? { productLine } : {}),
      ...(instrumentId ? { instrumentId } : {}),
      eventTime,
      data: {
        version,
        entityId,
        value: {
          tradeId,
          instrumentId: tradeInstrumentId,
          priceTicks,
          quantitySteps,
          coreSequence,
          side,
          eventTime: new Date(tradeMs).toISOString(),
        },
      },
    }
  }

  if (chCode === 3) {
    // Pure binary depth update (24 bytes per level)
    const version = r.readString()
    const entityId = r.readString()
    const updateType = r.readUint8() === 1 ? "DELTA" : "SNAPSHOT"
    const sequence = r.readInt64AsString()
    const prevSeqRaw = r.readInt64AsString()
    const previousSequence = prevSeqRaw === "-1" ? null : prevSeqRaw
    const depth = r.readInt32()
    const bidCount = r.readInt32()
    const bids = new Array(bidCount)
    for (let i = 0; i < bidCount; i++) {
      bids[i] = {
        priceTicks: r.readInt64AsNumber(),
        quantitySteps: r.readInt64AsNumber(),
        orderCount: r.readInt64AsNumber(),
      }
    }
    const askCount = r.readInt32()
    const asks = new Array(askCount)
    for (let i = 0; i < askCount; i++) {
      asks[i] = {
        priceTicks: r.readInt64AsNumber(),
        quantitySteps: r.readInt64AsNumber(),
        orderCount: r.readInt64AsNumber(),
      }
    }
    return {
      op: "event",
      ...(channel ? { channel } : {}),
      ...(productLine ? { productLine } : {}),
      ...(instrumentId ? { instrumentId } : {}),
      ...(period ? { period } : {}),
      eventTime,
      data: {
        version,
        entityId,
        value: {
          updateType,
          sequence,
          previousSequence,
          depth,
          bids,
          asks,
        },
      },
    }
  }

  if (chCode === 4) {
    // Pure binary bookTicker event
    const version = r.readString()
    const entityId = r.readString()
    const readLevel = () =>
      r.readUint8() === 1
        ? {
            priceTicks: r.readInt64AsNumber(),
            quantitySteps: r.readInt64AsNumber(),
            orderCount: r.readInt64AsNumber(),
          }
        : null
    const bid = readLevel()
    const ask = readLevel()
    return {
      op: "event",
      ...(channel ? { channel } : {}),
      ...(productLine ? { productLine } : {}),
      ...(instrumentId ? { instrumentId } : {}),
      eventTime,
      data: { version, entityId, value: { bid, ask } },
    }
  }

  if (chCode === 8) {
    // Pure binary openInterest event
    const oiInstrument = r.readString()
    const ready = r.readUint8() === 1
    const openInterestSteps = r.readInt64AsString()
    const sequence = r.readInt64AsString()
    return {
      op: "event",
      ...(channel ? { channel } : {}),
      ...(productLine ? { productLine } : {}),
      ...(instrumentId ? { instrumentId } : {}),
      eventTime,
      data: ready
        ? { instrumentId: oiInstrument, status: "READY", openInterestSteps, sequence }
        : { instrumentId: oiInstrument, status: "UNAVAILABLE" },
    }
  }

  if (chCode === 9) {
    // Pure binary marketList event
    const count = r.readInt32()
    const quotes = new Array(count)
    for (let i = 0; i < count; i++) {
      quotes[i] = { instrumentId: r.readString(), price: r.readString() }
    }
    return {
      op: "event",
      ...(channel ? { channel } : {}),
      ...(productLine ? { productLine } : {}),
      eventTime,
      data: { quotes },
    }
  }

  const bodyLen = r.readInt32()
  const bodyBytes = r.readBytes(bodyLen)
  const data = bodyLen > 0 ? JSON.parse(TEXT_DECODER.decode(bodyBytes)) : null
  return {
    op: "event",
    ...(channel ? { channel } : {}),
    ...(productLine ? { productLine } : {}),
    ...(instrumentId ? { instrumentId } : {}),
    ...(period ? { period } : {}),
    eventTime,
    data,
  }
}
