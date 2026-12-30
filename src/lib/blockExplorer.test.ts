import { describe, expect, it } from "vitest"
import { resolveExplorerAddressUrl, resolveExplorerTxUrl } from "./blockExplorer"

describe("blockExplorer", () => {
  it("prefers backend explorerTxUrlTemplate when provided", () => {
    expect(resolveExplorerTxUrl("ETH", "0xabc123", "https://custom.scan/tx/{txHash}")).toBe(
      "https://custom.scan/tx/0xabc123",
    )
  })

  it("maps mainstream chains to official tx and address explorers", () => {
    expect(resolveExplorerTxUrl("TRC-20", "tx123")).toBe("https://tronscan.org/#/transaction/tx123")
    expect(resolveExplorerTxUrl("SOLANA", "5sig")).toBe("https://solscan.io/tx/5sig")
    expect(resolveExplorerTxUrl("BTC", "deadbeef")).toBe("https://mempool.space/tx/deadbeef")
    expect(resolveExplorerAddressUrl("ERC20", "0x1234")).toBe("https://etherscan.io/address/0x1234")
  })

  it("returns null for blank hash or unknown chain without template", () => {
    expect(resolveExplorerTxUrl("ETH", "")).toBeNull()
    expect(resolveExplorerTxUrl("UNKNOWN_CHAIN", "0xabc")).toBeNull()
  })
})
