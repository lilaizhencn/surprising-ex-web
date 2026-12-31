// Package surprising 提供 Surprising Open Platform Go (1.22+) 零依赖完整客户端。
//
// 核心注意事项（生产必读）：
// 1. 鉴权隔离：私有请求仅携带 X-API-Key，切勿同时携带 Authorization: Bearer。
//    所有交易与查询接口均无需传入 userId（网关按 API Key 所属主/子账号自动绑定；传错会返回 403）。
// 2. int64 精度保护：orderId、金额、序列号等均为 64 位整数；解析响应时请使用
//    json.Decoder.UseNumber() 或强类型 int64 结构体，严禁反序列化为 float64。
// 3. 价格与数量单位：priceTicks 与 quantitySteps 均为整数，请先调用 GetInstruments() 与
//    GetAssetScales() 获取合约步长，严禁假设所有币种均为 8 位小数。
// 4. 幂等与重试：下单/撤单若遇超时或 5xx，切勿盲目重发！应使用相同的 clientOrderId
//    调用 GetOrderByClientOrderID() 或 GetCommandReceipt() 核实最终状态。
// 5. 频控与防刷冷却：单产品线最多 20 笔未成交挂单（reduceOnly 豁免）。若返回 *APIError 且
//    IsTradingCooldown() 为 true，请等待 RetryAfterSeconds 秒后再发起交易请求。
// 6. IP 白名单：拥有 TRADE / WITHDRAW 权限的 API Key 必须配置非空 IP/CIDR 白名单。
package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

// APIError 封装结构化网关错误，支持直接判断 429 自动交易冷却与退避秒数。
type APIError struct {
	Status            int
	Code              string
	Group             string
	RetryAfterSeconds int
	Body              string
}

func (e *APIError) Error() string {
	return fmt.Sprintf("HTTP %d [%s] (%s) retryAfter=%ds: %s",
		e.Status, e.Code, e.Group, e.RetryAfterSeconds, e.Body)
}

// IsTradingCooldown 判断是否触发自动交易冷却（冷却期间仅拦截交易写操作，读接口不受影响）。
func (e *APIError) IsTradingCooldown() bool {
	return e.Status == http.StatusTooManyRequests && e.Group == "TRADING_COOLDOWN"
}

// Client 为 Surprising 开放平台统一客户端（并发安全）。
type Client struct {
	BaseURL     string
	APIKey      string
	APISecret   []byte // 保留原始 UTF-8 Secret 字节，切勿 Base64 解码
	ProductLine string
	RecvWindow  int64
	HTTPClient  *http.Client

	clockOffsetMs atomic.Int64
}

// NewClient 创建客户端实例，默认超时 10 秒、recvWindow 5000ms。
func NewClient(baseURL, apiKey, apiSecret, productLine string) *Client {
	if productLine == "" {
		productLine = "LINEAR_PERPETUAL"
	}
	return &Client{
		BaseURL:     strings.TrimRight(baseURL, "/"),
		APIKey:      apiKey,
		APISecret:   []byte(apiSecret),
		ProductLine: productLine,
		RecvWindow:  5000,
		HTTPClient:  &http.Client{Timeout: 10 * time.Second},
	}
}

// NowMs 返回与服务器校准后的毫秒时间戳。
func (c *Client) NowMs() int64 {
	return time.Now().UnixMilli() + c.clockOffsetMs.Load()
}

// SignREST 计算原生 REST HMAC-SHA256 签名（小写 Hex）。
// url.Values.Encode() 按 key 字典序排序并按 application/x-www-form-urlencoded 编码（空格转 '+'），与服务端完全一致。
func (c *Client) SignREST(method, path string, query url.Values, body []byte) string {
	cleaned := make(url.Values, len(query))
	for k, vals := range query {
		if k != "signature" {
			cleaned[k] = vals
		}
	}
	sum := sha256.Sum256(body)
	canonical := strings.ToUpper(method) + "\n" + path + "\n" + cleaned.Encode() + "\n" + hex.EncodeToString(sum[:])
	mac := hmac.New(sha256.New, c.APISecret)
	mac.Write([]byte(canonical))
	return hex.EncodeToString(mac.Sum(nil))
}

// SignWebSocket 计算 WebSocket Challenge-Response 签名。
func (c *Client) SignWebSocket(challenge string, timestampMs int64) string {
	canonical := fmt.Sprintf("WS\n/ws/v1\n%s\n%s\n%d", challenge, c.APIKey, timestampMs)
	mac := hmac.New(sha256.New, c.APISecret)
	mac.Write([]byte(canonical))
	return hex.EncodeToString(mac.Sum(nil))
}

// BuildWSAuthMessage 构造 WebSocket authenticateApiKey 报文。
func (c *Client) BuildWSAuthMessage(challenge string, timestampMs int64) (string, error) {
	if timestampMs <= 0 {
		timestampMs = c.NowMs()
	}
	payload := map[string]any{
		"op":        "authenticateApiKey",
		"id":        "auth",
		"apiKey":    c.APIKey,
		"timestamp": timestampMs,
		"signature": c.SignWebSocket(challenge, timestampMs),
	}
	raw, err := json.Marshal(payload)
	return string(raw), err
}

// SyncServerTime 与服务器同步时钟，避免本地时间漂移导致签名过期。
func (c *Client) SyncServerTime(ctx context.Context) ([]byte, error) {
	raw, err := c.GetServerTime(ctx)
	if err != nil {
		return nil, err
	}
	var res struct {
		ServerTime int64 `json:"serverTime"`
	}
	if err := json.Unmarshal(raw, &res); err == nil && res.ServerTime > 0 {
		c.clockOffsetMs.Store(res.ServerTime - time.Now().UnixMilli())
	}
	return raw, nil
}

// Request 底层统一请求入口（返回原始 JSON 字节，确保调用方可用 UseNumber / int64 安全解析）。
func (c *Client) Request(
	ctx context.Context,
	method, path string,
	params url.Values,
	body any,
	signed, scoped bool,
) ([]byte, error) {
	query := url.Values{}
	if scoped && c.ProductLine != "" {
		query.Set("productLine", c.ProductLine)
	}
	for k, vals := range params {
		for _, v := range vals {
			if v != "" {
				query.Add(k, v)
			}
		}
	}

	var bodyBytes []byte
	if body != nil {
		var err error
		bodyBytes, err = json.Marshal(body)
		if err != nil {
			return nil, err
		}
	}

	if signed {
		query.Set("timestamp", strconv.FormatInt(c.NowMs(), 10))
		query.Set("recvWindow", strconv.FormatInt(c.RecvWindow, 10))
		query.Set("signature", c.SignREST(method, path, query, bodyBytes))
	}

	fullURL := c.BaseURL + path
	if encoded := query.Encode(); encoded != "" {
		fullURL += "?" + encoded
	}

	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(bodyBytes)
	}
	req, err := http.NewRequestWithContext(ctx, strings.ToUpper(method), fullURL, reader)
	if err != nil {
		return nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if signed {
		req.Header.Set("X-API-Key", c.APIKey)
	}

	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		apiErr := &APIError{Status: resp.StatusCode, Body: string(respBytes)}
		if ra, err := strconv.Atoi(strings.TrimSpace(resp.Header.Get("Retry-After"))); err == nil {
			apiErr.RetryAfterSeconds = ra
		}
		var errPayload struct {
			Code              string `json:"code"`
			Group             string `json:"group"`
			RetryAfterSeconds int    `json:"retryAfterSeconds"`
		}
		if json.Unmarshal(respBytes, &errPayload) == nil {
			apiErr.Code = errPayload.Code
			apiErr.Group = errPayload.Group
			if errPayload.RetryAfterSeconds > 0 {
				apiErr.RetryAfterSeconds = errPayload.RetryAfterSeconds
			}
		}
		return nil, apiErr
	}
	return respBytes, nil
}

// ==================== 1. 公共行情与配置（无需签名） ====================

func (c *Client) GetServerTime(ctx context.Context) ([]byte, error) {
	return c.Request(ctx, http.MethodGet, "/api/v1/time", nil, nil, false, false)
}

func (c *Client) GetInstruments(ctx context.Context) ([]byte, error) {
	return c.Request(ctx, http.MethodGet, "/api/v1/instruments/list", nil, nil, false, true)
}

func (c *Client) GetAssetScales(ctx context.Context) ([]byte, error) {
	return c.Request(ctx, http.MethodGet, "/api/v1/instruments/asset-scales", nil, nil, false, false)
}

func (c *Client) GetOrderBook(ctx context.Context, instrumentID string, depth int) ([]byte, error) {
	q := url.Values{"instrumentId": {instrumentID}, "depth": {strconv.Itoa(depth)}}
	return c.Request(ctx, http.MethodGet, "/api/v1/trading/market/orderbook", q, nil, false, true)
}

// ==================== 2. 账户、持仓与强平（READ 权限） ====================

func (c *Client) GetBalances(ctx context.Context) ([]byte, error) {
	return c.Request(ctx, http.MethodGet, "/api/v1/accounts/balances", nil, nil, true, true)
}

func (c *Client) GetPositions(ctx context.Context) ([]byte, error) {
	return c.Request(ctx, http.MethodGet, "/api/v1/accounts/positions", nil, nil, true, true)
}

func (c *Client) GetLiquidations(ctx context.Context, limit int) ([]byte, error) {
	q := url.Values{"limit": {strconv.Itoa(limit)}}
	return c.Request(ctx, http.MethodGet, "/api/v1/liquidations/orders", q, nil, true, true)
}

// ==================== 3. 交易委托与仓位（READ / TRADE 权限） ====================

// PlaceOrderRequest 下单参数（无需传入 userId，网关按 API Key 身份自动注入）。
type PlaceOrderRequest struct {
	ClientOrderID        string `json:"clientOrderId"`
	InstrumentID         string `json:"instrumentId"`
	Side                 string `json:"side"`        // BUY | SELL
	OrderType            string `json:"orderType"`   // LIMIT | MARKET
	TimeInForce          string `json:"timeInForce"` // GTC | IOC | FOK
	PriceTicks           int64  `json:"priceTicks"`
	QuantitySteps        int64  `json:"quantitySteps"`
	MarginMode           string `json:"marginMode"`   // CROSS | ISOLATED
	PositionSide         string `json:"positionSide"` // NET | LONG | SHORT
	ReduceOnly           bool   `json:"reduceOnly"`
	PostOnly             bool   `json:"postOnly"`
	TakeProfitPriceTicks int64  `json:"takeProfitPriceTicks"`
	StopLossPriceTicks   int64  `json:"stopLossPriceTicks"`
	TpSlPriceSource      string `json:"tpSlPriceSource,omitempty"` // MARK | LAST | INDEX
}

func (c *Client) GetOpenOrders(ctx context.Context, instrumentID string, limit int) ([]byte, error) {
	q := url.Values{"limit": {strconv.Itoa(limit)}}
	if instrumentID != "" {
		q.Set("instrumentId", instrumentID)
	}
	return c.Request(ctx, http.MethodGet, "/api/v1/trading/orders/open", q, nil, true, true)
}

func (c *Client) GetOrderByClientOrderID(ctx context.Context, clientOrderID string) ([]byte, error) {
	q := url.Values{"clientOrderId": {clientOrderID}}
	return c.Request(ctx, http.MethodGet, "/api/v1/trading/orders/by-client-order-id", q, nil, true, true)
}

func (c *Client) GetCommandReceipt(ctx context.Context, commandID string) ([]byte, error) {
	return c.Request(ctx, http.MethodGet, "/api/v1/trading/orders/commands/"+url.PathEscape(commandID), nil, nil, true, true)
}

func (c *Client) PlaceOrder(ctx context.Context, order PlaceOrderRequest) ([]byte, error) {
	if order.MarginMode == "" {
		order.MarginMode = "CROSS"
	}
	if order.PositionSide == "" {
		order.PositionSide = "NET"
	}
	if order.TpSlPriceSource == "" {
		order.TpSlPriceSource = "MARK"
	}
	return c.Request(ctx, http.MethodPost, "/api/v1/trading/orders", nil, order, true, true)
}

func (c *Client) CancelOrder(ctx context.Context, orderID int64) ([]byte, error) {
	return c.Request(ctx, http.MethodPost, "/api/v1/trading/orders/cancel", nil, map[string]int64{"orderId": orderID}, true, true)
}

func (c *Client) ClosePosition(ctx context.Context, instrumentID, clientOrderID, marginMode, positionSide string) ([]byte, error) {
	if marginMode == "" {
		marginMode = "CROSS"
	}
	if positionSide == "" {
		positionSide = "NET"
	}
	body := map[string]string{
		"instrumentId":  instrumentID,
		"clientOrderId": clientOrderID,
		"marginMode":    marginMode,
		"positionSide":  positionSide,
	}
	return c.Request(ctx, http.MethodPost, "/api/v1/trading/orders/close-position", nil, body, true, true)
}

// ==================== 4. 未成交委托 TP/SL 绑定与多档条件单 ====================

func (c *Client) GetOrderBrackets(ctx context.Context, instrumentID string) ([]byte, error) {
	q := url.Values{}
	if instrumentID != "" {
		q.Set("instrumentId", instrumentID)
	}
	return c.Request(ctx, http.MethodGet, "/api/v1/trading/orders/brackets", q, nil, true, true)
}

func (c *Client) UpsertOrderBracket(ctx context.Context, orderID, tpTicks, slTicks int64, priceSource string) ([]byte, error) {
	if priceSource == "" {
		priceSource = "MARK"
	}
	body := map[string]any{
		"takeProfitPriceTicks": tpTicks,
		"stopLossPriceTicks":   slTicks,
		"tpSlPriceSource":      priceSource,
	}
	path := fmt.Sprintf("/api/v1/trading/orders/%d/bracket", orderID)
	return c.Request(ctx, http.MethodPut, path, nil, body, true, true)
}

func (c *Client) DeleteOrderBracket(ctx context.Context, orderID int64) ([]byte, error) {
	path := fmt.Sprintf("/api/v1/trading/orders/%d/bracket", orderID)
	return c.Request(ctx, http.MethodDelete, path, nil, nil, true, true)
}

func (c *Client) GetOpenTriggerOrders(ctx context.Context, instrumentID string, limit int) ([]byte, error) {
	q := url.Values{"limit": {strconv.Itoa(limit)}}
	if instrumentID != "" {
		q.Set("instrumentId", instrumentID)
	}
	return c.Request(ctx, http.MethodGet, "/api/v1/trading/trigger-orders/open", q, nil, true, true)
}

func (c *Client) PlaceTriggerOrderBatch(ctx context.Context, orders []map[string]any, atomic bool) ([]byte, error) {
	body := map[string]any{"orders": orders, "atomic": atomic}
	return c.Request(ctx, http.MethodPost, "/api/v1/trading/trigger-orders/batch", nil, body, true, true)
}

// ==================== 5. 网格机器人自动化策略 ====================

func (c *Client) CreateGrid(ctx context.Context, req map[string]any, currentPriceTicks int64) ([]byte, error) {
	payload := make(map[string]any, len(req)+1)
	payload["productLine"] = c.ProductLine
	for k, v := range req {
		payload[k] = v
	}
	q := url.Values{"currentPriceTicks": {strconv.FormatInt(currentPriceTicks, 10)}}
	return c.Request(ctx, http.MethodPost, "/api/v1/trading/grid/create", q, payload, true, true)
}

func (c *Client) ListGrids(ctx context.Context) ([]byte, error) {
	return c.Request(ctx, http.MethodGet, "/api/v1/trading/grid/list", nil, nil, true, true)
}

func (c *Client) PauseGrid(ctx context.Context, strategyID int64) ([]byte, error) {
	path := fmt.Sprintf("/api/v1/trading/grid/%d/pause", strategyID)
	return c.Request(ctx, http.MethodPost, path, nil, nil, true, true)
}

func (c *Client) ResumeGrid(ctx context.Context, strategyID, currentPriceTicks int64) ([]byte, error) {
	q := url.Values{"currentPriceTicks": {strconv.FormatInt(currentPriceTicks, 10)}}
	path := fmt.Sprintf("/api/v1/trading/grid/%d/resume", strategyID)
	return c.Request(ctx, http.MethodPost, path, q, nil, true, true)
}

func (c *Client) StopGrid(ctx context.Context, strategyID int64) ([]byte, error) {
	path := fmt.Sprintf("/api/v1/trading/grid/%d/stop", strategyID)
	return c.Request(ctx, http.MethodPost, path, nil, nil, true, true)
}

func (c *Client) DeleteGrid(ctx context.Context, strategyID int64) ([]byte, error) {
	path := fmt.Sprintf("/api/v1/trading/grid/%d", strategyID)
	return c.Request(ctx, http.MethodDelete, path, nil, nil, true, true)
}

func main() {
	baseURL := os.Getenv("API_BASE_URL")
	apiKey := os.Getenv("API_KEY")
	apiSecret := os.Getenv("API_SECRET")
	productLine := os.Getenv("PRODUCT_LINE")
	if baseURL == "" || apiKey == "" || apiSecret == "" {
		fmt.Fprintln(os.Stderr, "请先设置环境变量 API_BASE_URL、API_KEY 与 API_SECRET")
		os.Exit(1)
	}

	ctx := context.Background()
	client := NewClient(baseURL, apiKey, apiSecret, productLine)
	if _, err := client.SyncServerTime(ctx); err != nil {
		fmt.Fprintf(os.Stderr, "时钟同步失败: %v\n", err)
		os.Exit(1)
	}
	balances, err := client.GetBalances(ctx)
	if err != nil {
		var apiErr *APIError
		if errors.As(err, &apiErr) && apiErr.IsTradingCooldown() {
			fmt.Fprintf(os.Stderr, "触发自动交易冷却，请等待 %ds\n", apiErr.RetryAfterSeconds)
		}
		fmt.Fprintf(os.Stderr, "查询余额失败: %v\n", err)
		os.Exit(1)
	}
	fmt.Println("Balances:", string(balances))
}
