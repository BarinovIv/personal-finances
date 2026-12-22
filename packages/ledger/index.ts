export type { CategorySource, Suggestion } from "./src/categorize"
export type {
  CategoryLimitProblem,
  CategoryProblem,
  CategoryStyle,
  DeleteCategoryProblem,
  DeleteCategoryResult
} from "./src/category-admin"
export { CATEGORY_ICONS } from "./src/icons"
export { isCategoryEmoji } from "./src/helpers"
export { PALETTE_COLORS, type PaletteColor } from "./src/palette"
export type { Comparison, Dashboard, DashboardCategory, DashboardQuery, TrendBar } from "./src/dashboard"
export type { DailyAllowance, Period, PeriodMode } from "@fin/domain"
export type {
  EntriesChoice,
  EntryChoice,
  EntryPreview,
  EntryPreviewProblem,
  SubmitEntriesResult,
  SubmitResult
} from "./src/entry"
export type {
  DeleteGoalProblem,
  DeleteGoalResult,
  GoalInput,
  GoalProblem,
  GoalResult,
  GoalView
} from "./src/goals"
export { openLedger, type Ledger, type LedgerOptions, type LedgerSyncPort, type LedgerDevicePort } from "./src/ledger"
export type {
  OperationPatch,
  RefundProblem,
  RefundResult,
  RefundsInfo,
  RepeatResult,
  UpdateProblem,
  UpdateResult
} from "./src/operations"
export type { DashboardDebt, DashboardDebtGroup, DashboardDebts, DebtsOverview, DebtView, PersonDebts } from "./src/debts"
export type { DeductionGroup } from "./src/deductions"
export type { MovementInput, MovementProblem, MovementResult, RepaymentsInfo } from "./src/movements"
export { dayLabel, dayMonth, OPERATION_KIND_TEXT } from "./src/format"
export type { LimitWarning } from "./src/limits"
export { indexedDbStore } from "./src/indexeddb"
export type {
  DeleteRecurringResult,
  RecurringInput,
  RecurringResult,
  RecurringView,
  Upcoming,
  UpcomingItem
} from "./src/recurring"
export type { Settings } from "./src/settings"
export type { MakeRecurringProblem, MakeRecurringResult, RecurringProblem } from "./src/types"
export type { SearchSummary } from "./src/search"
export { memoryStore, LocalUserChanged, type LedgerStore, type StoreChange, type StoredState } from "./src/store"
export type { Undo } from "./src/undo"
export type { CategoryView, DayGroup, OperationView } from "./src/views"
export { MAX_CASHBACKS } from "./src/constants"
export type { AddCashbackProblem, AddCashbackResult, CashbackView } from "./src/cashbacks"

export type { CsvPreview, CsvImportResult, CsvImportOptions, CsvProblem, CsvRow } from "./src/types"

export type { BackupPreview, BackupCounts, BackupData } from "./src/backup/types"
