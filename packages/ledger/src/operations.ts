import { isIsoDate, isMovement, parentOperation, type IsoDate, type OperationData } from "@fin/domain"
import { suggestCategory } from "./categorize"
import type { LedgerContext } from "./context"
import { newestFirst } from "./helpers"
import { limitWarnings, type LimitWarning } from "./limits"
import { movementUpdateProblem } from "./movements"
import { writeUndoable, type Undo } from "./undo"
import type { OperationView } from "./views"

export interface OperationPatch {
  /** Копейки. */
  readonly amount?: number
  readonly description?: string
  readonly categoryId?: string
  readonly date?: IsoDate
  /** Только у «Одолжил» и «Занял». */
  readonly person?: string
  /** Только у долга; null очищает дату возврата. */
  readonly dueDate?: IsoDate | null
  /** Только у расхода. */
  readonly deduction?: boolean
  /** Только у расхода; список фотографий заменяется целиком. */
  readonly photos?: ReadonlyArray<string>
}

export type UpdateProblem =
  | "not-found"
  | "not-recurring"
  | "bad-due-date"
  | "bad-amount"
  | "no-description"
  | "bad-category"
  | "below-refunds"
  /** Сумма долга меньше уже погашенного. */
  | "below-repayments"
  | "no-person"

/**
 * `undo` возвращает прежние сумму, описание, категорию и дату — и подстановку по истории, как до правки.
 * `warnings` — предупреждения о лимитах категорий, которые задела правка.
 */
export type UpdateResult =
  | { readonly ok: true; readonly undo: Undo; readonly warnings: ReadonlyArray<LimitWarning> }
  | { readonly ok: false; readonly problem: UpdateProblem }

/** Сумма живых возвратов расхода, копейки. `except` — возврат, который сейчас правят. */
export const refundedAmount = (ctx: LedgerContext, expenseId: string, except?: string): number =>
  ctx.records
    .live("operations")
    .filter((r) => r.data.refundOf === expenseId && r.id !== except)
    .reduce((sum, r) => sum + r.data.amount, 0)

/** Подтверждение сохраняет запланированную дату и все данные отдельной операции. */
export const confirmRecurringOperation = async (
  ctx: LedgerContext,
  id: string,
  amount?: number
): Promise<UpdateResult> => {
  const record = ctx.records.get("operations", id)
  if (!record || record.deleted) return { ok: false, problem: "not-found" }
  const current = record.data
  if (!current.recurringId || (current.kind !== "expense" && current.kind !== "income")) {
    return { ok: false, problem: "not-recurring" }
  }
  const nextAmount = amount ?? current.amount
  if (!Number.isInteger(nextAmount) || nextAmount <= 0) return { ok: false, problem: "bad-amount" }
  if (current.kind === "expense" && nextAmount < refundedAmount(ctx, id)) {
    return { ok: false, problem: "below-refunds" }
  }
  if (!current.pending && amount === undefined) {
    return { ok: true, undo: async () => ({ ok: true }), warnings: [] }
  }
  const before = ctx.operations()
  const data: OperationData = { ...current, amount: nextAmount, pending: false }
  const undo = await writeUndoable(ctx.records, [{ collection: "operations", id, data }])
  return { ok: true, undo, warnings: limitWarnings(ctx, before, [data.date]) }
}

/** Правка операции. Правка — это новая версия записи с новым временем (ADR-0001). */
export const updateOperation = async (ctx: LedgerContext, id: string, patch: OperationPatch): Promise<UpdateResult> => {
  const record = ctx.records.get("operations", id)
  if (!record || record.deleted) return { ok: false, problem: "not-found" }
  const current = record.data
  let categoryId = patch.categoryId
  if (categoryId === undefined && patch.description !== undefined && patch.description.trim() !== current.description &&
    (current.kind === "expense" || current.kind === "income")) {
    const kind = current.kind
    categoryId = suggestCategory(patch.description, kind, ctx.history(), (id) => ctx.allowed(id, kind))?.categoryId
  }
  if (patch.dueDate !== undefined &&
    ((current.kind !== "lent" && current.kind !== "borrowed") || (patch.dueDate !== null && !isIsoDate(patch.dueDate)))) {
    return { ok: false, problem: "bad-due-date" }
  }
  const { dueDate: currentDueDate, deduction: currentDeduction, photos: currentPhotos, ...rest } = current
  // дата возврата, вычет и фотографии собираются заново из текущих значений и патча
  const dueDate = patch.dueDate === undefined ? currentDueDate : patch.dueDate
  // вычет и фотографии живут только у расхода: чужой патч молча игнорируется, как человек у не-долга
  const deduction =
    current.kind === "expense" && patch.deduction !== undefined ? patch.deduction : currentDeduction === true
  const photos = current.kind === "expense" && patch.photos !== undefined ? [...patch.photos] : currentPhotos ?? []
  const next: OperationData = {
    ...rest,
    ...(dueDate ? { dueDate } : {}),
    ...(deduction ? { deduction: true } : {}),
    ...(photos.length > 0 ? { photos } : {}),
    ...(patch.amount !== undefined ? { amount: patch.amount, ...(current.pending ? { pending: false } : {}) } : {}),
    ...(patch.description !== undefined ? { description: patch.description.trim() } : {}),
    ...(categoryId !== undefined ? { categoryId } : {}),
    ...(patch.date !== undefined ? {
      date: patch.date,
      ...(current.recurringId && patch.date !== current.date ? { recurringDate: current.recurringDate ?? current.date } : {})
    } : {}),
    ...(patch.person !== undefined && (current.kind === "lent" || current.kind === "borrowed")
      ? { person: patch.person.trim() }
      : {})
  }
  if (!Number.isInteger(next.amount) || next.amount <= 0) return { ok: false, problem: "bad-amount" }
  if (isMovement(current.kind)) {
    // у операций вне расходов и доходов описание необязательно, а категории нет
    const problem = movementUpdateProblem(ctx, id, current, next)
    if (problem) return { ok: false, problem }
    const undo = await writeUndoable(ctx.records, [{ collection: "operations", id, data: next }])
    return { ok: true, undo, warnings: [] }
  }
  if (!next.description) return { ok: false, problem: "no-description" }
  const stamp = ctx.records.stamp()
  // выбор категории — отдельное событие для истории подстановок
  const data = next.categoryId === current.categoryId ? next : { ...next, categorizedAt: stamp }

  if (current.kind === "refund") {
    // у возврата меняются только сумма и дата; категория — всегда категория исходного расхода
    if (next.categoryId !== current.categoryId || next.description !== current.description) {
      return { ok: false, problem: "bad-category" }
    }
    const original = current.refundOf ? ctx.records.get("operations", current.refundOf) : undefined
    if (original && next.amount + refundedAmount(ctx, original.id, id) > original.data.amount) {
      return { ok: false, problem: "bad-amount" }
    }
  } else {
    if (!ctx.allowed(next.categoryId, current.kind)) return { ok: false, problem: "bad-category" }
    if (current.kind === "expense" && next.amount < refundedAmount(ctx, id)) {
      return { ok: false, problem: "below-refunds" }
    }
  }
  const before = ctx.operations()
  const undo = await writeUndoable(ctx.records, [{ collection: "operations", id, data }], stamp)
  return { ok: true, undo, warnings: limitWarnings(ctx, before, [data.date]) }
}

/**
 * Удаление — тоже правка: запись помечается удалённой (ADR-0001). Вместе с расходом удаляются его возвраты,
 * вместе с долгом — его погашения. `undo` возвращает операцию вместе с удалёнными вместе с ней.
 */
export const deleteOperation = async (ctx: LedgerContext, id: string): Promise<Undo> => {
  const record = ctx.records.get("operations", id)
  if (!record || record.deleted) return async () => ({ ok: false })
  const linked = ctx.records.live("operations").filter((r) => parentOperation(r.data) === id)
  return writeUndoable(
    ctx.records,
    [record, ...linked].map((r) => ({ collection: "operations" as const, id: r.id, data: r.data, deleted: true }))
  )
}

export type RefundProblem = "not-refundable" | "bad-amount" | "too-much"

export type RefundResult =
  /** `undo` удаляет этот возврат. */
  | { readonly ok: true; readonly operation: OperationView; readonly undo: Undo }
  | { readonly ok: false; readonly problem: RefundProblem }

export interface RefundsInfo {
  /** Уже возвращено, копейки. */
  readonly refunded: number
  /** Ещё можно вернуть. Ноль — кнопка «Возврат» скрыта. */
  readonly remaining: number
  /** Сначала новые. */
  readonly items: ReadonlyArray<OperationView>
}

export const refundsOf = (ctx: LedgerContext, expenseId: string): RefundsInfo | undefined => {
  const record = ctx.records.get("operations", expenseId)
  if (!record || record.deleted || record.data.pending || record.data.kind !== "expense") return undefined
  const items = ctx
    .operations()
    .filter((r) => r.data.refundOf === expenseId)
    .sort((a, b) => newestFirst(a.data, b.data))
    .map((r) => ctx.toView(r))
  const refunded = items.reduce((sum, r) => sum + r.amount, 0)
  return { refunded, remaining: record.data.amount - refunded, items }
}

/** Возврат по расходу: по умолчанию вся ещё не возвращённая сумма, сегодня. */
export const addRefund = async (
  ctx: LedgerContext,
  expenseId: string,
  options: { readonly amount?: number; readonly date?: IsoDate } = {}
): Promise<RefundResult> => {
  const info = refundsOf(ctx, expenseId)
  const original = ctx.records.get("operations", expenseId)
  if (!info || !original) return { ok: false, problem: "not-refundable" }
  const amount = options.amount ?? info.remaining
  if (info.remaining <= 0 || amount > info.remaining) return { ok: false, problem: "too-much" }
  if (!Number.isInteger(amount) || amount <= 0) return { ok: false, problem: "bad-amount" }
  const id = ctx.newId()
  const stamp = ctx.records.stamp()
  const data: OperationData = {
    kind: "refund",
    amount,
    description: original.data.description,
    categoryId: original.data.categoryId,
    date: options.date ?? ctx.today(),
    createdAt: stamp,
    categorizedAt: stamp,
    refundOf: expenseId,
    recurringId: null
  }
  const undo = await writeUndoable(ctx.records, [{ collection: "operations", id, data }], stamp)
  return { ok: true, operation: ctx.toView(ctx.records.get("operations", id)!), undo }
}

export type RepeatResult =
  | {
      readonly ok: true
      readonly operation: OperationView
      readonly undo: Undo
      readonly warnings: ReadonlyArray<LimitWarning>
    }
  | { readonly ok: false; readonly problem: "not-repeatable" }

/** Независимый подтверждённый расход или доход с прежними данными и сегодняшней датой пользователя. */
export const repeatOperation = async (ctx: LedgerContext, id: string): Promise<RepeatResult> => {
  const original = ctx.records.get("operations", id)
  if (!original || original.deleted || original.data.pending ||
    (original.data.kind !== "expense" && original.data.kind !== "income")) {
    return { ok: false, problem: "not-repeatable" }
  }
  const current = original.data
  const newId = ctx.newId()
  const stamp = ctx.records.stamp()
  const data: OperationData = {
    kind: current.kind,
    amount: current.amount,
    description: current.description,
    categoryId: current.categoryId,
    date: ctx.today(),
    createdAt: stamp,
    categorizedAt: stamp,
    recurringId: null,
    refundOf: null,
    pending: false
  }
  const before = ctx.operations()
  const undo = await writeUndoable(ctx.records, [{ collection: "operations", id: newId, data }], stamp, true)
  return {
    ok: true,
    operation: ctx.toView(ctx.records.get("operations", newId)!),
    undo,
    warnings: limitWarnings(ctx, before, [data.date])
  }
}
