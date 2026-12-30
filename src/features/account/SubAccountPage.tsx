import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronUp,
  Plus,
  Snowflake,
  Unlock,
  Wallet,
} from "lucide-react"
import { Fragment, useEffect, useState } from "react"
import {
  createSubAccount,
  loadSubAccounts,
  type SubAccountRecord,
  transferSubAccount,
} from "../../api/endpoints"
import { loadSubAccountAssets, updateSubAccountStatus } from "../../api/subAccountApi"
import type { ApiBalance } from "../../api/types"
import { DropdownSelect } from "../../components/ui/DropdownSelect"
import { Button, Field } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { operatingAccountCapabilities, useSession } from "../../state/session"
import { SubAccountAssetList } from "./SubAccountManagementControls"
import "./SubAccountPage.css"

function formatPermissionToken(token: string): {
  label: string
  tone: "trading" | "readonly" | "full"
} {
  const normalized = token.trim().toUpperCase()
  if (normalized === "READONLY" || normalized === "READ_ONLY") {
    return { label: t("Read Only"), tone: "readonly" }
  }
  if (normalized === "ALL" || normalized === "FULL") {
    return { label: t("Full Permissions"), tone: "full" }
  }
  if (normalized === "TRADE_SPOT") {
    return { label: t("Spot Trading"), tone: "trading" }
  }
  if (
    normalized === "TRADE_CONTRACT" ||
    normalized === "TRADE_DERIVATIVES" ||
    normalized === "TRADE_FUTURES"
  ) {
    return { label: t("Contract Trading"), tone: "trading" }
  }
  if (normalized === "TRADE_OPTION") {
    return { label: t("Options Trading"), tone: "trading" }
  }
  if (normalized === "TRADING") {
    return { label: t("Trading & Transfer"), tone: "trading" }
  }
  if (normalized === "TRANSFER") {
    return { label: t("Transfer"), tone: "trading" }
  }
  if (normalized === "WITHDRAW") {
    return { label: t("Withdraw"), tone: "full" }
  }
  return { label: t(normalized), tone: "trading" }
}

function formatPermissionsList(
  raw: string,
): Array<{ key: string; label: string; tone: "trading" | "readonly" | "full" }> {
  const tokens = raw
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (tokens.length === 0) return [{ key: "default", ...formatPermissionToken(raw) }]
  return tokens.map((token) => ({ key: token, ...formatPermissionToken(token) }))
}

function formatStatus(raw: string): { label: string; frozen: boolean } {
  const normalized = raw.trim().toUpperCase()
  if (normalized === "FROZEN") return { label: t("Frozen"), frozen: true }
  if (normalized === "ACTIVE") return { label: t("Active"), frozen: false }
  if (normalized === "SUSPENDED" || normalized === "DISABLED") {
    return { label: t("Disabled"), frozen: true }
  }
  return { label: t(raw), frozen: false }
}

function formatDateTimeSeconds(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value || "—"
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

const MAX_SUB_ACCOUNTS = 10

export function SubAccountPage() {
  const session = useSession()
  const capabilities = operatingAccountCapabilities(session)
  const [subAccounts, setSubAccounts] = useState<readonly SubAccountRecord[]>([])
  const [notice, setNotice] = useState<{ message: string; failed?: boolean } | null>(null)

  // 创建子账户表单
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [newAccountName, setNewAccountName] = useState("")
  const [newPermissions, setNewPermissions] = useState("TRADING")
  const [creating, setCreating] = useState(false)

  // 内部划转模态框
  const [showTransferModal, setShowTransferModal] = useState(false)
  const [selectedSubAccount, setSelectedSubAccount] = useState<SubAccountRecord | null>(null)
  const [transferDirection, setTransferDirection] = useState<"toSub" | "fromSub">("toSub")
  const [transferAsset, setTransferAsset] = useState("USDT")
  const [transferAmount, setTransferAmount] = useState("")
  const [transferring, setTransferring] = useState(false)

  // 展开的子账户资产 & 行操作状态
  const [expandedAssets, setExpandedAssets] = useState<Record<number, readonly ApiBalance[]>>({})
  const [busySubUserId, setBusySubUserId] = useState<number | null>(null)

  const reloadSubAccounts = async () => {
    if (!session || !capabilities.canManageSubAccounts) {
      setSubAccounts([])
      return
    }
    try {
      const list = await loadSubAccounts()
      setSubAccounts(list)
    } catch (err: unknown) {
      setNotice({
        message: err instanceof Error ? err.message : t("Failed to load sub accounts"),
        failed: true,
      })
    }
  }

  useEffect(() => {
    void reloadSubAccounts()
  }, [session?.user.userId, capabilities.canManageSubAccounts])

  const subAccountLimitReached = subAccounts.length >= MAX_SUB_ACCOUNTS

  const handleCreate = async () => {
    if (subAccountLimitReached) {
      setNotice({
        message: t("A main account can have at most 10 sub-accounts."),
        failed: true,
      })
      return
    }
    if (!newAccountName.trim()) {
      setNotice({ message: t("Please enter a sub account name"), failed: true })
      return
    }
    setCreating(true)
    try {
      await createSubAccount({
        subAccountName: newAccountName.trim(),
        permissions: newPermissions,
      })
      setNotice({ message: t("Sub account created successfully!"), failed: false })
      setShowCreateModal(false)
      setNewAccountName("")
      await reloadSubAccounts()
    } catch (err: unknown) {
      setNotice({
        message: err instanceof Error ? err.message : t("Failed to create sub account"),
        failed: true,
      })
    } finally {
      setCreating(false)
    }
  }

  const handleTransfer = async () => {
    if (!selectedSubAccount) {
      setNotice({ message: t("Please select a sub account"), failed: true })
      return
    }
    const amt = Number(transferAmount)
    if (!Number.isFinite(amt) || amt <= 0) {
      setNotice({ message: t("Please enter a valid transfer amount"), failed: true })
      return
    }
    setTransferring(true)
    try {
      const resp = await transferSubAccount({
        subUserId: selectedSubAccount.subUserId,
        fromParentToSub: transferDirection === "toSub",
        asset: transferAsset,
        amountUnits: transferAmount,
      })
      setNotice({
        message: `${t("Transfer successful! TxID")}: ${resp.transferId}`,
        failed: false,
      })
      setShowTransferModal(false)
      setTransferAmount("")
    } catch (err: unknown) {
      setNotice({
        message: err instanceof Error ? err.message : t("Transfer failed"),
        failed: true,
      })
    } finally {
      setTransferring(false)
    }
  }

  const openTransfer = (account: SubAccountRecord, direction: "toSub" | "fromSub" = "toSub") => {
    setSelectedSubAccount(account)
    setTransferDirection(direction)
    setShowTransferModal(true)
  }

  const toggleViewAssets = async (subUserId: number) => {
    if (expandedAssets[subUserId]) {
      setExpandedAssets((prev) => {
        const next = { ...prev }
        delete next[subUserId]
        return next
      })
      return
    }
    setBusySubUserId(subUserId)
    try {
      const balances = await loadSubAccountAssets(subUserId)
      setExpandedAssets((prev) => ({ ...prev, [subUserId]: balances }))
    } catch (err: unknown) {
      setNotice({
        message: err instanceof Error ? err.message : t("Unable to load sub-account assets."),
        failed: true,
      })
    } finally {
      setBusySubUserId(null)
    }
  }

  const handleToggleFreeze = async (account: SubAccountRecord) => {
    const isFrozen = account.status.toUpperCase() === "FROZEN"
    setBusySubUserId(account.subUserId)
    try {
      const updated = await updateSubAccountStatus(
        account.subUserId,
        isFrozen ? "ACTIVE" : "FROZEN",
      )
      setSubAccounts((current) =>
        current.map((row) => (row.subUserId === updated.subUserId ? { ...row, ...updated } : row)),
      )
      setNotice({
        message: isFrozen ? t("Sub-account unfrozen") : t("Sub-account frozen"),
        failed: false,
      })
    } catch (err: unknown) {
      setNotice({
        message: err instanceof Error ? err.message : t("Unable to update sub-account status."),
        failed: true,
      })
    } finally {
      setBusySubUserId(null)
    }
  }

  return (
    <div className="container sub-account-container">
      <div className="sub-page-head">
        <div className="sub-page-title-group">
          <h1>{t("Sub-Accounts")}</h1>
          {capabilities.canManageSubAccounts ? (
            <span className="sub-quota-pill mono">
              {subAccounts.length} / {MAX_SUB_ACCOUNTS}
            </span>
          ) : null}
        </div>
        {capabilities.canManageSubAccounts ? (
          <Button
            className="sub-gradient-btn"
            disabled={subAccountLimitReached}
            title={
              subAccountLimitReached
                ? t("A main account can have at most 10 sub-accounts.")
                : undefined
            }
            onClick={() => setShowCreateModal(true)}
          >
            <Plus size={15} aria-hidden="true" />
            {t("Create Sub-Account")}
          </Button>
        ) : null}
      </div>

      {!capabilities.canManageSubAccounts ? (
        <div className="sub-notice-banner notice-info">
          {t("Switch back to the Master Account to create or manage sub-accounts.")}
        </div>
      ) : null}

      {notice && (
        <div className={`sub-notice-banner ${notice.failed ? "notice-error" : "notice-success"}`}>
          {notice.message}
        </div>
      )}

      {capabilities.canManageSubAccounts ? (
        <div className="sub-account-card">
          <div className="sub-table-wrapper">
            <table className="sub-table">
              <thead>
                <tr>
                  <th>{t("Account Name")}</th>
                  <th>{t("Permissions")}</th>
                  <th>{t("Status")}</th>
                  <th>{t("Created At")}</th>
                  <th>{t("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {subAccounts.length > 0 ? (
                  subAccounts.map((account) => {
                    const perms = formatPermissionsList(account.permissions)
                    const status = formatStatus(account.status)
                    const assets = expandedAssets[account.subUserId]
                    const isBusy = busySubUserId === account.subUserId
                    return (
                      <Fragment key={account.id}>
                        <tr>
                          <td className="name-cell">{account.subAccountName}</td>
                          <td>
                            <div className="perm-badge-group">
                              {perms.map((perm) => (
                                <span
                                  key={perm.key}
                                  className={`perm-badge perm-badge-${perm.tone}`}
                                >
                                  {perm.label}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td>
                            <span
                              className={
                                status.frozen ? "status-badge-frozen" : "status-badge-active"
                              }
                            >
                              {status.label}
                            </span>
                          </td>
                          <td className="date-cell mono">
                            {formatDateTimeSeconds(account.createdAt)}
                          </td>
                          <td>
                            <div className="sub-row-actions">
                              <button
                                type="button"
                                className="sub-action-btn tone-in"
                                disabled={isBusy || status.frozen}
                                onClick={() => openTransfer(account, "toSub")}
                              >
                                <ArrowDownToLine size={13} aria-hidden="true" />
                                <span>{t("Transfer In")}</span>
                              </button>
                              <button
                                type="button"
                                className="sub-action-btn tone-out"
                                disabled={isBusy || status.frozen}
                                onClick={() => openTransfer(account, "fromSub")}
                              >
                                <ArrowUpFromLine size={13} aria-hidden="true" />
                                <span>{t("Transfer Out")}</span>
                              </button>
                              <button
                                type="button"
                                className={`sub-action-btn${assets ? " active" : ""}`}
                                disabled={isBusy}
                                onClick={() => void toggleViewAssets(account.subUserId)}
                              >
                                {assets ? (
                                  <ChevronUp size={13} aria-hidden="true" />
                                ) : (
                                  <Wallet size={13} aria-hidden="true" />
                                )}
                                <span>{assets ? t("Hide assets") : t("View assets")}</span>
                              </button>
                              <button
                                type="button"
                                className={`sub-action-btn ${status.frozen ? "tone-unfreeze" : "tone-freeze"}`}
                                disabled={isBusy}
                                onClick={() => void handleToggleFreeze(account)}
                              >
                                {status.frozen ? (
                                  <Unlock size={13} aria-hidden="true" />
                                ) : (
                                  <Snowflake size={13} aria-hidden="true" />
                                )}
                                <span>{status.frozen ? t("Unfreeze") : t("Freeze")}</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                        {assets ? (
                          <tr className="sub-assets-expand-row">
                            <td colSpan={5}>
                              <div className="sub-assets-expand-box">
                                <SubAccountAssetList balances={assets} />
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    )
                  })
                ) : (
                  <tr className="sub-table-empty-row">
                    <td colSpan={5} aria-hidden="true" />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {showCreateModal && (
        <div className="modal-backdrop">
          <div className="modal-glass">
            <h2>{t("Create Sub-Account")}</h2>
            <div className="modal-form">
              <Field label={t("Sub-Account Name")}>
                <input
                  className="glass-input"
                  value={newAccountName}
                  onChange={(e) => setNewAccountName(e.target.value)}
                  placeholder={t("e.g. Trend-Following-Bot")}
                />
              </Field>
              <Field label={t("Permissions")}>
                <DropdownSelect
                  value={newPermissions}
                  onChange={(e) => setNewPermissions(e.target.value)}
                >
                  <option value="TRADING">{t("Trading & Transfer Only")}</option>
                  <option value="READONLY">{t("Read Only (Auditing)")}</option>
                  <option value="ALL">{t("Full Permissions")}</option>
                </DropdownSelect>
              </Field>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn-cancel"
                onClick={() => setShowCreateModal(false)}
              >
                {t("Cancel")}
              </button>
              <Button
                className="sub-gradient-btn"
                loading={creating}
                onClick={() => void handleCreate()}
              >
                {t("Create Account")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {showTransferModal && (
        <div className="modal-backdrop">
          <div className="modal-glass">
            <h2>{t("Internal Asset Transfer")}</h2>
            <div className="modal-form">
              <div className="direction-tabs">
                <button
                  type="button"
                  className={transferDirection === "toSub" ? "active" : ""}
                  onClick={() => setTransferDirection("toSub")}
                >
                  {t("Master → Sub-Account")}
                </button>
                <button
                  type="button"
                  className={transferDirection === "fromSub" ? "active" : ""}
                  onClick={() => setTransferDirection("fromSub")}
                >
                  {t("Sub-Account → Master")}
                </button>
              </div>

              <Field label={t("Account Name")}>
                <input
                  className="glass-input"
                  value={selectedSubAccount?.subAccountName ?? ""}
                  disabled
                />
              </Field>

              <Field label={t("Asset")}>
                <DropdownSelect
                  value={transferAsset}
                  onChange={(e) => setTransferAsset(e.target.value)}
                >
                  <option value="USDT">USDT</option>
                  <option value="USDC">USDC</option>
                  <option value="BTC">BTC</option>
                  <option value="ETH">ETH</option>
                </DropdownSelect>
              </Field>

              <Field label={t("Transfer Amount")}>
                <input
                  className="glass-input"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  placeholder="0.00"
                  inputMode="decimal"
                />
              </Field>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn-cancel"
                onClick={() => setShowTransferModal(false)}
              >
                {t("Cancel")}
              </button>
              <Button
                className="sub-gradient-btn"
                loading={transferring}
                onClick={() => void handleTransfer()}
              >
                {t("Confirm Transfer")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
