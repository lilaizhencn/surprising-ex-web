import { Inbox } from "lucide-react"
import { useState } from "react"
import { cancelAlgoOrder } from "../../api/endpoints"
import { useConfirmDialog } from "../../components/ui/ConfirmDialog"
import { Button } from "../../components/ui/Primitives"
import { t } from "../../i18n"
import { currentAccountUserId, loadSession } from "../../state/session"
import type { ProductLine } from "../../types/domain"
import { type RecordRow, readError, text } from "./ordersShared"

export function AlgoTable({
  rows,
  productLine,
  loading = false,
  onDone,
}: {
  readonly rows: readonly RecordRow[]
  readonly productLine: ProductLine
  readonly loading?: boolean
  readonly onDone: (message: string) => void
}) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>{t("Symbol")}</th>
            <th>{t("Type")}</th>
            <th>{t("Side")}</th>
            <th>{t("Status")}</th>
            <th>{t("Action")}</th>
          </tr>
        </thead>
        <tbody>
          {loading && rows.length === 0 ? (
            [0, 1, 2].map((idx) => (
              <tr key={idx}>
                <td colSpan={6}>
                  <span className="asset-table-skeleton" />
                </td>
              </tr>
            ))
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={6}>
                <div className="orders-empty-icon-box" aria-hidden="true">
                  <span className="orders-empty-icon-circle">
                    <Inbox size={22} />
                  </span>
                </div>
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <AlgoRow
                key={text(row, "algoOrderId") || String(index)}
                row={row}
                productLine={productLine}
                onDone={onDone}
              />
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}

function AlgoRow({
  row,
  productLine,
  onDone,
}: {
  readonly row: RecordRow
  readonly productLine: ProductLine
  readonly onDone: (message: string) => void
}) {
  const { confirm, dialog } = useConfirmDialog()
  const [loading, setLoading] = useState(false)
  const id = text(row, "algoOrderId")
  return (
    <tr>
      <td className="mono">{id || "—"}</td>
      <td>{text(row, "symbol") || "—"}</td>
      <td>{text(row, "algoType") || "—"}</td>
      <td>{text(row, "side") || "—"}</td>
      <td>{text(row, "status") || "—"}</td>
      <td>
        <Button
          tone="negative"
          loading={loading}
          disabled={!id}
          onClick={() => {
            if (!id) return
            const session = loadSession()
            if (!session) return
            void confirm({
              title: t("Cancel this algorithmic order?"),
              confirmLabel: t("Cancel"),
              danger: true,
            }).then((ok) => {
              if (!ok) return
              setLoading(true)
              void cancelAlgoOrder(
                { userId: currentAccountUserId(session), algoOrderId: id },
                productLine,
              )
                .then(
                  () => onDone(t("Algo order cancellation requested.")),
                  (reason: unknown) => onDone(readError(reason)),
                )
                .finally(() => setLoading(false))
            })
          }}
        >
          {" "}
          {t("Cancel")}{" "}
        </Button>
        {dialog}
      </td>
    </tr>
  )
}
