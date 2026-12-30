const TX_EXPLORERS: Readonly<Record<string, string>> = {
  ETH: "https://etherscan.io/tx/{tx}",
  ETHEREUM: "https://etherscan.io/tx/{tx}",
  ERC20: "https://etherscan.io/tx/{tx}",
  SEPOLIA: "https://sepolia.etherscan.io/tx/{tx}",
  ETHSEPOLIA: "https://sepolia.etherscan.io/tx/{tx}",
  BSC: "https://bscscan.com/tx/{tx}",
  BNB: "https://bscscan.com/tx/{tx}",
  BEP20: "https://bscscan.com/tx/{tx}",
  BNBSMARTCHAIN: "https://bscscan.com/tx/{tx}",
  POLYGON: "https://polygonscan.com/tx/{tx}",
  MATIC: "https://polygonscan.com/tx/{tx}",
  POL: "https://polygonscan.com/tx/{tx}",
  ARB: "https://arbiscan.io/tx/{tx}",
  ARBITRUM: "https://arbiscan.io/tx/{tx}",
  ARBITRUMONE: "https://arbiscan.io/tx/{tx}",
  ARB1: "https://arbiscan.io/tx/{tx}",
  OP: "https://optimistic.etherscan.io/tx/{tx}",
  OPTIMISM: "https://optimistic.etherscan.io/tx/{tx}",
  BASE: "https://basescan.org/tx/{tx}",
  AVAX: "https://snowtrace.io/tx/{tx}",
  AVAXC: "https://snowtrace.io/tx/{tx}",
  AVALANCHE: "https://snowtrace.io/tx/{tx}",
  TRON: "https://tronscan.org/#/transaction/{tx}",
  TRC20: "https://tronscan.org/#/transaction/{tx}",
  TRX: "https://tronscan.org/#/transaction/{tx}",
  SHASTA: "https://shasta.tronscan.org/#/transaction/{tx}",
  TRONSHASTA: "https://shasta.tronscan.org/#/transaction/{tx}",
  NILE: "https://nile.tronscan.org/#/transaction/{tx}",
  TRONNILE: "https://nile.tronscan.org/#/transaction/{tx}",
  SOL: "https://solscan.io/tx/{tx}",
  SOLANA: "https://solscan.io/tx/{tx}",
  BTC: "https://mempool.space/tx/{tx}",
  BITCOIN: "https://mempool.space/tx/{tx}",
  BTCTESTNET: "https://mempool.space/testnet/tx/{tx}",
  LTC: "https://blockchair.com/litecoin/transaction/{tx}",
  LITECOIN: "https://blockchair.com/litecoin/transaction/{tx}",
  DOGE: "https://blockchair.com/dogecoin/transaction/{tx}",
  DOGECOIN: "https://blockchair.com/dogecoin/transaction/{tx}",
  BCH: "https://blockchair.com/bitcoin-cash/transaction/{tx}",
  BITCOINCASH: "https://blockchair.com/bitcoin-cash/transaction/{tx}",
  XRP: "https://xrpscan.com/tx/{tx}",
  RIPPLE: "https://xrpscan.com/tx/{tx}",
  APT: "https://explorer.aptoslabs.com/txn/{tx}?network=mainnet",
  APTOS: "https://explorer.aptoslabs.com/txn/{tx}?network=mainnet",
  SUI: "https://suiscan.xyz/mainnet/tx/{tx}",
  TON: "https://tonviewer.com/transaction/{tx}",
  ATOM: "https://www.mintscan.io/cosmos/tx/{tx}",
  COSMOS: "https://www.mintscan.io/cosmos/tx/{tx}",
  XLM: "https://stellar.expert/explorer/public/tx/{tx}",
  STELLAR: "https://stellar.expert/explorer/public/tx/{tx}",
  NEAR: "https://nearblocks.io/txns/{tx}",
  ADA: "https://cardanoscan.io/transaction/{tx}",
  CARDANO: "https://cardanoscan.io/transaction/{tx}",
  DOT: "https://polkadot.subscan.io/extrinsic/{tx}",
  POLKADOT: "https://polkadot.subscan.io/extrinsic/{tx}",
  LINEA: "https://lineascan.build/tx/{tx}",
  ZKSYNC: "https://explorer.zksync.io/tx/{tx}",
  ZKSYNCERA: "https://explorer.zksync.io/tx/{tx}",
  SCROLL: "https://scrollscan.com/tx/{tx}",
  MANTLE: "https://mantlescan.xyz/tx/{tx}",
  MNT: "https://mantlescan.xyz/tx/{tx}",
  FTM: "https://ftmscan.com/tx/{tx}",
  FANTOM: "https://ftmscan.com/tx/{tx}",
  XMR: "https://xmrchain.net/tx/{tx}",
  MONERO: "https://xmrchain.net/tx/{tx}",
  FIL: "https://filfox.info/en/message/{tx}",
  FILECOIN: "https://filfox.info/en/message/{tx}",
  HBAR: "https://hashscan.io/mainnet/transaction/{tx}",
  HEDERA: "https://hashscan.io/mainnet/transaction/{tx}",
  ALGO: "https://allo.info/tx/{tx}",
  ALGORAND: "https://allo.info/tx/{tx}",
  EOS: "https://bloks.io/transaction/{tx}",
}

const ADDRESS_EXPLORERS: Readonly<Record<string, string>> = {
  ETH: "https://etherscan.io/address/{addr}",
  ETHEREUM: "https://etherscan.io/address/{addr}",
  ERC20: "https://etherscan.io/address/{addr}",
  SEPOLIA: "https://sepolia.etherscan.io/address/{addr}",
  ETHSEPOLIA: "https://sepolia.etherscan.io/address/{addr}",
  BSC: "https://bscscan.com/address/{addr}",
  BNB: "https://bscscan.com/address/{addr}",
  BEP20: "https://bscscan.com/address/{addr}",
  BNBSMARTCHAIN: "https://bscscan.com/address/{addr}",
  POLYGON: "https://polygonscan.com/address/{addr}",
  MATIC: "https://polygonscan.com/address/{addr}",
  POL: "https://polygonscan.com/address/{addr}",
  ARB: "https://arbiscan.io/address/{addr}",
  ARBITRUM: "https://arbiscan.io/address/{addr}",
  ARBITRUMONE: "https://arbiscan.io/address/{addr}",
  ARB1: "https://arbiscan.io/address/{addr}",
  OP: "https://optimistic.etherscan.io/address/{addr}",
  OPTIMISM: "https://optimistic.etherscan.io/address/{addr}",
  BASE: "https://basescan.org/address/{addr}",
  AVAX: "https://snowtrace.io/address/{addr}",
  AVAXC: "https://snowtrace.io/address/{addr}",
  AVALANCHE: "https://snowtrace.io/address/{addr}",
  TRON: "https://tronscan.org/#/address/{addr}",
  TRC20: "https://tronscan.org/#/address/{addr}",
  TRX: "https://tronscan.org/#/address/{addr}",
  SHASTA: "https://shasta.tronscan.org/#/address/{addr}",
  TRONSHASTA: "https://shasta.tronscan.org/#/address/{addr}",
  NILE: "https://nile.tronscan.org/#/address/{addr}",
  TRONNILE: "https://nile.tronscan.org/#/address/{addr}",
  SOL: "https://solscan.io/account/{addr}",
  SOLANA: "https://solscan.io/account/{addr}",
  BTC: "https://mempool.space/address/{addr}",
  BITCOIN: "https://mempool.space/address/{addr}",
  BTCTESTNET: "https://mempool.space/testnet/address/{addr}",
  LTC: "https://blockchair.com/litecoin/address/{addr}",
  LITECOIN: "https://blockchair.com/litecoin/address/{addr}",
  DOGE: "https://blockchair.com/dogecoin/address/{addr}",
  DOGECOIN: "https://blockchair.com/dogecoin/address/{addr}",
  BCH: "https://blockchair.com/bitcoin-cash/address/{addr}",
  BITCOINCASH: "https://blockchair.com/bitcoin-cash/address/{addr}",
  XRP: "https://xrpscan.com/account/{addr}",
  RIPPLE: "https://xrpscan.com/account/{addr}",
  APT: "https://explorer.aptoslabs.com/account/{addr}?network=mainnet",
  APTOS: "https://explorer.aptoslabs.com/account/{addr}?network=mainnet",
  SUI: "https://suiscan.xyz/mainnet/account/{addr}",
  TON: "https://tonviewer.com/{addr}",
  ATOM: "https://www.mintscan.io/cosmos/address/{addr}",
  COSMOS: "https://www.mintscan.io/cosmos/address/{addr}",
  XLM: "https://stellar.expert/explorer/public/account/{addr}",
  STELLAR: "https://stellar.expert/explorer/public/account/{addr}",
  NEAR: "https://nearblocks.io/address/{addr}",
  ADA: "https://cardanoscan.io/address/{addr}",
  CARDANO: "https://cardanoscan.io/address/{addr}",
  DOT: "https://polkadot.subscan.io/account/{addr}",
  POLKADOT: "https://polkadot.subscan.io/account/{addr}",
  LINEA: "https://lineascan.build/address/{addr}",
  ZKSYNC: "https://explorer.zksync.io/address/{addr}",
  ZKSYNCERA: "https://explorer.zksync.io/address/{addr}",
  SCROLL: "https://scrollscan.com/address/{addr}",
  MANTLE: "https://mantlescan.xyz/address/{addr}",
  MNT: "https://mantlescan.xyz/address/{addr}",
  FTM: "https://ftmscan.com/address/{addr}",
  FANTOM: "https://ftmscan.com/address/{addr}",
  FIL: "https://filfox.info/en/address/{addr}",
  FILECOIN: "https://filfox.info/en/address/{addr}",
  HBAR: "https://hashscan.io/mainnet/account/{addr}",
  HEDERA: "https://hashscan.io/mainnet/account/{addr}",
  ALGO: "https://allo.info/account/{addr}",
  ALGORAND: "https://allo.info/account/{addr}",
  EOS: "https://bloks.io/account/{addr}",
}

function normalizeChainKey(chain: string): string {
  return chain
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
}

export function resolveExplorerTxUrl(
  chain: string | null | undefined,
  txHash: string | null | undefined,
  template?: string | null,
): string | null {
  const hash = txHash?.trim() ?? ""
  if (!hash) return null
  const encoded = encodeURIComponent(hash)
  const rawTemplate = template?.trim() ?? ""
  if (rawTemplate && /^https?:\/\//i.test(rawTemplate)) {
    if (/\{txHash\}|\{hash\}|\{tx\}|%s/i.test(rawTemplate)) {
      return rawTemplate.replace(/\{txHash\}|\{hash\}|\{tx\}|%s/gi, encoded)
    }
    return rawTemplate.endsWith("/") ? `${rawTemplate}${encoded}` : `${rawTemplate}/${encoded}`
  }
  const key = normalizeChainKey(chain ?? "")
  const builtIn = TX_EXPLORERS[key]
  return builtIn ? builtIn.replace("{tx}", encoded) : null
}

export function resolveExplorerAddressUrl(
  chain: string | null | undefined,
  address: string | null | undefined,
): string | null {
  const addr = address?.trim() ?? ""
  if (!addr) return null
  const key = normalizeChainKey(chain ?? "")
  const builtIn = ADDRESS_EXPLORERS[key]
  return builtIn ? builtIn.replace("{addr}", encodeURIComponent(addr)) : null
}
