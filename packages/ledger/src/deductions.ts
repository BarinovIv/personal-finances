import { monthStart, yearMonthOf, type IsoDate } from "@fin/domain"
import type { LedgerContext } from "./context"
import { monthLabel } from "./format"
import { newestFirst } from "./helpers"
import { refundedAmount } from "./operations"
import type { OperationView } from "./views"

export interface DeductionGroup {
  /** Первый день месяца. */
  readonly month: IsoDate
  /** "Ноябрь 2026". */
  readonly label: string
  /** Расходы месяца с учётом возвратов по ним, копейки; ожидающие не считаются. */
  readonly total: number
  /** Сначала новые. */
  readonly items: ReadonlyArray<OperationView>
}

/** Расходы с отметкой "Налоговый вычет" по месяцам: сначала новые месяцы, внутри — новые расходы. */
export const deductionList = (ctx: LedgerContext): Array<DeductionGroup> => {
  const byMonth = new Map<IsoDate, Array<OperationView>>()
  for (const record of ctx.operations()) {
    const data = record.data
    if (data.kind !== "expense" || data.deduction !== true) {
      continue
    }
    const month = monthStart(yearMonthOf(data.date))
    const list = byMonth.get(month) ?? []
    list.push(ctx.toView(record))
    byMonth.set(month, list)
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([month, items]) => {
      items.sort(newestFirst)
      let total = 0
      for (const op of items) {
        if (!op.pending) {
          total += op.amount - refundedAmount(ctx, op.id)
        }
      }
      return { month, label: monthLabel(yearMonthOf(month)), total, items }
    })
}
