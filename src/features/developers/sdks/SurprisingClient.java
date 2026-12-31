import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Surprising Open Platform — Java (17+) 完整客户端（零第三方依赖）
 *
 * <p>核心注意事项（生产必读）：
 * <ol>
 *   <li>鉴权隔离：私有请求仅携带 {@code X-API-Key}，切勿同时携带 {@code Authorization: Bearer}。
 *       所有交易与查询接口均无需传入 {@code userId}（网关按 API Key 所属主/子账号自动绑定；传错返回 403）。</li>
 *   <li>int64 精度保护：orderId、金额、序列号等均为 64 位长整型，请使用 {@code long} / {@code BigDecimal}
 *       解析 JSON，严禁转为 {@code double}。</li>
 *   <li>价格与数量单位：{@code priceTicks} 与 {@code quantitySteps} 均为整数，请先调用
 *       {@link #getInstruments()} 与 {@link #getAssetScales()} 获取合约步长，切勿假设全部币种为 8 位小数。</li>
 *   <li>幂等与重试：下单/撤单若遇超时或 5xx，切勿盲目重发！应使用相同的 {@code clientOrderId}
 *       调用 {@link #getOrderByClientOrderId(String)} 或 {@link #getCommandReceipt(String)} 核实终态。</li>
 *   <li>频控与防刷冷却：单产品线最多 20 笔未成交挂单（reduceOnly 豁免）。若捕获到 {@link ApiException}
 *       且 {@link ApiException#isTradingCooldown()} 为 true，请等待 {@code retryAfterSeconds} 秒后再重试。</li>
 *   <li>IP 白名单：拥有 TRADE / WITHDRAW 权限的 API Key 必须配置非空 IP/CIDR 白名单。</li>
 * </ol>
 */
public final class SurprisingClient {
    private static final Pattern SERVER_TIME_PATTERN = Pattern.compile("\"serverTime\"\\s*:\\s*(\\d+)");
    private static final Pattern CODE_PATTERN = Pattern.compile("\"code\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern GROUP_PATTERN = Pattern.compile("\"group\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern RETRY_PATTERN = Pattern.compile("\"retryAfterSeconds\"\\s*:\\s*(\\d+)");

    private final String baseUrl;
    private final String apiKey;
    private final byte[] apiSecretBytes;
    private final String productLine;
    private final long recvWindowMs;
    private final Duration timeout;
    private final HttpClient http;
    private final AtomicLong clockOffsetMs = new AtomicLong(0L);

    /** 结构化 API 异常，支持直接判断 429 自动交易冷却与 Retry-After 退避秒数。 */
    public static final class ApiException extends RuntimeException {
        private final int status;
        private final String code;
        private final String group;
        private final int retryAfterSeconds;
        private final String body;

        public ApiException(int status, String code, String group, int retryAfterSeconds, String body) {
            super(
                    "HTTP " + status
                            + (code.isEmpty() ? "" : " [" + code + "]")
                            + (group.isEmpty() ? "" : " (" + group + ")")
                            + (retryAfterSeconds > 0 ? " retryAfter=" + retryAfterSeconds + "s" : "")
                            + ": " + body);
            this.status = status;
            this.code = code;
            this.group = group;
            this.retryAfterSeconds = retryAfterSeconds;
            this.body = body;
        }

        public int status() { return status; }
        public String code() { return code; }
        public String group() { return group; }
        public int retryAfterSeconds() { return retryAfterSeconds; }
        public String body() { return body; }

        /** 是否已触发自动交易冷却（冷却期间仅拦截交易写操作，读接口不受影响）。 */
        public boolean isTradingCooldown() {
            return status == 429 && "TRADING_COOLDOWN".equals(group);
        }
    }

    public SurprisingClient(String baseUrl, String apiKey, String apiSecret, String productLine) {
        this(baseUrl, apiKey, apiSecret, productLine, 5000L, Duration.ofSeconds(10));
    }

    public SurprisingClient(
            String baseUrl,
            String apiKey,
            String apiSecret,
            String productLine,
            long recvWindowMs,
            Duration timeout) {
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.apiKey = apiKey;
        // 保留原始 UTF-8 Secret 字节，切勿 Base64 解码
        this.apiSecretBytes = apiSecret.getBytes(StandardCharsets.UTF_8);
        this.productLine = (productLine == null || productLine.isBlank()) ? "LINEAR_PERPETUAL" : productLine;
        this.recvWindowMs = recvWindowMs;
        this.timeout = timeout;
        this.http = HttpClient.newBuilder().connectTimeout(timeout).build();
    }

    public long nowMs() {
        return System.currentTimeMillis() + clockOffsetMs.get();
    }

    /** 按参数名 ASCII/UTF-8 字典序排序并按 application/x-www-form-urlencoded 编码（空格转 +）。 */
    private static String canonicalQuery(List<Map.Entry<String, String>> params) {
        List<Map.Entry<String, String>> sorted = new ArrayList<>();
        for (Map.Entry<String, String> entry : params) {
            if (!"signature".equals(entry.getKey())) {
                sorted.add(entry);
            }
        }
        sorted.sort(Comparator.comparing(Map.Entry::getKey));
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> entry : sorted) {
            if (sb.length() > 0) sb.append('&');
            sb.append(URLEncoder.encode(entry.getKey(), StandardCharsets.UTF_8))
                    .append('=')
                    .append(URLEncoder.encode(entry.getValue(), StandardCharsets.UTF_8));
        }
        return sb.toString();
    }

    /** 计算原生 REST HMAC-SHA256 签名（小写 Hex）。 */
    public String signRest(
            String method, String path, List<Map.Entry<String, String>> params, byte[] bodyBytes) {
        String canonical =
                method.toUpperCase(Locale.ROOT)
                        + "\n"
                        + path
                        + "\n"
                        + canonicalQuery(params)
                        + "\n"
                        + sha256Hex(bodyBytes);
        return hmacSha256Hex(canonical);
    }

    /** 计算 WebSocket Challenge-Response 签名。 */
    public String signWebSocket(String challenge, long timestampMs) {
        String canonical = "WS\n/ws/v1\n" + challenge + "\n" + apiKey + "\n" + timestampMs;
        return hmacSha256Hex(canonical);
    }

    /** 构造 WebSocket authenticateApiKey 报文。 */
    public String buildWsAuthMessage(String challenge, long timestampMs) {
        long ts = timestampMs > 0 ? timestampMs : nowMs();
        return "{\"op\":\"authenticateApiKey\",\"id\":\"auth\",\"apiKey\":"
                + jsonString(apiKey)
                + ",\"timestamp\":"
                + ts
                + ",\"signature\":"
                + jsonString(signWebSocket(challenge, ts))
                + "}";
    }

    /** 与服务器同步时钟，避免本地时间漂移导致签名过期。 */
    public String syncServerTime() throws IOException, InterruptedException {
        String raw = getServerTime();
        Matcher m = SERVER_TIME_PATTERN.matcher(raw);
        if (m.find()) {
            long serverTime = Long.parseLong(m.group(1));
            clockOffsetMs.set(serverTime - System.currentTimeMillis());
        }
        return raw;
    }

    /** 统一底层请求入口（返回原始 JSON 文本，交由 Jackson/Gson 按 long 安全解析）。 */
    public String request(
            String method,
            String path,
            Map<String, String> params,
            String rawJsonBody,
            boolean signed,
            boolean scoped)
            throws IOException, InterruptedException {
        List<Map.Entry<String, String>> query = new ArrayList<>();
        if (scoped && !productLine.isBlank()) {
            query.add(Map.entry("productLine", productLine));
        }
        if (params != null) {
            for (Map.Entry<String, String> e : params.entrySet()) {
                if (e.getValue() != null && !e.getValue().isEmpty()) {
                    query.add(Map.entry(e.getKey(), e.getValue()));
                }
            }
        }

        byte[] bodyBytes =
                rawJsonBody == null ? new byte[0] : rawJsonBody.getBytes(StandardCharsets.UTF_8);

        if (signed) {
            query.add(Map.entry("timestamp", Long.toString(nowMs())));
            query.add(Map.entry("recvWindow", Long.toString(recvWindowMs)));
            query.add(Map.entry("signature", signRest(method, path, query, bodyBytes)));
        }

        StringBuilder qs = new StringBuilder();
        for (Map.Entry<String, String> e : query) {
            if (qs.length() > 0) qs.append('&');
            qs.append(URLEncoder.encode(e.getKey(), StandardCharsets.UTF_8))
                    .append('=')
                    .append(URLEncoder.encode(e.getValue(), StandardCharsets.UTF_8));
        }

        String fullUrl = baseUrl + path + (qs.length() > 0 ? "?" + qs : "");
        HttpRequest.Builder req =
                HttpRequest.newBuilder(URI.create(fullUrl)).timeout(timeout);
        if (rawJsonBody != null) {
            req.header("Content-Type", "application/json");
            req.method(method.toUpperCase(Locale.ROOT), HttpRequest.BodyPublishers.ofByteArray(bodyBytes));
        } else {
            req.method(method.toUpperCase(Locale.ROOT), HttpRequest.BodyPublishers.noBody());
        }
        if (signed) {
            req.header("X-API-Key", apiKey);
        }

        HttpResponse<String> resp = http.send(req.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
            String body = resp.body();
            String code = extract(CODE_PATTERN, body);
            String group = extract(GROUP_PATTERN, body);
            int retryAfter = parseRetryAfter(resp, body);
            throw new ApiException(resp.statusCode(), code, group, retryAfter, body);
        }
        return resp.body();
    }

    // ==================== 1. 公共行情与配置（无需签名） ====================

    public String getServerTime() throws IOException, InterruptedException {
        return request("GET", "/api/v1/time", null, null, false, false);
    }

    public String getInstruments() throws IOException, InterruptedException {
        return request("GET", "/api/v1/instruments/list", null, null, false, true);
    }

    public String getAssetScales() throws IOException, InterruptedException {
        return request("GET", "/api/v1/instruments/asset-scales", null, null, false, false);
    }

    public String getOrderBook(String instrumentId, int depth) throws IOException, InterruptedException {
        return request(
                "GET",
                "/api/v1/trading/market/orderbook",
                Map.of("instrumentId", instrumentId, "depth", Integer.toString(depth)),
                null,
                false,
                true);
    }

    // ==================== 2. 账户、持仓与强平（READ 权限） ====================

    public String getBalances() throws IOException, InterruptedException {
        return request("GET", "/api/v1/accounts/balances", null, null, true, true);
    }

    public String getPositions() throws IOException, InterruptedException {
        return request("GET", "/api/v1/accounts/positions", null, null, true, true);
    }

    public String getLiquidations(int limit) throws IOException, InterruptedException {
        return request("GET", "/api/v1/liquidations/orders", Map.of("limit", Integer.toString(limit)), null, true, true);
    }

    // ==================== 3. 交易委托与仓位（READ / TRADE 权限） ====================

    public String getOpenOrders(String instrumentId, int limit) throws IOException, InterruptedException {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("limit", Integer.toString(limit));
        if (instrumentId != null && !instrumentId.isBlank()) params.put("instrumentId", instrumentId);
        return request("GET", "/api/v1/trading/orders/open", params, null, true, true);
    }

    public String getOrderByClientOrderId(String clientOrderId) throws IOException, InterruptedException {
        return request(
                "GET",
                "/api/v1/trading/orders/by-client-order-id",
                Map.of("clientOrderId", clientOrderId),
                null,
                true,
                true);
    }

    public String getCommandReceipt(String commandId) throws IOException, InterruptedException {
        return request(
                "GET",
                "/api/v1/trading/orders/commands/" + URLEncoder.encode(commandId, StandardCharsets.UTF_8),
                null,
                null,
                true,
                true);
    }

    /** 下单（无需传入 userId；takeProfitPriceTicks / stopLossPriceTicks 传 0 表示不附加）。 */
    public String placeOrder(
            String clientOrderId,
            String instrumentId,
            String side,
            String orderType,
            String timeInForce,
            long priceTicks,
            long quantitySteps,
            String marginMode,
            String positionSide,
            boolean reduceOnly,
            boolean postOnly,
            long takeProfitPriceTicks,
            long stopLossPriceTicks,
            String tpSlPriceSource)
            throws IOException, InterruptedException {
        String body =
                "{"
                        + "\"clientOrderId\":" + jsonString(clientOrderId) + ","
                        + "\"instrumentId\":" + jsonString(instrumentId) + ","
                        + "\"side\":" + jsonString(side) + ","
                        + "\"orderType\":" + jsonString(orderType) + ","
                        + "\"timeInForce\":" + jsonString(timeInForce) + ","
                        + "\"priceTicks\":" + priceTicks + ","
                        + "\"quantitySteps\":" + quantitySteps + ","
                        + "\"marginMode\":" + jsonString(marginMode == null ? "CROSS" : marginMode) + ","
                        + "\"positionSide\":" + jsonString(positionSide == null ? "NET" : positionSide) + ","
                        + "\"reduceOnly\":" + reduceOnly + ","
                        + "\"postOnly\":" + postOnly + ","
                        + "\"takeProfitPriceTicks\":" + takeProfitPriceTicks + ","
                        + "\"stopLossPriceTicks\":" + stopLossPriceTicks + ","
                        + "\"tpSlPriceSource\":" + jsonString(tpSlPriceSource == null ? "MARK" : tpSlPriceSource)
                        + "}";
        return request("POST", "/api/v1/trading/orders", null, body, true, true);
    }

    public String cancelOrder(long orderId) throws IOException, InterruptedException {
        return request("POST", "/api/v1/trading/orders/cancel", null, "{\"orderId\":" + orderId + "}", true, true);
    }

    public String closePosition(
            String instrumentId, String clientOrderId, String marginMode, String positionSide)
            throws IOException, InterruptedException {
        String body =
                "{"
                        + "\"instrumentId\":" + jsonString(instrumentId) + ","
                        + "\"clientOrderId\":" + jsonString(clientOrderId) + ","
                        + "\"marginMode\":" + jsonString(marginMode == null ? "CROSS" : marginMode) + ","
                        + "\"positionSide\":" + jsonString(positionSide == null ? "NET" : positionSide)
                        + "}";
        return request("POST", "/api/v1/trading/orders/close-position", null, body, true, true);
    }

    // ==================== 4. 未成交委托 TP/SL 绑定与多档条件单 ====================

    public String getOrderBrackets(String instrumentId) throws IOException, InterruptedException {
        Map<String, String> params =
                (instrumentId == null || instrumentId.isBlank()) ? Map.of() : Map.of("instrumentId", instrumentId);
        return request("GET", "/api/v1/trading/orders/brackets", params, null, true, true);
    }

    public String upsertOrderBracket(
            long orderId, long takeProfitPriceTicks, long stopLossPriceTicks, String tpSlPriceSource)
            throws IOException, InterruptedException {
        String body =
                "{"
                        + "\"takeProfitPriceTicks\":" + takeProfitPriceTicks + ","
                        + "\"stopLossPriceTicks\":" + stopLossPriceTicks + ","
                        + "\"tpSlPriceSource\":" + jsonString(tpSlPriceSource == null ? "MARK" : tpSlPriceSource)
                        + "}";
        return request("PUT", "/api/v1/trading/orders/" + orderId + "/bracket", null, body, true, true);
    }

    public String deleteOrderBracket(long orderId) throws IOException, InterruptedException {
        return request("DELETE", "/api/v1/trading/orders/" + orderId + "/bracket", null, null, true, true);
    }

    public String getOpenTriggerOrders(String instrumentId, int limit) throws IOException, InterruptedException {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("limit", Integer.toString(limit));
        if (instrumentId != null && !instrumentId.isBlank()) params.put("instrumentId", instrumentId);
        return request("GET", "/api/v1/trading/trigger-orders/open", params, null, true, true);
    }

    /** 传入符合 BatchPlaceTriggerOrderRequest 结构的原始 JSON 字符串，避免二次序列化。 */
    public String placeTriggerOrderBatchRaw(String rawJsonBody) throws IOException, InterruptedException {
        return request("POST", "/api/v1/trading/trigger-orders/batch", null, rawJsonBody, true, true);
    }

    // ==================== 5. 网格机器人自动化策略 ====================

    public String createGridRaw(String rawJsonBody, long currentPriceTicks)
            throws IOException, InterruptedException {
        return request(
                "POST",
                "/api/v1/trading/grid/create",
                Map.of("currentPriceTicks", Long.toString(currentPriceTicks)),
                rawJsonBody,
                true,
                true);
    }

    public String listGrids() throws IOException, InterruptedException {
        return request("GET", "/api/v1/trading/grid/list", null, null, true, true);
    }

    public String pauseGrid(long strategyId) throws IOException, InterruptedException {
        return request("POST", "/api/v1/trading/grid/" + strategyId + "/pause", null, null, true, true);
    }

    public String resumeGrid(long strategyId, long currentPriceTicks)
            throws IOException, InterruptedException {
        return request(
                "POST",
                "/api/v1/trading/grid/" + strategyId + "/resume",
                Map.of("currentPriceTicks", Long.toString(currentPriceTicks)),
                null,
                true,
                true);
    }

    public String stopGrid(long strategyId) throws IOException, InterruptedException {
        return request("POST", "/api/v1/trading/grid/" + strategyId + "/stop", null, null, true, true);
    }

    public String deleteGrid(long strategyId) throws IOException, InterruptedException {
        return request("DELETE", "/api/v1/trading/grid/" + strategyId, null, null, true, true);
    }

    // ==================== 密码学与工具函数 ====================

    private String hmacSha256Hex(String message) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(apiSecretBytes, "HmacSHA256"));
            return toHex(mac.doFinal(message.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("HMAC-SHA256 unavailable", ex);
        }
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            return toHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >>> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }

    private static String jsonString(String value) {
        StringBuilder sb = new StringBuilder(value.length() + 2).append('"');
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            switch (ch) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> sb.append(ch);
            }
        }
        return sb.append('"').toString();
    }

    private static String extract(Pattern pattern, String text) {
        Matcher m = pattern.matcher(text);
        return m.find() ? m.group(1) : "";
    }

    private static int parseRetryAfter(HttpResponse<String> resp, String body) {
        Matcher m = RETRY_PATTERN.matcher(body);
        if (m.find()) return Integer.parseInt(m.group(1));
        return resp.headers()
                .firstValue("Retry-After")
                .map(String::trim)
                .filter(s -> s.matches("\\d+"))
                .map(Integer::parseInt)
                .orElse(0);
    }

    public static void main(String[] args) throws Exception {
        String baseUrl = System.getenv("API_BASE_URL");
        String apiKey = System.getenv("API_KEY");
        String apiSecret = System.getenv("API_SECRET");
        String productLine = System.getenv("PRODUCT_LINE");
        if (baseUrl == null || apiKey == null || apiSecret == null) {
            System.err.println("请先设置环境变量 API_BASE_URL、API_KEY 与 API_SECRET");
            System.exit(1);
        }
        SurprisingClient client = new SurprisingClient(baseUrl, apiKey, apiSecret, productLine);
        client.syncServerTime();
        System.out.println("Balances: " + client.getBalances());
        System.out.println("Open Orders: " + client.getOpenOrders("", 100));
    }
}
