import { isPhoto, monthKey, todayIn, yearMonthOf } from "@fin/domain"
import { MAX_CASHBACKS } from "./constants"
import type { LedgerContext } from "./context"
import { writeUndoable, type Undo } from "./undo"

export interface CashbackView {
  readonly id: string
  /** Снимок экрана: data URL изображения. */
  readonly image: string
  /** Когда скриншот добавлен, мс. */
  readonly createdAt: number
}

export type AddCashbackProblem = "bad-image" | "limit"

export type AddCashbackResult = { readonly ok: true } | { readonly ok: false; readonly problem: AddCashbackProblem }

/**
 * Скриншоты кэшбэка текущего месяца, сначала новые (CONTEXT.md: «Скриншот кэшбэка»).
 * Прошлые месяцы фильтруются и на устройстве, и на сервере: устройство может быть офлайн,
 * когда начался новый месяц.
 */
export const listCashbacks = (ctx: LedgerContext): ReadonlyArray<CashbackView> => {
  const month = monthKey(yearMonthOf(ctx.today()))
  const zone = ctx.timeZone()
  return ctx.records
    .live("cashbacks")
    .flatMap((record) => {
      const { image, createdAt } = record.data
      const added = monthKey(yearMonthOf(todayIn(createdAt, zone)))
      if (!isPhoto(image) || added !== month) {
        return []
      }
      return [{ id: record.id, image, createdAt }]
    })
    .sort((a, b) => b.createdAt - a.createdAt)
}

/** Новый скриншот: камера или галерея, изображение сжимает клиент. */
export const addCashback = async (ctx: LedgerContext, image: string): Promise<AddCashbackResult> => {
  if (!isPhoto(image)) {
    return { ok: false, problem: "bad-image" }
  }
  if (listCashbacks(ctx).length >= MAX_CASHBACKS) {
    return { ok: false, problem: "limit" }
  }
  const data = { image, createdAt: ctx.records.stamp() }
  await ctx.records.write([{ collection: "cashbacks", id: ctx.newId(), data }])
  return { ok: true }
}

/** Удалить скриншот; `undo` возвращает его с тем же изображением. */
export const deleteCashback = async (ctx: LedgerContext, id: string): Promise<Undo | null> => {
  const record = ctx.records.get("cashbacks", id)
  if (!record || record.deleted) {
    return null
  }
  return writeUndoable(ctx.records, [{ collection: "cashbacks", id, data: record.data, deleted: true }])
}
