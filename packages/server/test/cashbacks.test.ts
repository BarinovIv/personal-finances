import { describe, expect, it } from "@effect/vitest"
import { Effect, TestClock } from "effect"
import { jumpClock } from "./clock"
import { testServer, type TestClient } from "./support"

const SHOT = "data:image/jpeg;base64,AAA"

const shot = (id: string, createdAt: number, image = SHOT) => ({
  collection: "cashbacks",
  id,
  updatedAt: createdAt,
  deleted: false,
  data: { image, createdAt }
})

const signedIn = (instant: string) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse(instant))
    const clock = yield* jumpClock
    const server = yield* testServer()
    yield* server.post("/api/login", { password: "верный-пароль" })
    return { server, clock }
  })

const sync = (client: TestClient, cursor: number, changes: Array<unknown> = []) =>
  client.post("/api/sync", { cursor, changes })

describe("скриншоты кэшбэка: очистка на сервере", () => {
  it.scoped("скриншоты текущего месяца переживают обмен", () =>
    Effect.gen(function* () {
      const { server } = yield* signedIn("2026-12-20T12:00:00Z")
      const pushed = yield* sync(server, 0, [shot("alfa", Date.parse("2026-12-15T10:00:00Z"))])
      expect(pushed.status).toBe(200)
      const pulled = yield* sync(server, 0)
      expect(pulled.json.changes).toEqual([shot("alfa", Date.parse("2026-12-15T10:00:00Z"))])
    }))

  it.scoped("скриншот прошедшего месяца расходится на устройства удалённым, без изображения", () =>
    Effect.gen(function* () {
      const { server, clock } = yield* signedIn("2026-12-20T12:00:00Z")
      yield* sync(server, 0, [shot("alfa", Date.parse("2026-12-15T10:00:00Z"))])

      yield* clock.setTime(Date.parse("2027-01-03T12:00:00Z"))
      const mac = server.device()
      yield* mac.post("/api/login", { password: "верный-пароль" })
      const pulled = yield* sync(mac, 0)
      expect(pulled.json.changes).toEqual([
        { collection: "cashbacks", id: "alfa", updatedAt: Date.parse("2027-01-03T12:00:00Z"), deleted: true, data: { createdAt: Date.parse("2026-12-15T10:00:00Z") } }
      ])

      // сервер больше не отдаёт изображение: в записи осталась заглушка
      const again = yield* sync(mac, pulled.json.cursor as number)
      expect(again.json.changes).toEqual([])
    }))

  it.scoped("очистка смотрит на месяц добавления по часовому поясу пользователя", () =>
    Effect.gen(function* () {
      const { server } = yield* signedIn("2027-01-01T02:00:00Z")
      const settings = { collection: "settings", id: "settings", updatedAt: 1, deleted: false, data: { paydays: [5, 20], timeZone: "America/Los_Angeles" } }
      yield* sync(server, 0, [shot("alfa", Date.parse("2026-12-31T20:00:00Z")), settings])
      // в Лос-Анджелесе ещё 31 декабря: декабрьский скриншот жив
      expect((yield* sync(server, 2)).json.changes).toEqual([])
      yield* sync(server, 2, [{ ...settings, updatedAt: 2, data: { paydays: [5, 20] } }])
      // в Москве уже 1 января: скриншот удалён
      const pulled = yield* sync(server, 3)
      expect(pulled.json.changes).toEqual([
        expect.objectContaining({ collection: "cashbacks", id: "alfa", deleted: true })
      ])
      expect(pulled.json.changes[0]!.data).not.toHaveProperty("image")
    }))

  it.scoped("устаревший скриншот, присланный после очистки, тоже удаляется", () =>
    Effect.gen(function* () {
      const { server } = yield* signedIn("2027-01-03T12:00:00Z")
      const offline = shot("december", Date.parse("2026-12-10T10:00:00Z"), "data:image/jpeg;base64,OLD")
      yield* sync(server, 0, [offline])
      const pulled = yield* sync(server, 1)
      expect(pulled.json.changes).toEqual([
        { collection: "cashbacks", id: "december", updatedAt: Date.parse("2027-01-03T12:00:00Z"), deleted: true, data: { createdAt: Date.parse("2026-12-10T10:00:00Z") } }
      ])
    }))
})
