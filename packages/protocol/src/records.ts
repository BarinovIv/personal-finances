import type {
  CashbackData as CashbackDataType,
  CategoryData as CategoryDataType,
  GoalData as GoalDataType,
  OperationData as OperationDataType,
  RecurringData as RecurringDataType,
  SettingsData as SettingsDataType,
  SyncRecord as SyncRecordType
} from "@fin/domain"
import { Schema } from "effect"
import { isIsoDate, isTimeZone, isPhoto } from "@fin/domain"

const IsoDate = Schema.String.pipe(Schema.pattern(/^\d{4}-\d{2}-\d{2}$/))
const Kopecks = Schema.Int.pipe(Schema.positive())
const CategoryKind = Schema.Literal("expense", "income")

/**
 * Операция. Поля операций вне расходов и доходов необязательны: записи, созданные до их появления, читаются без изменений.
 * Цель, человек или долг обязательны у своего вида операции.
 */
export const OperationData = Schema.Struct({
  kind: Schema.Literal(
    "expense",
    "income",
    "refund",
    "saved",
    "withdrawn",
    "lent",
    "borrowed",
    "repaid-to-me",
    "repaid-by-me"
  ),
  amount: Kopecks,
  description: Schema.String,
  categoryId: Schema.String,
  date: IsoDate,
  createdAt: Schema.Number,
  categorizedAt: Schema.Number,
  refundOf: Schema.NullOr(Schema.String),
  recurringId: Schema.NullOr(Schema.String),
  recurringDate: Schema.optional(IsoDate),
  pending: Schema.optional(Schema.Boolean),
  goalId: Schema.optional(Schema.String),
  person: Schema.optional(Schema.String),
  dueDate: Schema.optional(Schema.String.pipe(Schema.filter(isIsoDate))),
  repaymentOf: Schema.optional(Schema.String),
  deduction: Schema.optional(Schema.Boolean),
  photos: Schema.optional(Schema.Array(Schema.String.pipe(Schema.filter(isPhoto))))
}).pipe(
  Schema.filter((data) => {
    if (data.dueDate !== undefined && data.kind !== "lent" && data.kind !== "borrowed") {
      return "дата возврата есть только у долга"
    }
    if ((data.deduction !== undefined || data.photos !== undefined) && data.kind !== "expense") {
      return "вычет и фотографии есть только у расхода"
    }
    if (data.pending && (!data.recurringId || (data.kind !== "expense" && data.kind !== "income"))) {
      return "ожидать подтверждения может только регулярный расход или доход"
    }
    switch (data.kind) {
      case "saved":
      case "withdrawn":
        return Boolean(data.goalId) || "нет цели"
      case "lent":
      case "borrowed":
        return Boolean(data.person?.trim()) || "нет человека"
      case "repaid-to-me":
      case "repaid-by-me":
        return Boolean(data.repaymentOf) || "нет долга"
      default:
        return true
    }
  })
)

export const CategoryData = Schema.Struct({
  kind: CategoryKind,
  name: Schema.String,
  color: Schema.String,
  icon: Schema.optional(Schema.String),
  limit: Schema.optional(Kopecks),
  quickAlias: Schema.optional(Schema.String),
  position: Schema.optional(Schema.Int)
})

export const RecurringData = Schema.Struct({
  kind: CategoryKind,
  description: Schema.String,
  amount: Kopecks,
  categoryId: Schema.String,
  dayOfMonth: Schema.Int.pipe(Schema.between(1, 31)),
  startDate: IsoDate,
  status: Schema.Literal("active", "paused", "ended"),
  position: Schema.optional(Schema.Int)
})

export const SettingsData = Schema.Struct({
  paydays: Schema.Array(Schema.Int.pipe(Schema.between(1, 31))),
  timeZone: Schema.optional(Schema.String.pipe(Schema.filter(isTimeZone)))
})

/** Цель накопления: целевая сумма — положительная в копейках, срок необязателен. */
export const GoalData = Schema.Struct({
  name: Schema.String,
  icon: Schema.String,
  target: Kopecks,
  deadline: Schema.NullOr(IsoDate),
  archived: Schema.Boolean,
  createdAt: Schema.Number
})

/** Скриншот кэшбэка: снимок экрана с условиями кэшбэка карт на текущий месяц. */
export const CashbackData = Schema.Struct({
  image: Schema.optional(Schema.String.pipe(Schema.filter(isPhoto))),
  createdAt: Schema.Number
})

const record = <C extends string, D extends Schema.Schema.Any>(collection: C, data: D) =>
  Schema.Struct({
    collection: Schema.Literal(collection),
    id: Schema.String,
    updatedAt: Schema.Number,
    deleted: Schema.Boolean,
    data
  })

export const OperationRecord = record("operations", OperationData)
export const CategoryRecord = record("categories", CategoryData)
export const RecurringRecord = record("recurring", RecurringData)
export const SettingsRecord = record("settings", SettingsData)
export const GoalRecord = record("goals", GoalData)
export const CashbackRecord = record("cashbacks", CashbackData)

/** Любая синхронизируемая запись; данные проверяются по виду коллекции. */
export const SyncRecord = Schema.Union(
  OperationRecord,
  CategoryRecord,
  RecurringRecord,
  SettingsRecord,
  GoalRecord,
  CashbackRecord
)
export type SyncRecord = typeof SyncRecord.Type

// Схемы протокола и типы клиента описывают одно и то же.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const same = <T extends true>() => undefined as unknown as T
same<Same<typeof OperationData.Type, OperationDataType>>()
same<Same<typeof CategoryData.Type, CategoryDataType>>()
same<Same<typeof RecurringData.Type, RecurringDataType>>()
same<Same<typeof SettingsData.Type, SettingsDataType>>()
same<Same<typeof GoalData.Type, GoalDataType>>()
same<Same<typeof CashbackData.Type, CashbackDataType>>()
export const toDomainRecord = (record: SyncRecord): SyncRecordType => record
