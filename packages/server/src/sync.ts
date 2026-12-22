import { HttpRouter, HttpServerRequest, HttpServerResponse } from "@effect/platform"
import type { SyncRecord } from "@fin/domain"
import { SyncRequest, SyncResponse } from "@fin/protocol"
import { Effect, Option, Schema } from "effect"
import { apiError, withSession } from "./auth"
import { expireCashbacks } from "./cashbacks"
import { Db } from "./db"
import { getRecord, putIfNewer, recordsSince } from "./records"
import { generateRecurringFor } from "./recurring"

/** Сколько записей отдавать за один обмен. */
export const PAGE_SIZE = 1000

const sync = Effect.gen(function* () {
  const body = yield* HttpServerRequest.schemaBodyJson(SyncRequest).pipe(Effect.option)
  if (Option.isNone(body)) return apiError(400, { error: "bad-request" })
  // Сеть читается до блокировки базы; сессия проверяется уже после получения всего тела.
  return yield* withSession((session) => Effect.gen(function* () {
    const db = yield* Db
    if (body.value.userId !== undefined && body.value.userId !== session.userId) return apiError(401, { error: "unauthorized" })
    const { cursor, changes } = body.value

    const response = yield* db.transaction(
      Effect.gen(function* () {
        // отклонённые правки проиграли более поздним: клиенту нужна победившая версия
        const winners: Array<SyncRecord> = []
        let templatesChanged = false
        for (const change of changes) {
          const accepted = yield* putIfNewer(change, session.userId)
          if (accepted && (change.collection === "recurring" || change.collection === "settings")) templatesChanged = true
          if (!accepted) {
            const stored = yield* getRecord(change.collection, change.id, session.userId)
            if (stored) winners.push(stored)
          }
        }
        // новая или возобновлённая регулярная операция сразу догоняет наступившие даты
        if (templatesChanged) yield* generateRecurringFor(session.userId)
        // скриншоты кэшбэка прошедших месяцев расходятся на устройства удалёнными (ADR-0010)
        yield* expireCashbacks(session.userId)
        const page = yield* recordsSince(cursor, PAGE_SIZE, session.userId)
        const seen = new Set(page.records.map((r) => `${r.collection}:${r.id}`))
        return {
          cursor: page.cursor,
          changes: [...page.records, ...winners.filter((w) => !seen.has(`${w.collection}:${w.id}`))],
          hasMore: page.hasMore
        }
      })
    )
    return HttpServerResponse.unsafeJson(Schema.encodeSync(SyncResponse)(response as SyncResponse))
  }))
})

export const syncRoutes = HttpRouter.empty.pipe(HttpRouter.post("/api/sync", sync))
