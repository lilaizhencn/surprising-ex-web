import { ChevronDown, CircleHelp, ShieldCheck } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  checkOrderSubmission,
  continueCancellationPlan,
  loadEffectiveTradingFee,
  loadOrderPriceProtection,
  PendingTradingCommand,
} from "../../api/endpoints"
import type { ApiBalance, ApiOrder, ApiOrderBook, AuthSession } from "../../api/types"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { Field } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { decimalToStepUnits, signedUnitsToDecimal, stepUnitsToDecimal } from "../../lib/units"
import { integer, type PrivateView } from "../../realtime"
import {
  clearPendingCommand,
  type PendingOrderCommand,
  readPendingCommand,
  savePendingCommand,
} from "../../state/pendingOrders"
import { currentAccountUserId, loadSession } from "../../state/session"
import {
  type Market,
  type OrderSide,
  type OrderType,
  PRODUCT_LINES,
  type ProductLine,
} from "../../types/domain"
import { marketQuantitySpec } from "./marketQuantity"
import { OrderTicketSubmitSection } from "./OrderTicketSubmitSection"
import {
  contractOpeningCapacity,
  deliveryFee,
  optionPremiumTerms,
  orderPositionSide,
  spotFeeReserve,
  spotOrderQuantity,
  spotReferenceTicks,
} from "./orderCapacity"
import {
  type PreparedOrderSubmission,
  prepareOrderSubmission,
  submitPreparedOrder,
} from "./orderSubmission"
import {
  balanceAmount,
  estimatedFee,
  levelPrice,
  numberValue,
  readError,
  triggerSubmitError,
} from "./orderTicketHelpers"
import type { TradingOrderSettings } from "./TradingAccountControls"
import { type LeverageSettings, TradingTicketControls } from "./TradingTicketControls"
import { isInPreExpiryCloseOnlyWindow } from "./tradingAvailability"
import "./TradingTicketControls.css"
import { displayPrice, formatTradeQuantity, isDollarQuote } from "./tradeFormatting"
import {
  closeSideForPosition,
  positionPercentageSteps,
  positionQuantityPercentage,
  selectTriggerPosition,
  signedPositionSteps,
  triggerConditionText,
} from "./triggerOrder"
/** Owns editable order intent; keystrokes never update the chart or account page state. */
export function TradingOrderTicket({
  current,
  productLine,
  session,
  accountReady,
  productDisabled,
  assetScales,
  marketQuote,
  book,
  balances,
  positions,
  openOrders,
  accountView,
  orderSettings,
  onSettingsChange,
  leverageSetting,
  onLeverageChange: handleLeverageChange,
  pendingCommand,
  selectedBookPrice,
  onRefresh,
  onNotice,
}: {
  readonly current: Market | null
  readonly productLine: ProductLine
  readonly session: AuthSession | null
  readonly accountReady: boolean
  readonly productDisabled: boolean
  readonly assetScales: Readonly<Record<string, string>>
  readonly marketQuote: number | null
  readonly book: ApiOrderBook | null
  readonly balances: readonly ApiBalance[]
  readonly positions: readonly Record<string, unknown>[]
  readonly openOrders: readonly ApiOrder[]
  readonly accountView?: PrivateView | undefined
  readonly orderSettings: TradingOrderSettings
  readonly onSettingsChange: (settings: TradingOrderSettings) => void
  readonly leverageSetting: LeverageSettings | null
  readonly onLeverageChange: (settings: LeverageSettings | null) => void
  readonly pendingCommand: PendingOrderCommand | null
  readonly selectedBookPrice: {
    readonly price: string
    readonly instrumentId: string
    readonly productLine: ProductLine
    readonly userId: string
  } | null
  readonly onRefresh: () => void
  readonly onNotice: (message: string, failed?: boolean) => void
}) {
  const optionProduct = productLine === PRODUCT_LINES.option
  const deliveryProduct =
    productLine === PRODUCT_LINES.usdMDelivery || productLine === PRODUCT_LINES.coinMDelivery
  const pendingForUser =
    pendingCommand !== null && pendingCommand.userId === String(currentAccountUserId(session) ?? "")
  const [side, setSide] = useState<OrderSide>("BUY")
  const [orderType, setOrderType] = useState<OrderType>("LIMIT")
  const [spotTimeInForce, setSpotTimeInForce] = useState<"GTC" | "IOC" | "FOK" | "GTX">("GTC")
  const [bboEnabled, setBboEnabled] = useState(false)
  const [bboPriceMode, setBboPriceMode] = useState("OPPONENT_1")
  const useBbo = orderType === "LIMIT" && bboEnabled
  const [price, setPrice] = useState("")
  const priceInitialized = useRef(false)
  const [triggerPrice, setTriggerPrice] = useState("")
  const [protectionMode, setProtectionMode] = useState<"SINGLE" | "OCO">("SINGLE")
  const [ocoActiveLeg, setOcoActiveLeg] = useState<"STOP_LOSS" | "TAKE_PROFIT">("STOP_LOSS")
  const [takeProfitTriggerPrice, setTakeProfitTriggerPrice] = useState("")
  const [takeProfitLimitPrice, setTakeProfitLimitPrice] = useState("")
  const [takeProfitExecutionType, setTakeProfitExecutionType] = useState<"LIMIT" | "MARKET">(
    "MARKET",
  )
  const [triggerType, setTriggerType] = useState<"STOP_LOSS" | "TAKE_PROFIT">("STOP_LOSS")
  const [triggerPriceSource, setTriggerPriceSource] = useState<"MARK" | "LAST" | "INDEX">("MARK")
  const [triggerExecutionType, setTriggerExecutionType] = useState<"LIMIT" | "MARKET">("MARKET")
  const [quantity, setQuantity] = useState("")
  const [percentage, setPercentage] = useState(0)
  const [spotSlippagePpm, setSpotSlippagePpm] = useState<number>()
  const [ticketAction, setTicketAction] = useState<"OPEN" | "CLOSE">("OPEN")
  const [userFees, setUserFees] = useState<Record<string, unknown> | null>(null)
  const [submitState, setSubmitState] = useState<"idle" | "loading" | "success" | "error">("idle")
  const [bracketExpanded, setBracketExpanded] = useState(false)
  const [bracketTakeProfitPrice, setBracketTakeProfitPrice] = useState("")
  const [bracketStopLossPrice, setBracketStopLossPrice] = useState("")
  const [bracketPriceSource, setBracketPriceSource] = useState<"MARK" | "LAST" | "INDEX">("MARK")
  const asset =
    productLine === PRODUCT_LINES.spot
      ? side === "SELL"
        ? current?.baseAsset
        : current?.quoteAsset
      : (current?.settleAsset ?? current?.quoteAsset)
  const balance = useMemo(
    () =>
      accountReady && asset
        ? (balances.find((row) => row.asset.toUpperCase() === asset.toUpperCase()) ?? null)
        : null,
    [accountReady, balances, asset],
  )
  const available = balanceAmount(balance, assetScales, accountReady && !!asset && !productDisabled)
  useEffect(() => {
    let cancelled = false
    setUserFees(null)
    setSpotSlippagePpm(undefined)
    const userId = currentAccountUserId(session)
    const instrumentId = current?.instrumentId
    if (!userId || !instrumentId) return
    const refresh = () =>
      void Promise.all([
        loadEffectiveTradingFee(userId, instrumentId, productLine, current?.changeId),
        productLine === PRODUCT_LINES.spot
          ? loadOrderPriceProtection(productLine)
          : Promise.resolve(null),
      ])
        .then(([fee, policy]) => {
          if (!cancelled) {
            setUserFees(fee)
            setSpotSlippagePpm(policy?.marketMaxSlippagePpm)
          }
        })
        .catch(() => {
          if (!cancelled) {
            setUserFees(null)
            setSpotSlippagePpm(undefined)
          }
        })
    refresh()
    const timer = productLine === PRODUCT_LINES.spot ? setInterval(refresh, 10000) : undefined
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [currentAccountUserId(session), current?.instrumentId, current?.changeId, productLine])
  const openingCapacity = (direction: OrderSide) => {
    if (!accountReady) return ""
    if (deliveryProduct && current?.status !== "TRADING") return "0"
    if (!current || !leverageSetting || !userFees) return ""
    const bboActive = orderType === "LIMIT" && useBbo
    const sameSide = bboActive && bboPriceMode.startsWith("SAME_SIDE_")
    const levels = (direction === "BUY") !== sameSide ? book?.asks : book?.bids
    const level = levels?.[bboActive && bboPriceMode.endsWith("_5") ? 4 : 0]
    return (
      contractOpeningCapacity({
        market: current,
        scales: assetScales,
        availableUnits: balance?.availableUnits,
        referencePrice:
          orderType === "LIMIT" && !useBbo ? price : level ? String(levelPrice(level)) : "",
        marginRatePpm: leverageSetting.initialMarginRatePpm,
        feeRatePpm: numberValue(userFees, "takerFeeRatePpm") ?? undefined,
        positions,
        orders: openOrders,
        side: direction,
      }) ?? ""
    )
  }
  const spotCapacity = (percent: number) =>
    current
      ? spotOrderQuantity({
          market: current,
          scales: assetScales,
          availableUnits: balance?.availableUnits,
          referenceTicks: spotReferenceTicks({
            market: current,
            scales: assetScales,
            book,
            price,
            side,
            orderType,
            bboMode: useBbo ? bboPriceMode : null,
            slippagePpm: spotSlippagePpm,
          }),
          feeRatePpm: numberValue(userFees, "takerFeeRatePpm") ?? undefined,
          percentage: percent,
          side,
        })
      : null
  const triggerSupported = productLine !== PRODUCT_LINES.spot
  const activeTriggerPosition = useMemo(
    () =>
      accountReady
        ? selectTriggerPosition(
            positions,
            current?.instrumentId,
            orderSettings.marginMode,
            orderSettings.positionMode,
            orderSettings.positionSide,
          )
        : null,
    [accountReady, current?.instrumentId, orderSettings, positions],
  )
  const closingTicket = productLine !== PRODUCT_LINES.spot && ticketAction === "CLOSE"
  const closingCapacity = (direction: OrderSide) => {
    if (!session || !current || !accountReady) return "—"
    const position = selectTriggerPosition(
      positions,
      current.instrumentId,
      orderSettings.marginMode,
      orderSettings.positionMode,
      orderPositionSide(orderSettings.positionMode, "CLOSE", direction),
    )
    return position && closeSideForPosition(position) === direction
      ? positionPercentageSteps(signedPositionSteps(position), 100).toString()
      : "0"
  }
  const deliveryFeeEstimate = () => {
    if (!current) return "—"
    const direction =
      closingTicket && activeTriggerPosition
        ? (closeSideForPosition(activeTriggerPosition) ?? side)
        : side
    const bboActive = orderType === "LIMIT" && useBbo
    const sameSide = bboActive && bboPriceMode.startsWith("SAME_SIDE_")
    const levels = (direction === "BUY") !== sameSide ? book?.asks : book?.bids
    const level = levels?.[bboActive && bboPriceMode.endsWith("_5") ? 4 : 0]
    const reference =
      orderType === "LIMIT" && !useBbo ? price : level ? String(levelPrice(level)) : ""
    const fee = deliveryFee(
      current,
      assetScales,
      reference,
      quantity,
      numberValue(userFees, "takerFeeRatePpm"),
    )
    return fee === null ? "—" : `${fee} ${current.settleAsset ?? current.quoteAsset}`
  }
  const optionTerms = (direction: OrderSide) => {
    if (!current || !optionProduct) return null
    const bboActive = orderType === "LIMIT" && useBbo
    const sameSide = bboActive && bboPriceMode.startsWith("SAME_SIDE_")
    const levels = (direction === "BUY") !== sameSide ? book?.asks : book?.bids
    const level = levels?.[bboActive && bboPriceMode.endsWith("_5") ? 4 : 0]
    const reference =
      orderType === "LIMIT" && !useBbo ? price : level ? String(levelPrice(level)) : ""
    return optionPremiumTerms(
      current,
      assetScales,
      reference,
      quantity,
      numberValue(userFees, "takerFeeRatePpm"),
    )
  }
  let closePercentage = 0
  if (closingTicket && activeTriggerPosition && current) {
    try {
      const spec = marketQuantitySpec(current, assetScales)
      closePercentage = positionQuantityPercentage(
        signedPositionSteps(activeTriggerPosition),
        BigInt(decimalToStepUnits(quantity || "0", spec.unitSize, spec.scale)),
      )
    } catch {
      // Invalid manual quantities are rejected by the existing submit validation.
    }
  }
  useEffect(() => {
    setQuantity("")
    setPercentage(0)
  }, [
    current?.instrumentId,
    productLine,
    currentAccountUserId(session),
    ticketAction,
    orderSettings.marginMode,
    orderSettings.positionSide,
    orderSettings.positionMode,
    orderType,
    side,
    bboEnabled,
    bboPriceMode,
  ])
  const triggerCloseSide = activeTriggerPosition
    ? closeSideForPosition(activeTriggerPosition)
    : null
  useEffect(() => {
    if (orderType !== "STOP") return
    setTicketAction("CLOSE")
    if (triggerCloseSide) setSide(triggerCloseSide)
  }, [orderType, triggerCloseSide])
  useEffect(() => {
    if (!triggerSupported && orderType === "STOP") setOrderType("LIMIT")
  }, [orderType, triggerSupported])
  const setOrderPercentage = (next: number) => {
    setPercentage(next)
    if (!current || next === 0) {
      setQuantity("")
      return
    }
    if (closingTicket && activeTriggerPosition) {
      const closeSteps = positionPercentageSteps(signedPositionSteps(activeTriggerPosition), next)
      try {
        const quantitySpec = marketQuantitySpec(current, assetScales)
        setQuantity(
          closeSteps > 0n
            ? stepUnitsToDecimal(closeSteps.toString(), quantitySpec.unitSize, quantitySpec.scale)
            : "",
        )
      } catch {
        setQuantity("")
      }
      return
    }
    if (productLine !== PRODUCT_LINES.spot || !balance) {
      setQuantity("")
      return
    }
    const value = spotCapacity(next)
    setQuantity(value && value !== "0" ? value : "")
  }

  useEffect(() => {
    setQuantity("")
    setPercentage(0)
    setBboEnabled(false)
    setSpotTimeInForce("GTC")
    setOrderType("LIMIT")
  }, [current?.instrumentId, productLine])

  useEffect(() => {
    if (!current || priceInitialized.current) return
    const quote = marketQuote
    const quoteScale = Number(assetScales[current.quoteAsset])
    const priceTick = Number(current.priceTickUnits)
    if (!quote || !Number.isFinite(quoteScale) || quoteScale <= 0 || !priceTick) return
    const step = priceTick / quoteScale
    const ticks = Math.round(quote / step)
    if (!Number.isSafeInteger(ticks) || ticks <= 0) return
    priceInitialized.current = true
    setPrice(
      stepUnitsToDecimal(
        String(ticks),
        current.priceTickUnits ?? "",
        assetScales[current.quoteAsset] ?? "",
      ),
    )
  }, [assetScales, current, marketQuote])

  useEffect(() => {
    if (
      !selectedBookPrice ||
      selectedBookPrice.instrumentId !== current?.instrumentId ||
      selectedBookPrice.productLine !== productLine ||
      selectedBookPrice.userId !== String(currentAccountUserId(session) ?? "")
    )
      return
    if (orderType === "STOP") {
      setTriggerPrice(selectedBookPrice.price)
      return
    }
    setBboEnabled(false)
    setOrderType("LIMIT")
    priceInitialized.current = true
    setPrice(selectedBookPrice.price)
  }, [selectedBookPrice])
  const active = useRef(true)
  const submitting = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const ownsCurrentSession = () =>
    active.current &&
    String(loadSession()?.user.userId ?? "") === String(session?.user.userId ?? "")
  const submit = async (requestedSide: OrderSide = side) => {
    const side = requestedSide
    if (submitting.current) return
    if (pendingForUser) {
      onNotice(t("Order result is pending. Do not submit it again."))
      return
    }
    let command: PreparedOrderSubmission
    try {
      command = prepareOrderSubmission(
        {
          current,
          productLine: productLine,
          assetScales,
          referencePrice: current ? marketQuote : null,
        },
        {
          userId: currentAccountUserId(session),
          ready: accountReady,
          balance,
          positions,
          settings: orderSettings,
          leverageReady: leverageSetting !== null,
        },
        {
          side,
          orderType,
          ticketAction,
          quantity,
          price,
          useBbo,
          bboPriceMode,
          spotTimeInForce,
          triggerPrice,
          triggerType,
          triggerPriceSource,
          triggerExecutionType,
          protectionMode,
          takeProfitTriggerPrice,
          takeProfitLimitPrice,
          takeProfitExecutionType,
          bracketTakeProfitPrice: bracketExpanded ? bracketTakeProfitPrice : undefined,
          bracketStopLossPrice: bracketExpanded ? bracketStopLossPrice : undefined,
          bracketPriceSource: bracketExpanded ? bracketPriceSource : undefined,
        },
      )
    } catch (reason: unknown) {
      setSubmitState("error")
      onNotice(reason instanceof Error ? reason.message : t("Invalid quantity precision."), true)
      return
    }
    if (!session) return
    submitting.current = true
    setSubmitState("loading")
    try {
      const receipt = await submitPreparedOrder(command)
      if (!ownsCurrentSession()) return
      onNotice(receipt.message, !receipt.accepted)
      if (!receipt.accepted) {
        setSubmitState("error")
        return
      }
      setSubmitState("success")
      setQuantity("")
      setPercentage(0)
      setTriggerPrice("")
      setTakeProfitTriggerPrice("")
      setTakeProfitLimitPrice("")
      setBracketTakeProfitPrice("")
      setBracketStopLossPrice("")
      onRefresh()
    } catch (reason: unknown) {
      if (!ownsCurrentSession()) return
      if (reason instanceof PendingTradingCommand) {
        const userId = String(currentAccountUserId(session))
        if (!readPendingCommand(userId) && reason.commandId) {
          savePendingCommand({ commandId: reason.commandId, productLine: productLine, userId })
        }
        setSubmitState("idle")
        onNotice(reason.message)
        return
      }
      setSubmitState("error")
      onNotice(orderType === "STOP" ? triggerSubmitError(reason) : readError(reason), true)
    } finally {
      submitting.current = false
    }
  }
  const checkPendingCommand = async () => {
    if (!pendingCommand || !pendingForUser || submitting.current) return
    const pending = pendingCommand
    let settledState: "idle" | "error" = "idle"
    submitting.current = true
    setSubmitState("loading")
    try {
      if (pending.cancelPlan) {
        const result = await continueCancellationPlan(pending)
        if (!ownsCurrentSession()) return
        if (result.failed) settledState = "error"
        onNotice(result.message, Boolean(result.failed))
        onRefresh()
        return
      }
      const result = await checkOrderSubmission(pending)
      if (!ownsCurrentSession()) return
      if (result !== "pending") {
        clearPendingCommand(pending)
        onNotice(
          t(
            pending.amendRequestId
              ? result === "confirmed"
                ? "Amendment processing confirmed. Check both order states."
                : "Amendment was rejected. Check the original order state."
              : pending.cancelOrderId
                ? result === "confirmed"
                  ? "Cancellation processing confirmed. Check the latest order state."
                  : "Cancellation was rejected. Check the latest order state."
                : result === "confirmed"
                  ? "Order processing confirmed. Check the latest account state."
                  : "Order was not accepted. Check your order state.",
          ),
        )
        onRefresh()
      } else onNotice(t("Order result is pending. Do not submit it again."))
    } catch (reason) {
      if (!ownsCurrentSession()) return
      settledState = "error"
      onNotice(readError(reason), true)
    } finally {
      submitting.current = false
      if (ownsCurrentSession()) setSubmitState(settledState)
    }
  }
  const notifiedDisabledRef = useRef<string>("")
  useEffect(() => {
    if (!session || !productDisabled) {
      notifiedDisabledRef.current = ""
      return
    }
    const key = `${String(session.user.userId)}:${productLine}`
    if (notifiedDisabledRef.current === key) return
    notifiedDisabledRef.current = key
    onNotice(t("This product account is not enabled."), true)
  }, [session, productLine, productDisabled, onNotice])
  return (
    <aside className="trade-ticket">
      <div
        className={`ticket-tabs ${productLine === PRODUCT_LINES.spot ? "spot-tabs" : "contract-tabs"}`}
      >
        {(productLine === PRODUCT_LINES.spot
          ? (["BUY", "SELL"] as const)
          : (["OPEN", "CLOSE"] as const)
        ).map((action) => (
          <button
            type="button"
            key={action}
            className={
              (action === "BUY"
                ? "buy"
                : action === "SELL"
                  ? "sell"
                  : action === "OPEN"
                    ? "action-open"
                    : "action-close") +
              (action === side || action === ticketAction ? " active" : "")
            }
            onClick={() => {
              if (action === "BUY" || action === "SELL") setSide(action)
              else {
                if (action === "OPEN" && orderType === "STOP") setOrderType("LIMIT")
                setTicketAction(action)
              }
            }}
          >
            {t(
              action === "BUY"
                ? "Buy"
                : action === "SELL"
                  ? "Sell"
                  : action === "OPEN"
                    ? "Open position"
                    : "Close position",
            )}
          </button>
        ))}
      </div>
      {optionProduct ? (
        <DropdownSelect
          aria-label={t("Margin mode")}
          value={orderSettings.marginMode}
          onChange={(event) =>
            onSettingsChange({
              ...orderSettings,
              marginMode: event.target.value === "ISOLATED" ? "ISOLATED" : "CROSS",
            })
          }
        >
          <option value="CROSS">{t("Cross")}</option>
          <option value="ISOLATED">{t("Isolated")}</option>
        </DropdownSelect>
      ) : (
        productLine !== PRODUCT_LINES.spot &&
        current && (
          <TradingTicketControls
            key={`${productLine}:${current.instrumentId}:${currentAccountUserId(session) ?? "guest"}`}
            userId={currentAccountUserId(session)}
            instrumentId={current.instrumentId}
            symbol={current.symbol}
            productLine={productLine}
            positionMode={orderSettings.positionMode}
            canChangeLeverage={!(deliveryProduct && current?.status !== "TRADING")}
            onMarginModeChange={
              deliveryProduct
                ? (marginMode) => onSettingsChange({ ...orderSettings, marginMode })
                : (marginMode) => onSettingsChange({ ...orderSettings, marginMode })
            }
            onPositionModeChange={(nextMode) =>
              onSettingsChange({
                ...orderSettings,
                positionMode: nextMode,
                positionSide: nextMode === "HEDGE" ? "LONG" : "NET",
              })
            }
            marginMode={orderSettings.marginMode}
            onChange={handleLeverageChange}
            onNotice={onNotice}
          />
        )
      )}
      <div className="order-type-tabs">
        {(triggerSupported
          ? (["LIMIT", "MARKET", "STOP"] as const)
          : (["LIMIT", "MARKET"] as const)
        ).map((type) => (
          <button
            type="button"
            className={orderType === type ? "active" : ""}
            key={type}
            onClick={() => {
              setOrderType(type)
              if (productLine === PRODUCT_LINES.spot) {
                setSpotTimeInForce(type === "MARKET" ? "IOC" : "GTC")
                setBboEnabled(false)
              }
            }}
          >
            {t(type === "STOP" ? "TP / SL" : type)}
          </button>
        ))}
      </div>
      {productLine === PRODUCT_LINES.spot && (
        <Field label={t("Time in force")}>
          <DropdownSelect
            aria-label={t("Time in force")}
            value={spotTimeInForce}
            onChange={(event) => setSpotTimeInForce(event.target.value as typeof spotTimeInForce)}
          >
            {(orderType === "MARKET" ? ["IOC", "FOK"] : ["GTC", "IOC", "FOK", "GTX"]).map(
              (value) => (
                <option key={value} value={value}>
                  {value === "GTX" ? t("Post only") : value}
                </option>
              ),
            )}
          </DropdownSelect>
          <small className="muted">
            {t(
              spotTimeInForce === "GTC"
                ? "Keep open until filled or canceled"
                : spotTimeInForce === "IOC"
                  ? "Fill available quantity and cancel the remainder"
                  : spotTimeInForce === "FOK"
                    ? "Fill the entire quantity immediately or cancel"
                    : "Only add liquidity; reject an order that would execute immediately",
            )}
          </small>
        </Field>
      )}
      {orderType === "STOP" ? (
        <>
          <fieldset className="protection-mode" aria-label={t("Protection mode")}>
            {(["SINGLE", "OCO"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={protectionMode === mode}
                onClick={() => {
                  setProtectionMode(mode)
                  if (mode === "OCO") {
                    setTriggerType("STOP_LOSS")
                  }
                }}
              >
                {t(mode === "SINGLE" ? "One-way trigger" : "Two-way (OCO)")}
              </button>
            ))}
          </fieldset>
          {protectionMode === "OCO" ? (
            <>
              <div className="oco-branch-connector" aria-hidden="true">
                <span className="oco-branch-stem" />
              </div>
              <div className="oco-leg-container">
                <div className="oco-leg-tabs" role="tablist" aria-label={t("Trigger type")}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={ocoActiveLeg === "STOP_LOSS"}
                    className={`oco-leg-tab oco-leg-tab--sl ${ocoActiveLeg === "STOP_LOSS" ? "active" : ""}`}
                    onClick={() => setOcoActiveLeg("STOP_LOSS")}
                  >
                    <span>{t("Stop loss")}</span>
                    {triggerPrice.trim() !== "" && <span className="oco-configured-dot" />}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={ocoActiveLeg === "TAKE_PROFIT"}
                    className={`oco-leg-tab oco-leg-tab--tp ${ocoActiveLeg === "TAKE_PROFIT" ? "active" : ""}`}
                    onClick={() => setOcoActiveLeg("TAKE_PROFIT")}
                  >
                    <span>{t("Take profit")}</span>
                    {takeProfitTriggerPrice.trim() !== "" && (
                      <span className="oco-configured-dot" />
                    )}
                  </button>
                </div>
                <div
                  className={`oco-leg-panel ${ocoActiveLeg === "STOP_LOSS" ? "is-sl" : "is-tp"}`}
                  role="tabpanel"
                >
                  {ocoActiveLeg === "STOP_LOSS" ? (
                    <>
                      <Field label={t("Trigger price")}>
                        <div className="number-input">
                          <input
                            value={triggerPrice}
                            onChange={(event) => setTriggerPrice(event.target.value)}
                            inputMode="decimal"
                            placeholder={t("Enter trigger price")}
                            aria-label={t("TP/SL trigger price")}
                          />
                          <span>{current?.quoteAsset ?? "USDT"}</span>
                        </div>
                      </Field>
                      <Field
                        label={t("Execution")}
                        hint={
                          triggerExecutionType === "MARKET"
                            ? t("Close at market after triggering")
                            : t("Place a limit close order after triggering")
                        }
                      >
                        <DropdownSelect
                          aria-label={t("Execution")}
                          value={triggerExecutionType}
                          onChange={(event) =>
                            setTriggerExecutionType(
                              event.target.value === "LIMIT" ? "LIMIT" : "MARKET",
                            )
                          }
                        >
                          <option value="MARKET">{t("Market")}</option>
                          <option value="LIMIT">{t("Limit")}</option>
                        </DropdownSelect>
                      </Field>
                      {triggerExecutionType === "LIMIT" ? (
                        <Field label={t("Limit price")}>
                          <div className="number-input">
                            <input
                              value={price}
                              onChange={(event) => {
                                priceInitialized.current = true
                                setPrice(event.target.value)
                                setPercentage(0)
                              }}
                              aria-label={t("Limit price")}
                              inputMode="decimal"
                            />
                            <span>{current?.quoteAsset ?? "USDT"}</span>
                          </div>
                        </Field>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <Field label={t("Trigger price")}>
                        <div className="number-input">
                          <input
                            value={takeProfitTriggerPrice}
                            onChange={(event) => setTakeProfitTriggerPrice(event.target.value)}
                            inputMode="decimal"
                            placeholder={t("Enter trigger price")}
                            aria-label={t("Take-profit trigger price")}
                          />
                          <span>{current?.quoteAsset ?? "USDT"}</span>
                        </div>
                      </Field>
                      <Field
                        label={t("Execution")}
                        hint={
                          takeProfitExecutionType === "MARKET"
                            ? t("Close at market after triggering")
                            : t("Place a limit close order after triggering")
                        }
                      >
                        <DropdownSelect
                          value={takeProfitExecutionType}
                          aria-label={t("Take-profit execution")}
                          onChange={(event) =>
                            setTakeProfitExecutionType(
                              event.target.value === "LIMIT" ? "LIMIT" : "MARKET",
                            )
                          }
                        >
                          <option value="MARKET">{t("Market")}</option>
                          <option value="LIMIT">{t("Limit")}</option>
                        </DropdownSelect>
                      </Field>
                      {takeProfitExecutionType === "LIMIT" ? (
                        <Field label={t("Limit price")}>
                          <div className="number-input">
                            <input
                              value={takeProfitLimitPrice}
                              onChange={(event) => setTakeProfitLimitPrice(event.target.value)}
                              inputMode="decimal"
                              aria-label={t("Take-profit limit price")}
                            />
                            <span>{current?.quoteAsset ?? "USDT"}</span>
                          </div>
                        </Field>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
              <div className="trigger-price-source">
                <span>{t("Trigger source")}</span>
                <DropdownSelect
                  aria-label={t("Trigger source")}
                  value={triggerPriceSource}
                  onChange={(event) =>
                    setTriggerPriceSource(event.target.value as "MARK" | "LAST" | "INDEX")
                  }
                >
                  <option value="MARK">{t("Mark price")}</option>
                  <option value="LAST">{t("Last traded price")}</option>
                  <option value="INDEX" disabled={productLine === PRODUCT_LINES.spot}>
                    {t("Index price")}
                  </option>
                </DropdownSelect>
              </div>
              {triggerCloseSide && triggerCloseSide !== side ? (
                <button
                  type="button"
                  className="trigger-side-action"
                  onClick={() => setSide(triggerCloseSide)}
                >
                  {t("Switch to")}{" "}
                  {triggerCloseSide === "SELL" ? t("Close long") : t("Close short")}
                </button>
              ) : null}
            </>
          ) : (
            <>
              <Field
                label={
                  <span className="label-with-help">
                    {t("Trigger type")}
                    <span className="trigger-help">
                      <button
                        type="button"
                        className="trigger-help-button"
                        aria-label={t("Trigger rules")}
                        aria-describedby="trigger-rules"
                      >
                        <CircleHelp size={14} />
                      </button>
                      <span role="tooltip" id="trigger-rules" className="trigger-tooltip">
                        {t(
                          "Set a trigger price and an order price. When the trigger condition is met, the system submits your order.",
                        )}
                        <br />
                        {triggerConditionText(side, triggerType, triggerPriceSource)}
                        <br />
                        {t("Reduces the position after triggering; never opens a new position.")}
                      </span>
                    </span>
                  </span>
                }
              >
                <DropdownSelect
                  aria-label={t("Trigger type")}
                  value={triggerType}
                  onChange={(event) =>
                    setTriggerType(
                      event.target.value === "TAKE_PROFIT" ? "TAKE_PROFIT" : "STOP_LOSS",
                    )
                  }
                >
                  <option value="STOP_LOSS">{t("Stop loss")}</option>
                  <option value="TAKE_PROFIT">{t("Take profit")}</option>
                </DropdownSelect>
              </Field>
              <div className="trigger-price-source">
                <span>{t("Trigger source")}</span>
                <DropdownSelect
                  aria-label={t("Trigger source")}
                  value={triggerPriceSource}
                  onChange={(event) =>
                    setTriggerPriceSource(event.target.value as "MARK" | "LAST" | "INDEX")
                  }
                >
                  <option value="MARK">{t("Mark price")}</option>
                  <option value="LAST">{t("Last traded price")}</option>
                  <option value="INDEX" disabled={productLine === PRODUCT_LINES.spot}>
                    {t("Index price")}
                  </option>
                </DropdownSelect>
              </div>
              {triggerCloseSide && triggerCloseSide !== side ? (
                <button
                  type="button"
                  className="trigger-side-action"
                  onClick={() => setSide(triggerCloseSide)}
                >
                  {t("Switch to")}{" "}
                  {triggerCloseSide === "SELL" ? t("Close long") : t("Close short")}
                </button>
              ) : null}
              <Field label={t("Trigger price")}>
                <div className="number-input">
                  <input
                    value={triggerPrice}
                    onChange={(event) => setTriggerPrice(event.target.value)}
                    inputMode="decimal"
                    placeholder={t("Enter trigger price")}
                    aria-label={t("TP/SL trigger price")}
                  />
                  <span>{current?.quoteAsset ?? "USDT"}</span>
                </div>
              </Field>
              <Field
                label={t("Execution")}
                hint={
                  triggerExecutionType === "MARKET"
                    ? t("Close at market after triggering")
                    : t("Place a limit close order after triggering")
                }
              >
                <DropdownSelect
                  aria-label={t("Execution")}
                  value={triggerExecutionType}
                  onChange={(event) =>
                    setTriggerExecutionType(event.target.value === "LIMIT" ? "LIMIT" : "MARKET")
                  }
                >
                  <option value="MARKET">{t("Market")}</option>
                  <option value="LIMIT">{t("Limit")}</option>
                </DropdownSelect>
              </Field>
            </>
          )}
        </>
      ) : null}
      {orderType !== "MARKET" &&
      (orderType !== "STOP" ||
        (protectionMode === "SINGLE" && triggerExecutionType === "LIMIT")) ? (
        <Field label={orderType === "STOP" ? t("Limit price") : t("Price")}>
          <div className="limit-price-control">
            {useBbo ? (
              <DropdownSelect
                value={bboPriceMode}
                aria-label={t("BBO price mode")}
                onChange={(event) => setBboPriceMode(event.target.value)}
              >
                <option value="OPPONENT_1">{t("Opponent 1")}</option>
                <option value="OPPONENT_5">{t("Opponent 5")}</option>
                <option value="SAME_SIDE_1">{t("Same side 1")}</option>
                <option value="SAME_SIDE_5">{t("Same side 5")}</option>
              </DropdownSelect>
            ) : (
              <div className="number-input">
                <input
                  value={price}
                  onChange={(event) => {
                    priceInitialized.current = true
                    setPrice(event.target.value)
                    setPercentage(0)
                  }}
                  aria-label={t("Limit price")}
                  inputMode="decimal"
                />
                <span>{current?.quoteAsset ?? "USDT"}</span>
              </div>
            )}
            {orderType === "LIMIT" ? (
              <div className="bbo-toggle-wrap">
                <button
                  type="button"
                  className="bbo-toggle"
                  aria-pressed={bboEnabled}
                  aria-describedby="bbo-explanation"
                  onClick={() => setBboEnabled(!bboEnabled)}
                >
                  {t("BBO")}
                </button>
                <div id="bbo-explanation" role="tooltip" className="bbo-tooltip">
                  {t(
                    "BBO quickly sets a limit order price from the order book. Same side uses your trading direction; opponent uses the opposite side. 1 selects the best price level and 5 selects the fifth best. The server selects the price when you submit; the order does not track later book changes.",
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </Field>
      ) : null}
      {closingTicket && orderSettings.positionMode === "HEDGE" ? (
        <Field label={t("Close position")}>
          <DropdownSelect
            aria-label={t("Close position")}
            value={orderSettings.positionSide}
            onChange={(event) =>
              onSettingsChange({
                ...orderSettings,
                positionSide: event.target.value === "SHORT" ? "SHORT" : "LONG",
              })
            }
          >
            <option value="LONG">{t("Long")}</option>
            <option value="SHORT">{t("Short")}</option>
          </DropdownSelect>
        </Field>
      ) : null}
      <Field
        label={closingTicket ? t("Close quantity") : t("Quantity")}
        {...(orderType === "STOP" ? { hint: t("Cannot exceed the current position size") } : {})}
      >
        <div className="number-input">
          <input
            value={quantity}
            onChange={(event) => {
              setQuantity(event.target.value)
              setPercentage(0)
            }}
            inputMode="decimal"
            placeholder="0.00"
            aria-label={orderType === "STOP" ? t("TP/SL close quantity") : t("Order quantity")}
          />
          <span>
            {productLine === PRODUCT_LINES.spot
              ? (current?.baseAsset ?? t("Asset"))
              : t("Contracts")}
          </span>
        </div>
      </Field>
      {productLine === PRODUCT_LINES.spot || closingTicket ? (
        <div className="slider-row">
          <span>0%</span>
          <input
            type="range"
            className="ticket-pct-slider"
            min="0"
            max="100"
            value={closingTicket ? closePercentage : percentage}
            style={
              {
                "--slider-pct": `${closingTicket ? closePercentage : percentage}%`,
              } as React.CSSProperties
            }
            disabled={
              closingTicket
                ? !session || !activeTriggerPosition
                : !session || spotCapacity(100) === null
            }
            aria-valuetext={`${closingTicket ? closePercentage : percentage}%`}
            onChange={(event) => setOrderPercentage(Number(event.target.value))}
            aria-label={t("Order percentage")}
          />
          <span>{closingTicket ? `${closePercentage}%` : "100%"}</span>
        </div>
      ) : null}
      {orderType !== "STOP" && !closingTicket ? (
        <div className={`advanced-order-settings${bracketExpanded ? " is-open" : ""}`}>
          <button
            type="button"
            className="advanced-toggle-btn"
            onClick={() => setBracketExpanded((prev) => !prev)}
            aria-expanded={bracketExpanded}
          >
            <span className="advanced-toggle-title">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>{t("Take profit & stop loss (TP/SL)")}</span>
              {(bracketTakeProfitPrice || bracketStopLossPrice) && (
                <span className="badge-pill">{t("Active")}</span>
              )}
            </span>
            <ChevronDown size={15} className="advanced-toggle-chevron" aria-hidden="true" />
          </button>
          {bracketExpanded && (
            <div className="advanced-content">
              <div className="bracket-inputs-grid">
                <div className="bracket-field">
                  <label htmlFor="bracket-tp-price">{t("Take profit (TP)")}</label>
                  <div className="number-input">
                    <input
                      id="bracket-tp-price"
                      value={bracketTakeProfitPrice}
                      onChange={(e) => setBracketTakeProfitPrice(e.target.value)}
                      placeholder={t("TP Price")}
                      inputMode="decimal"
                    />
                    <span className="unit">{current?.quoteAsset ?? ""}</span>
                  </div>
                </div>
                <div className="bracket-field">
                  <label htmlFor="bracket-sl-price">{t("Stop loss (SL)")}</label>
                  <div className="number-input">
                    <input
                      id="bracket-sl-price"
                      value={bracketStopLossPrice}
                      onChange={(e) => setBracketStopLossPrice(e.target.value)}
                      placeholder={t("SL Price")}
                      inputMode="decimal"
                    />
                    <span className="unit">{current?.quoteAsset ?? ""}</span>
                  </div>
                </div>
              </div>
              <div className="stp-field-row">
                <span className="stp-field-label">{t("Price source")}</span>
                <DropdownSelect
                  aria-label={t("Price source")}
                  value={bracketPriceSource}
                  onChange={(e) =>
                    setBracketPriceSource(e.target.value as "MARK" | "LAST" | "INDEX")
                  }
                >
                  <option value="MARK">{t("Mark price")}</option>
                  <option value="LAST">{t("Last traded price")}</option>
                  <option value="INDEX" disabled={productLine === PRODUCT_LINES.spot}>
                    {t("Index price")}
                  </option>
                </DropdownSelect>
              </div>
            </div>
          )}
        </div>
      ) : null}
      <div className={`ticket-summary${optionProduct ? " ticket-summary--option" : ""}`}>
        <span>{t("Available")}</span>
        <span className="mono">
          {session
            ? productDisabled
              ? t("Unavailable")
              : `${deliveryProduct || optionProduct ? (available ?? "—") : displayPrice(available ?? "", isDollarQuote(asset))} ${asset ?? ""}`
            : t("Login required")}
        </span>
        {optionProduct && current && orderType !== "STOP" ? (
          <>
            <span>{t("Buy premium and fee")}</span>
            <span className="mono">
              {optionTerms("BUY")?.buyDebit ?? "—"} {current.settleAsset}
            </span>
            <span>{t("Sell premium after fee")}</span>
            <span className="mono">
              {optionTerms("SELL")?.sellCredit ?? "—"} {current.settleAsset}
            </span>
            <span>{t("Seller margin")}</span>
            <span>{t("Assessed from current option risk when submitted")}</span>
          </>
        ) : null}
        <span>
          {t(productLine === PRODUCT_LINES.spot && side === "BUY" ? "Fee reserve" : "Est. fee")}
        </span>
        <span className="mono">
          {productLine === PRODUCT_LINES.spot && current
            ? `${spotFeeReserve(current, assetScales, spotReferenceTicks({ market: current, scales: assetScales, book, price, side, orderType, bboMode: useBbo ? bboPriceMode : null, slippagePpm: spotSlippagePpm }), quantity, numberValue(userFees, "takerFeeRatePpm") ?? undefined) ?? "—"} ${current.quoteAsset}`
            : (deliveryProduct || optionProduct) && orderType === "STOP"
              ? t("At execution")
              : optionProduct
                ? `${optionTerms(side)?.fee ?? "—"} ${current?.settleAsset ?? ""}`
                : deliveryProduct
                  ? deliveryFeeEstimate()
                  : estimatedFee(
                      current,
                      price,
                      quantity,
                      numberValue(userFees, "takerFeeRatePpm"),
                    )}
        </span>
        {(deliveryProduct || optionProduct) && (closingTicket || orderType === "STOP") ? (
          <>
            <span>{t("Available to close short")}</span>
            <span className="mono">
              {closingCapacity("BUY")} {t("Contracts")}
            </span>
            <span>{t("Available to close long")}</span>
            <span className="mono">
              {closingCapacity("SELL")} {t("Contracts")}
            </span>
          </>
        ) : (
          productLine !== PRODUCT_LINES.spot &&
          !optionProduct &&
          orderType !== "STOP" && (
            <>
              <span
                title={t(
                  "Estimate based on available margin, leverage, fees and position limits; final admission is checked by the matching service.",
                )}
              >
                {t("Est. max long")}
              </span>
              <span className="mono">
                {formatTradeQuantity(openingCapacity("BUY"))} {t("Contracts")}
              </span>
              <span>{t("Est. max short")}</span>
              <span className="mono">
                {formatTradeQuantity(openingCapacity("SELL"))} {t("Contracts")}
              </span>
            </>
          )
        )}
        <span>{t("Maker / Taker fee")}</span>
        <span className="mono">
          {userFees
            ? `${Number(((numberValue(userFees, "makerFeeRatePpm") ?? 0) / 10000).toFixed(4))}% / ${Number(((numberValue(userFees, "takerFeeRatePpm") ?? 0) / 10000).toFixed(4))}%`
            : "—"}
        </span>
      </div>
      {session && !accountReady && !productDisabled && <p role="status">{t("Account syncing")}</p>}
      {current && current.status === "TRADING" && isInPreExpiryCloseOnlyWindow(current) && (
        <p role="status">
          {t(
            "This contract is within 10 minutes of expiry. Only reduce-only close orders are allowed.",
          )}
        </p>
      )}
      {current && current.status !== "TRADING" && (
        <p role="status">
          {t(
            deliveryProduct && current?.status === "SETTLING"
              ? "This contract is settling. Open orders are disabled; close or cancel existing orders."
              : current.status === "CLOSED"
                ? "This contract has ended. View historical records."
                : current.status === "PRE_TRADING"
                  ? "This contract is listed. Trading will open soon."
                  : "Trading is paused for this contract.",
          )}
        </p>
      )}
      <OrderTicketSubmitSection
        session={session}
        productLine={productLine}
        current={current}
        orderType={orderType}
        ticketAction={ticketAction}
        optionProduct={optionProduct}
        closingTicket={closingTicket}
        triggerCloseSide={triggerCloseSide}
        side={side}
        protectionMode={protectionMode}
        triggerType={triggerType}
        accountReady={accountReady}
        pendingForUser={pendingForUser}
        pendingCommand={pendingCommand}
        submitState={submitState}
        onCheckPendingCommand={() => void checkPendingCommand()}
        onSubmit={(orderSide) => void submit(orderSide)}
      />
      {session && productLine !== PRODUCT_LINES.spot && current ? (
        <TicketMarginOverview
          current={current}
          accountView={accountView}
          assetScales={assetScales}
          positionSide={orderSettings.positionSide}
        />
      ) : null}
    </aside>
  )
}

function TicketMarginOverview({
  current,
  accountView,
  assetScales,
  positionSide,
}: {
  readonly current: Market
  readonly accountView: PrivateView | undefined
  readonly assetScales: Readonly<Record<string, string>>
  readonly positionSide: string
}) {
  const settleAsset = current.settleAsset || current.quoteAsset || "USDT"
  const assetScale = assetScales[settleAsset]
  const balance = accountView
    ?.rows("balance")
    .find((row) => String(row["asset"] ?? "") === settleAsset)
  let walletUnits: string | undefined
  try {
    if (balance) {
      walletUnits = (
        integer(balance["availableUnits"]) + integer(balance["lockedUnits"])
      ).toString()
    }
  } catch {
    walletUnits = undefined
  }
  const risks = accountView?.rows("risk") ?? []
  const risk =
    risks.find(
      (row) =>
        String(row["instrumentId"] ?? "") === current.instrumentId &&
        String(row["positionSide"] ?? "") === positionSide,
    ) ??
    risks.find((row) => String(row["instrumentId"] ?? "") === current.instrumentId) ??
    risks[0]
  const isStable = /^(USDT|USDC|USD|BUSD|FDUSD|DAI)$/i.test(settleAsset)
  const fmtUnits = (raw: unknown): { display: string; full: string | undefined } => {
    if (raw == null || raw === "" || !assetScale) return { display: "—", full: undefined }
    try {
      const fullDecimal = signedUnitsToDecimal(String(raw), assetScale)
      const num = Number(fullDecimal)
      if (!Number.isFinite(num))
        return { display: `${fullDecimal} ${settleAsset}`, full: undefined }
      const sign = num < 0 ? "-" : ""
      const abs = Math.abs(num)
      let formatted: string
      if (abs >= 1_000_000_000) {
        formatted = `${(abs / 1_000_000_000).toFixed(2)}B`
      } else if (abs >= 1_000_000) {
        formatted = `${(abs / 1_000_000).toFixed(2)}M`
      } else if (abs >= 1_000) {
        formatted = abs.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      } else if (abs === 0 || isStable || abs >= 1) {
        formatted = abs.toFixed(2)
      } else {
        formatted = abs.toFixed(4).replace(/\.?0+$/, "")
      }
      return {
        display: `${sign}${formatted} ${settleAsset}`,
        full: `${fullDecimal} ${settleAsset}`,
      }
    } catch {
      return { display: "—", full: undefined }
    }
  }
  const walletMetric = fmtUnits(walletUnits)
  const equityMetric = fmtUnits(risk?.["equityUnits"])
  const maintenanceMetric = fmtUnits(risk?.["maintenanceMarginUnits"])
  const ratioRaw = risk?.["marginRatioPpm"]
  const ratioNum = ratioRaw == null ? NaN : Number(ratioRaw)
  const ratioText = Number.isFinite(ratioNum) ? `${(ratioNum / 10_000).toFixed(2)}%` : "—"
  const statusText = typeof risk?.["status"] === "string" && risk["status"] ? risk["status"] : ""
  return (
    <div className="ticket-margin-overview">
      <div className="ticket-margin-overview-head">
        <span>{t("Margin overview")}</span>
        {statusText ? (
          <span
            className={`ticket-risk-status${statusText === "LIQUIDATION" || statusText === "DANGER" ? " is-danger" : ""}`}
          >
            {statusText}
          </span>
        ) : null}
      </div>
      <div className="ticket-margin-overview-grid">
        <div className="ticket-margin-metric">
          <span>{t("Margin ratio")}</span>
          <strong className="mono">{ratioText}</strong>
        </div>
        <div className="ticket-margin-metric">
          <span>{t("Wallet balance")}</span>
          <strong className="mono" title={walletMetric.full}>
            {walletMetric.display}
          </strong>
        </div>
        <div className="ticket-margin-metric">
          <span>{t("Equity")}</span>
          <strong className="mono" title={equityMetric.full}>
            {equityMetric.display}
          </strong>
        </div>
        <div className="ticket-margin-metric">
          <span>{t("Maintenance margin")}</span>
          <strong className="mono" title={maintenanceMetric.full}>
            {maintenanceMetric.display}
          </strong>
        </div>
      </div>
    </div>
  )
}
