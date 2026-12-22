import {
  APP_TIME_ZONE,
  isTimeZone,
  monthKey,
  SETTINGS_ID,
  todayIn,
  yearMonthOf,
  type CashbackData,
  type SettingsData,
  type SyncRecord
} from "@fin/domain"
import { Clock, Effect } from "effect"
import { allRecords, getRecord, putIfNewer } from "./records"

/**
 * Скриншот кэшбэка живёт до конца месяца добавления (ADR-0010). При обмене синхронизации сервер
 * записывает скриншоты прошедших месяцев удалёнными и стирает изображение — остаётся заглушка
 * `{ createdAt }`, которая расходится на устройства как обычная правка. Жёсткое удаление строк
 * нельзя: курсор стоит на seq, и после удаления строк новые записи могли бы получить уже
 * «просмотренные» клиентами номера.
 */
export const expireCashbacks = (userId: string) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    const settings = yield* getRecord("settings", SETTINGS_ID, userId)
    const zone = settings && !settings.deleted ? (settings.data as SettingsData).timeZone : undefined
    const timeZone = zone && isTimeZone(zone) ? zone : APP_TIME_ZONE
    const month = monthKey(yearMonthOf(todayIn(now, timeZone)))
    const records = yield* allRecords("cashbacks", userId)
    for (const record of records) {
      const data = record.data as CashbackData
      if (record.deleted) {
        continue
      }
      if (monthKey(yearMonthOf(todayIn(data.createdAt, timeZone))) === month) {
        continue
      }
      const expired: SyncRecord = {
        collection: "cashbacks",
        id: record.id,
        updatedAt: now,
        deleted: true,
        data: { createdAt: data.createdAt }
      }
      yield* putIfNewer(expired, userId)
    }
  })
