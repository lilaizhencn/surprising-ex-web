"""
Surprising Open Platform — Python (3.10+) 完整客户端（零第三方依赖）

核心注意事项（生产必读）：
1. 鉴权隔离：私有请求仅携带 X-API-Key，切勿同时携带 Authorization: Bearer。
   所有交易与查询接口均无需传入 userId（网关按 API Key 所属主/子账号自动绑定；传错会返回 403）。
2. int64 精度保护：Python int 原生支持任意精度，安全无精度丢失；切勿将金额或价格档位转为 float 计算。
3. 价格与数量单位：priceTicks 与 quantitySteps 均为整数，请先调用 get_instruments() 与
   get_asset_scales() 获取合约步长，严禁假设所有币种均为 8 位小数。
4. 幂等与重试：下单/撤单若遇超时或 5xx，切勿盲目重发！应使用相同的 clientOrderId
   调用 get_order_by_client_order_id() 或 get_command_receipt() 核实最终状态。
5. 频控与防刷冷却：单产品线最多 20 笔未成交挂单（reduceOnly 豁免）。若捕获到
   SurprisingApiError 且 is_trading_cooldown() 为 True，请等待 retry_after_seconds 后再重试。
6. IP 白名单：拥有 TRADE / WITHDRAW 权限的 API Key 必须配置非空 IP/CIDR 白名单。
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any


class SurprisingApiError(RuntimeError):
    """统一 API 异常，保留 HTTP 状态码、错误码、限流分组与 Retry-After 退避秒数。"""

    def __init__(
        self,
        status: int,
        code: str = "",
        group: str = "",
        retry_after_seconds: int | None = None,
        body: str = "",
    ) -> None:
        self.status = status
        self.code = code
        self.group = group
        self.retry_after_seconds = retry_after_seconds
        self.body = body
        detail = f"HTTP {status}"
        if code:
            detail += f" [{code}]"
        if group:
            detail += f" ({group})"
        if retry_after_seconds is not None:
            detail += f" retryAfter={retry_after_seconds}s"
        super().__init__(f"{detail}: {body}")

    def is_trading_cooldown(self) -> bool:
        """是否已触发自动交易冷却（冷却期间仅拦截交易写操作，读接口不受影响）。"""
        return self.status == 429 and self.group == "TRADING_COOLDOWN"


class SurprisingClient:
    """Surprising 开放平台 REST + WebSocket 鉴权统一客户端。"""

    def __init__(
        self,
        base_url: str,
        api_key: str,
        api_secret: str,
        product_line: str = "LINEAR_PERPETUAL",
        recv_window: int = 5000,
        timeout_sec: float = 10.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        # 保留原始 UTF-8 Secret 字节，切勿做 Base64 解码
        self._secret_bytes = api_secret.encode("utf-8")
        self.product_line = product_line
        self.recv_window = recv_window
        self.timeout_sec = timeout_sec
        self.clock_offset_ms = 0

    def now_ms(self) -> int:
        """返回与服务器时钟校准后的毫秒时间戳。"""
        return int(time.time() * 1000) + self.clock_offset_ms

    @staticmethod
    def _canonical_query(params: list[tuple[str, str]]) -> str:
        """按参数名 ASCII/UTF-8 字典序排序，并用 application/x-www-form-urlencoded 编码（空格转 +）。"""
        filtered = [(k, v) for k, v in params if k != "signature"]
        filtered.sort(key=lambda pair: pair[0])
        return "&".join(
            f"{urllib.parse.quote_plus(k)}={urllib.parse.quote_plus(v)}"
            for k, v in filtered
        )

    def sign_rest(
        self, method: str, path: str, params: list[tuple[str, str]], body_bytes: bytes = b""
    ) -> str:
        """计算原生 REST HMAC-SHA256 签名（小写 Hex）。"""
        canonical_q = self._canonical_query(params)
        body_hash = hashlib.sha256(body_bytes).hexdigest()
        canonical = f"{method.upper()}\n{path}\n{canonical_q}\n{body_hash}"
        return hmac.new(self._secret_bytes, canonical.encode("utf-8"), hashlib.sha256).hexdigest()

    def sign_websocket(self, challenge: str, timestamp_ms: int) -> str:
        """计算 WebSocket Challenge-Response 签名。"""
        canonical = f"WS\n/ws/v1\n{challenge}\n{self.api_key}\n{timestamp_ms}"
        return hmac.new(self._secret_bytes, canonical.encode("utf-8"), hashlib.sha256).hexdigest()

    def build_ws_auth_message(self, challenge: str, timestamp_ms: int | None = None) -> str:
        """构造 WebSocket authenticateApiKey 报文（配合 websockets / aiohttp 等库直接发送）。"""
        ts = self.now_ms() if timestamp_ms is None else timestamp_ms
        return json.dumps(
            {
                "op": "authenticateApiKey",
                "id": "auth",
                "apiKey": self.api_key,
                "timestamp": ts,
                "signature": self.sign_websocket(challenge, ts),
            },
            separators=(",", ":"),
        )

    def sync_server_time(self) -> dict[str, Any]:
        """与服务器同步时钟，避免本地时钟偏差导致签名过期。"""
        data = self.get_server_time()
        server_time = data.get("serverTime")
        if isinstance(server_time, int):
            self.clock_offset_ms = server_time - int(time.time() * 1000)
        return data

    def request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        body: Any = None,
        signed: bool = True,
        scoped: bool = True,
    ) -> Any:
        """底层统一请求入口：精确哈希最终发送的 UTF-8 JSON 字节流，不二次序列化。"""
        query_items: list[tuple[str, str]] = []
        if scoped and self.product_line:
            query_items.append(("productLine", self.product_line))
        if params:
            for key, val in params.items():
                if val is not None and val != "":
                    query_items.append((key, str(val)))

        body_bytes = b""
        headers: dict[str, str] = {}
        if body is not None:
            body_bytes = json.dumps(body, separators=(",", ":")).encode("utf-8")
            headers["Content-Type"] = "application/json"

        if signed:
            query_items.append(("timestamp", str(self.now_ms())))
            query_items.append(("recvWindow", str(self.recv_window)))
            signature = self.sign_rest(method, path, query_items, body_bytes)
            query_items.append(("signature", signature))
            headers["X-API-Key"] = self.api_key

        qs = "&".join(
            f"{urllib.parse.quote_plus(k)}={urllib.parse.quote_plus(v)}"
            for k, v in query_items
        )
        url = f"{self.base_url}{path}" + (f"?{qs}" if qs else "")
        req = urllib.request.Request(
            url,
            data=body_bytes if body is not None else None,
            headers=headers,
            method=method.upper(),
        )

        try:
            with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8", errors="replace")
            code, group = "", ""
            retry_after: int | None = None
            retry_hdr = err.headers.get("Retry-After")
            if retry_hdr and retry_hdr.strip().isdigit():
                retry_after = int(retry_hdr.strip())
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, dict):
                    code = str(parsed.get("code") or "")
                    group = str(parsed.get("group") or "")
                    if isinstance(parsed.get("retryAfterSeconds"), int):
                        retry_after = parsed["retryAfterSeconds"]
            except ValueError:
                pass
            raise SurprisingApiError(
                status=err.code,
                code=code,
                group=group,
                retry_after_seconds=retry_after,
                body=raw,
            ) from None

    # ==================== 1. 公共行情与配置（无需签名） ====================

    def get_server_time(self) -> dict[str, Any]:
        """获取服务器毫秒时间戳。"""
        return self.request("GET", "/api/v1/time", signed=False, scoped=False)

    def get_instruments(self) -> Any:
        """获取当前产品线合约目录与价格/数量步长精度。"""
        return self.request("GET", "/api/v1/instruments/list", signed=False, scoped=True)

    def get_asset_scales(self) -> Any:
        """获取全平台币种最小精度配置。"""
        return self.request("GET", "/api/v1/instruments/asset-scales", signed=False, scoped=False)

    def get_order_book(self, instrument_id: str, depth: int = 30) -> Any:
        """获取 L2 深度盘口快照。"""
        return self.request(
            "GET",
            "/api/v1/trading/market/orderbook",
            signed=False,
            scoped=True,
            params={"instrumentId": instrument_id, "depth": depth},
        )

    # ==================== 2. 账户、持仓与强平（READ 权限） ====================

    def get_balances(self) -> Any:
        """查询当前 API Key 所属主/子账号余额。"""
        return self.request("GET", "/api/v1/accounts/balances")

    def get_positions(self) -> Any:
        """查询当前持仓明细（衍生品）。"""
        return self.request("GET", "/api/v1/accounts/positions")

    def get_liquidations(self, limit: int = 50) -> Any:
        """查询风控强平记录（区分系统强平与主动止盈止损）。"""
        return self.request("GET", "/api/v1/liquidations/orders", params={"limit": limit})

    # ==================== 3. 交易委托与仓位（READ / TRADE 权限） ====================

    def get_open_orders(self, instrument_id: str = "", limit: int = 100) -> Any:
        """查询当前未成交委托。"""
        return self.request(
            "GET",
            "/api/v1/trading/orders/open",
            params={"instrumentId": instrument_id, "limit": limit},
        )

    def get_order_by_client_order_id(self, client_order_id: str) -> Any:
        """按 clientOrderId 查询订单（超时/5xx 后的幂等对账必用）。"""
        return self.request(
            "GET",
            "/api/v1/trading/orders/by-client-order-id",
            params={"clientOrderId": client_order_id},
        )

    def get_command_receipt(self, command_id: str) -> Any:
        """查询异步指令权威回执。"""
        return self.request(
            "GET", f"/api/v1/trading/orders/commands/{urllib.parse.quote(command_id, safe='')}"
        )

    def place_order(self, order: dict[str, Any]) -> Any:
        """下单（无需传入 userId；支持附带开仓止盈止损）。"""
        payload = {
            "marginMode": "CROSS",
            "positionSide": "NET",
            "reduceOnly": False,
            "postOnly": False,
            "takeProfitPriceTicks": 0,
            "stopLossPriceTicks": 0,
            "tpSlPriceSource": "MARK",
            **order,
        }
        return self.request("POST", "/api/v1/trading/orders", body=payload)

    def cancel_order(self, order_id: int) -> Any:
        """撤销单笔未成交委托。"""
        return self.request("POST", "/api/v1/trading/orders/cancel", body={"orderId": order_id})

    def close_position(
        self,
        instrument_id: str,
        client_order_id: str,
        margin_mode: str = "CROSS",
        position_side: str = "NET",
    ) -> Any:
        """市价全平指定持仓（自动先撤冲突的 reduceOnly 挂单并清空该仓位 TP/SL）。"""
        return self.request(
            "POST",
            "/api/v1/trading/orders/close-position",
            body={
                "instrumentId": instrument_id,
                "clientOrderId": client_order_id,
                "marginMode": margin_mode,
                "positionSide": position_side,
            },
        )

    # ==================== 4. 未成交委托 TP/SL 绑定与多档条件单 ====================

    def get_order_brackets(self, instrument_id: str = "") -> Any:
        """查询未成交委托绑定的止盈止损。"""
        return self.request(
            "GET", "/api/v1/trading/orders/brackets", params={"instrumentId": instrument_id}
        )

    def upsert_order_bracket(
        self,
        order_id: int,
        take_profit_price_ticks: int,
        stop_loss_price_ticks: int,
        tp_sl_price_source: str = "MARK",
    ) -> Any:
        """新增或修改未成交委托绑定的止盈止损（传 0 表示取消对应方向）。"""
        return self.request(
            "PUT",
            f"/api/v1/trading/orders/{order_id}/bracket",
            body={
                "takeProfitPriceTicks": take_profit_price_ticks,
                "stopLossPriceTicks": stop_loss_price_ticks,
                "tpSlPriceSource": tp_sl_price_source,
            },
        )

    def delete_order_bracket(self, order_id: int) -> Any:
        """移除未成交委托绑定的止盈止损。"""
        return self.request("DELETE", f"/api/v1/trading/orders/{order_id}/bracket")

    def get_open_trigger_orders(self, instrument_id: str = "", limit: int = 100) -> Any:
        """查询待触发条件单（含多档止盈止损 / OCO）。"""
        return self.request(
            "GET",
            "/api/v1/trading/trigger-orders/open",
            params={"instrumentId": instrument_id, "limit": limit},
        )

    def place_trigger_order_batch(
        self, orders: list[dict[str, Any]], atomic: bool = False
    ) -> Any:
        """批量创建多档止盈止损或原子 OCO 条件单（单边上限 5 档，总张数不得超过持仓）。"""
        return self.request(
            "POST",
            "/api/v1/trading/trigger-orders/batch",
            body={"orders": orders, "atomic": atomic},
        )

    # ==================== 5. 网格机器人自动化策略 ====================

    def create_grid(self, req: dict[str, Any], current_price_ticks: int = 0) -> Any:
        """创建并启动网格策略。"""
        return self.request(
            "POST",
            "/api/v1/trading/grid/create",
            params={"currentPriceTicks": current_price_ticks},
            body={"productLine": self.product_line, **req},
        )

    def list_grids(self) -> Any:
        """查询网格策略列表。"""
        return self.request("GET", "/api/v1/trading/grid/list")

    def pause_grid(self, strategy_id: int) -> Any:
        """暂停运行中的网格策略并撤回网格挂单。"""
        return self.request("POST", f"/api/v1/trading/grid/{strategy_id}/pause")

    def resume_grid(self, strategy_id: int, current_price_ticks: int = 0) -> Any:
        """按最新市价恢复已暂停的网格策略。"""
        return self.request(
            "POST",
            f"/api/v1/trading/grid/{strategy_id}/resume",
            params={"currentPriceTicks": current_price_ticks},
        )

    def stop_grid(self, strategy_id: int) -> Any:
        """停止网格策略并撤销全部挂单。"""
        return self.request("POST", f"/api/v1/trading/grid/{strategy_id}/stop")

    def delete_grid(self, strategy_id: int) -> Any:
        """删除已停止的网格策略记录。"""
        return self.request("DELETE", f"/api/v1/trading/grid/{strategy_id}")


if __name__ == "__main__":
    base_url = os.environ.get("API_BASE_URL", "")
    api_key = os.environ.get("API_KEY", "")
    api_secret = os.environ.get("API_SECRET", "")
    product_line = os.environ.get("PRODUCT_LINE", "LINEAR_PERPETUAL")
    if not (base_url and api_key and api_secret):
        raise SystemExit("请先设置环境变量 API_BASE_URL、API_KEY 与 API_SECRET")

    client = SurprisingClient(base_url, api_key, api_secret, product_line=product_line)
    client.sync_server_time()
    print("Balances:", json.dumps(client.get_balances(), ensure_ascii=False))
    print("Open Orders:", json.dumps(client.get_open_orders(), ensure_ascii=False))
