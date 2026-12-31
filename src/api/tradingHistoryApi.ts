import { z } from "zod"
import { t } from "../i18n"
import { currentAccountUserId, loadSession } from "../state/session"
import type { ProductLine } from "../types/domain"
import { request } from "./client"
import { GenericObjectSchema, OrderHistoryPageSchema, TradeFillPageSchema } from "./types"

export async function loadOrderHistory(
  instrumentId: string,
  productLine: ProductLine,
  startTime?: number,
  endTime?: number,
  cursor?: string,
  status?: string,
) {
  const session = loadSession()
  if (!session) throw new Error(t("Sign in required."))
  const query = new URLSearchParams({
    userId: String(currentAccountUserId(session)),
    limit: "100",
  })
  if (instrumentId.trim()) query.set("instrumentId", instrumentId.trim())
  if (startTime !== undefined) query.set("startTime", String(startTime))
  if (endTime !== undefined) query.set("endTime", String(endTime))
  if (cursor) query.set("cursor", cursor)
  if (status) query.set("status", status)
  const response = await request(
    `/api/v1/trading/orders/history?${query.toString()}`,
    OrderHistoryPageSchema,
    { productLine, expectedUserId: String(session.user.userId), retry: 0 },
  )
  if (
    (response.hasMore && response.nextCursor === cursor) ||
    response.orders.some(
      (row) =>
        String(row.userId) !== String(currentAccountUserId(session)) ||
        (instrumentId.trim() && row.instrumentId !== instrumentId.trim()) ||
        (status && row.status !== status),
    )
  )
    throw new Error(t("Order history does not match the original query. Refresh to retry."))
  return response
}

export async function loadMyTrades(
  userId: string | number,
  instrumentId: string,
  productLine: ProductLine,
  filters: {
    startTime?: number | undefined
    endTime?: number | undefined
    cursor?: string | undefined
  } = {},
) {
  const query = new URLSearchParams({ userId: String(userId), limit: "100" })
  if (instrumentId.trim()) query.set("instrumentId", instrumentId.trim())
  if (filters.startTime !== undefined) query.set("startTime", String(filters.startTime))
  if (filters.endTime !== undefined) query.set("endTime", String(filters.endTime))
  if (filters.cursor) query.set("cursor", filters.cursor)
  const response = await request(
    `/api/v1/trading/orders/trades?${query.toString()}`,
    TradeFillPageSchema,
    { productLine, expectedUserId: String(userId), retry: 0 },
  )
  if (
    String(response.userId) !== String(userId) ||
    response.productLine !== productLine ||
    (response.hasMore && (!response.nextCursor || response.nextCursor === filters.cursor)) ||
    response.trades.some(
      (row) =>
        row.productLine !== productLine ||
        (instrumentId.trim() && row.instrumentId !== instrumentId.trim()),
    )
  )
    throw new Error(t("Trade history does not match the original query. Refresh to retry."))
  return response
}

export async function loadEffectiveTradingFee(
  userId: string | number,
  instrumentId: string,
  productLine: ProductLine,
  changeId?: string,
) {
  const query = new URLSearchParams({ userId: String(userId), instrumentId, productLine })
  const fee = await request(`/api/v1/trading/fees/effective?${query}`, GenericObjectSchema, {
    productLine,
  })
  if (
    productLine === "SPOT" &&
    (changeId == null ||
      String(fee["userId"]) !== String(userId) ||
      fee["productLine"] !== productLine ||
      String(fee["instrumentId"]) !== instrumentId ||
      String(fee["changeId"]) !== changeId ||
      typeof fee["takerFeeRatePpm"] !== "number" ||
      !Number.isSafeInteger(fee["takerFeeRatePpm"]) ||
      Math.abs(fee["takerFeeRatePpm"]) > 1000000)
  )
    throw new Error("Order fee metadata mismatch")
  return fee
}

// ---------------------- VIP 动态阶梯费率 API ----------------------

interface CreateGridStrategyRequest {
  readonly instrumentId: string
  readonly productLine?: string
  readonly lowerPriceTicks: number | string
  readonly upperPriceTicks: number | string
  readonly gridCount: number
  readonly totalInvestmentUnits: number | string
  readonly isArithmetic: boolean
}

export interface GridStrategyRecord {
  readonly strategyId: number
  readonly userId: number
  readonly instrumentId: string
  readonly productLine: string
  readonly lowerPriceTicks: number
  readonly upperPriceTicks: number
  readonly gridCount: number
  readonly isArithmetic: boolean
  readonly totalInvestmentUnits: number
  readonly status: string
  readonly totalProfitUnits: number
  readonly matchedTradeCount: number
  readonly createdAt: string
}

export async function createGridStrategy(
  body: CreateGridStrategyRequest,
  currentPriceTicks = 0,
): Promise<GridStrategyRecord> {
  const query = currentPriceTicks > 0 ? `?currentPriceTicks=${currentPriceTicks}` : ""
  const res = await request(`/api/v1/trading/grid/create${query}`, GenericObjectSchema, {
    method: "POST",
    body,
  })
  return res as unknown as GridStrategyRecord
}

export async function loadGridStrategies(): Promise<readonly GridStrategyRecord[]> {
  const res = await request("/api/v1/trading/grid/list", z.array(GenericObjectSchema))
  return res as unknown as readonly GridStrategyRecord[]
}

export interface GridLevelRecord {
  readonly levelIndex: number
  readonly priceTicks: number
  readonly side: string
  readonly quantitySteps: number
  readonly orderId: number
  readonly status: string
}

export interface GridStrategyDetailResponse {
  readonly strategy: GridStrategyRecord
  readonly levels: readonly GridLevelRecord[]
}

export async function loadGridStrategyDetail(
  strategyId: number | string,
): Promise<GridStrategyDetailResponse> {
  const res = await request(`/api/v1/trading/grid/${strategyId}`, GenericObjectSchema)
  return res as unknown as GridStrategyDetailResponse
}

export async function stopGridStrategy(strategyId: number | string): Promise<GridStrategyRecord> {
  const res = await request(`/api/v1/trading/grid/${strategyId}/stop`, GenericObjectSchema, {
    method: "POST",
  })
  return res as unknown as GridStrategyRecord
}

export async function pauseGridStrategy(strategyId: number | string): Promise<GridStrategyRecord> {
  const res = await request(`/api/v1/trading/grid/${strategyId}/pause`, GenericObjectSchema, {
    method: "POST",
  })
  return res as unknown as GridStrategyRecord
}

export async function resumeGridStrategy(
  strategyId: number | string,
  currentPriceTicks = 0,
): Promise<GridStrategyRecord> {
  const query = currentPriceTicks > 0 ? `?currentPriceTicks=${currentPriceTicks}` : ""
  const res = await request(
    `/api/v1/trading/grid/${strategyId}/resume${query}`,
    GenericObjectSchema,
    {
      method: "POST",
    },
  )
  return res as unknown as GridStrategyRecord
}

export async function deleteGridStrategy(strategyId: number | string): Promise<void> {
  await request(`/api/v1/trading/grid/${strategyId}`, GenericObjectSchema.optional(), {
    method: "DELETE",
  })
}

export interface OrderBracketRecord {
  readonly orderId: number | string
  readonly userId: number
  readonly instrumentId: string
  readonly side: "BUY" | "SELL"
  readonly takeProfitPriceTicks: number
  readonly stopLossPriceTicks: number
  readonly tpSlPriceSource: "MARK" | "LAST" | "INDEX"
}

export async function loadOrderBrackets(
  productLine?: ProductLine,
): Promise<readonly OrderBracketRecord[]> {
  const res = await request("/api/v1/trading/orders/brackets", z.array(GenericObjectSchema), {
    ...(productLine ? { productLine } : {}),
  })
  return res as unknown as readonly OrderBracketRecord[]
}

export async function updateOrderBracket(
  orderId: number | string,
  body: {
    readonly takeProfitPriceTicks: number | string
    readonly stopLossPriceTicks: number | string
    readonly tpSlPriceSource: "MARK" | "LAST" | "INDEX"
  },
  productLine?: ProductLine,
): Promise<OrderBracketRecord | null> {
  const res = await request(
    `/api/v1/trading/orders/${encodeURIComponent(String(orderId))}/bracket`,
    GenericObjectSchema.optional(),
    {
      method: "PUT",
      body,
      ...(productLine ? { productLine } : {}),
    },
  )
  return (res as unknown as OrderBracketRecord) ?? null
}

export async function deleteOrderBracket(
  orderId: number | string,
  productLine?: ProductLine,
): Promise<void> {
  await request(
    `/api/v1/trading/orders/${encodeURIComponent(String(orderId))}/bracket`,
    GenericObjectSchema.optional(),
    {
      method: "DELETE",
      ...(productLine ? { productLine } : {}),
    },
  )
}

export interface UserLiquidationRecord {
  readonly liquidationOrderId: number | string
  readonly candidateId: number | string
  readonly orderId: number | string
  readonly userId: number
  readonly instrumentId: string
  readonly marginMode: string
  readonly positionSide: string
  readonly side: string
  readonly quantitySteps: number | string
  readonly takeoverPriceTicks: number | string
  readonly liquidationFeeRatePpm: number | string
  readonly liquidationFeeUnits: number | string
  readonly status: string
  readonly reason?: string | null
  readonly createdAt: string
}

export async function loadUserLiquidations(
  userId: number | string,
  productLine: ProductLine,
  limit = 30,
): Promise<readonly UserLiquidationRecord[]> {
  const res = await request(
    `/api/v1/liquidations/orders?userId=${encodeURIComponent(String(userId))}&limit=${limit}`,
    GenericObjectSchema,
    { productLine },
  )
  const raw = res as { readonly orders?: readonly UserLiquidationRecord[] }
  return Array.isArray(raw.orders) ? raw.orders : []
}
