import type { CategoryKind, IsoDate, OperationKind } from "@fin/domain"

export interface CategoryView {
  readonly id: string
  readonly kind: CategoryKind
  readonly name: string
  /** Название цвета из палитры (ADR-0004), не hex. */
  readonly color: string
  readonly icon: string
  /** Лимит в месяц, копейки; у категорий без лимита и у доходов — null. */
  readonly limit: number | null
  readonly quickAlias?: string
}

export interface OperationView {
  readonly id: string
  readonly kind: OperationKind
  /** Копейки. */
  readonly amount: number
  readonly description: string
  readonly date: IsoDate
  /** Для возврата — категория исходного расхода. У операций вне расходов и доходов категории нет. */
  readonly category: CategoryView | null
  readonly refundOf: string | null
  /** Для «Отложено» и «Снято» — цель. */
  readonly goalId: string | null
  /** Название цели, даже удалённой; пока цель не пришла с другого устройства — null. */
  readonly goalName: string | null
  /** Для «Одолжил» и «Занял» — человек; у погашения — человек его долга. */
  readonly person: string | null
  /** Для погашения — долг («Одолжил» или «Занял»). */
  readonly dueDate: IsoDate | null
  readonly repaymentOf: string | null
  readonly recurringId: string | null
  /** Расход входит в налоговый вычет. */
  readonly deduction: boolean
  /** Фотографии чека или документа: data URL. */
  readonly photos: ReadonlyArray<string>
  /** Отсутствующее поле означает подтверждённую операцию. */
  readonly pending?: boolean
  readonly createdAt: number
  readonly updatedAt: number
}

export interface DayGroup {
  readonly date: IsoDate
  /** «Сегодня», «Вчера», «26 сентября». */
  readonly label: string
  /** Расходы дня минус возвраты, копейки. */
  readonly expenseTotal: number
  readonly incomeTotal: number
  /** Сначала новые. */
  readonly items: ReadonlyArray<OperationView>
}
