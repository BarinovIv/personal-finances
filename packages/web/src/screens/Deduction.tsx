import { formatMoney } from "@fin/domain"
import type { Ledger } from "@fin/ledger"
import { OperationRow } from "../components/OperationRow"
import { useLedgerVersion } from "../state"

/** Страница "Налоговый вычет": расходы с отметкой по месяцам, сначала новые. */
export const DeductionSection = ({ ledger }: { ledger: Ledger }) => {
  useLedgerVersion(ledger)
  const groups = ledger.deductions()
  return (
    <>
      {groups.length === 0 && (
        <div class="empty">Нет расходов с отметкой «Налоговый вычет». Отметьте расход в его карточке — он появится здесь.</div>
      )}
      {groups.map((group) => (
        <section class="section" key={group.month}>
          <div class="day-head">
            <span>{group.label}</span>
            {group.total > 0 && <span class="num">{formatMoney(group.total, { sign: "−" })}</span>}
          </div>
          <div class="card-list">
            {group.items.map((op) => (
              <OperationRow key={op.id} op={op} />
            ))}
          </div>
        </section>
      ))}
      <p class="section-footer">Отметка ставится в карточке расхода. Суммы уменьшают возвраты по этим расходам.</p>
    </>
  )
}
