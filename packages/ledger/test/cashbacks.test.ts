import { describe, expect, it } from "vitest"
import { MAX_CASHBACKS, type Ledger } from "@fin/ledger"
import { makeLedger } from "./support"

const SHOT = "data:image/jpeg;base64,AAA"
const SHOT2 = "data:image/png;base64,BBB"

const addShot = async (ledger: Ledger, image = SHOT) => {
  const result = await ledger.addCashback(image)
  if (!result.ok) throw new Error(`скриншот не добавился: ${result.problem}`)
}

describe("скриншоты кэшбэка", () => {
  it("добавленные видны в списке, сначала новые", async () => {
    const { ledger, clock } = await makeLedger()
    await addShot(ledger, SHOT)
    clock.advance(1000)
    await addShot(ledger, SHOT2)
    expect(ledger.cashbacks()).toEqual([
      { id: expect.any(String), image: SHOT2, createdAt: expect.any(Number) },
      { id: expect.any(String), image: SHOT, createdAt: expect.any(Number) }
    ])
    expect(ledger.sync.pending().map((r) => r.collection)).toEqual(["cashbacks", "cashbacks"])
  })

  it("не изображение не добавляется", async () => {
    const { ledger } = await makeLedger()
    expect(await ledger.addCashback("не фото")).toMatchObject({ ok: false, problem: "bad-image" })
    expect(ledger.cashbacks()).toEqual([])
  })

  it("с наступлением нового месяца скриншоты не показываются", async () => {
    const { ledger, clock } = await makeLedger()
    await addShot(ledger)
    clock.set("2026-10-01T12:00:00+03:00")
    expect(ledger.cashbacks()).toEqual([])
    // в новом месяце лимит освобождается
    await addShot(ledger, SHOT2)
    expect(ledger.cashbacks()).toEqual([{ id: expect.any(String), image: SHOT2, createdAt: expect.any(Number) }])
  })

  it("часовой пояс пользователя определяет «текущий месяц»", async () => {
    const { ledger, clock } = await makeLedger()
    await addShot(ledger)
    // 1 октября 07:00 по Москве ещё 30 сентября в Лос-Анджелесе
    await ledger.setTimeZone("America/Los_Angeles")
    clock.set("2026-10-01T07:00:00+03:00")
    expect(ledger.cashbacks()).toHaveLength(1)
    clock.set("2026-10-01T10:00:00+03:00")
    expect(ledger.cashbacks()).toEqual([])
  })

  it("удаление с отменой возвращает скриншот", async () => {
    const { ledger } = await makeLedger()
    await addShot(ledger)
    const [shot] = ledger.cashbacks()
    const undo = await ledger.deleteCashback(shot!.id)
    expect(undo).toBeTypeOf("function")
    expect(ledger.cashbacks()).toEqual([])
    expect(await undo!()).toMatchObject({ ok: true })
    expect(ledger.cashbacks()).toEqual([{ id: shot!.id, image: SHOT, createdAt: expect.any(Number) }])
  })

  it("удалённого скриншота больше нет после повторного открытия", async () => {
    const { ledger, clock, reopen } = await makeLedger()
    await addShot(ledger)
    const [shot] = ledger.cashbacks()
    await ledger.deleteCashback(shot!.id)
    clock.advance(1000)
    expect((await reopen()).cashbacks()).toEqual([])
  })

  it("не больше скриншотов, чем лимит месяца", async () => {
    const { ledger } = await makeLedger()
    for (let i = 0; i < MAX_CASHBACKS; i++) await addShot(ledger)
    expect(await ledger.addCashback(SHOT2)).toMatchObject({ ok: false, problem: "limit" })
    expect(ledger.cashbacks()).toHaveLength(MAX_CASHBACKS)
  })

  it("скриншоты переживают экспорт и импорт копии", async () => {
    const { ledger } = await makeLedger()
    await addShot(ledger)
    const text = await ledger.exportBackup()
    const target = await makeLedger()
    expect(await target.ledger.importBackup(text)).toMatchObject({ ok: true })
    expect(target.ledger.cashbacks()).toHaveLength(1)
  })

  it("заглушка удалённого скриншота без изображения проходит копию и не показывается", async () => {
    const { ledger } = await makeLedger()
    await addShot(ledger)
    const backup = JSON.parse(await ledger.exportBackup())
    backup.records.push({ collection: "cashbacks", id: "old", updatedAt: 5, deleted: true, data: { createdAt: 1 } })
    const target = await makeLedger()
    expect(await target.ledger.previewBackup(JSON.stringify(backup))).toMatchObject({ ok: true, counts: { cashbacks: 2 } })
    expect(await target.ledger.importBackup(JSON.stringify(backup))).toMatchObject({ ok: true })
    expect(target.ledger.cashbacks()).toHaveLength(1)
    expect(target.ledger.cashbacks()[0]!.image).toBe(SHOT)
  })
})
