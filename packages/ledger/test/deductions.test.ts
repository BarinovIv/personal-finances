import { describe, expect, it } from "vitest"
import { recurringOperation } from "./helpers"
import { add, categoryId, makeLedger } from "./support"

const PHOTO = "data:image/jpeg;base64,AAA"

describe("налоговый вычет", () => {
  it("отметка и фотографии правятся в карточке; пустые списки поле не создают", async () => {
    const { ledger, clock, reopen } = await makeLedger()
    const op = await add(ledger, "массаж 3000", { categoryId: categoryId(ledger, "Здоровье") })
    expect(ledger.operation(op.id)).toMatchObject({ deduction: false, photos: [] })

    clock.advance(1000)
    expect(await ledger.updateOperation(op.id, { deduction: true })).toMatchObject({ ok: true })
    expect(ledger.operation(op.id)).toMatchObject({ deduction: true, photos: [] })

    clock.advance(1000)
    expect(await ledger.updateOperation(op.id, { photos: [PHOTO] })).toMatchObject({ ok: true })
    expect(ledger.operation(op.id)?.photos).toEqual([PHOTO])

    clock.advance(1000)
    expect(await ledger.updateOperation(op.id, { deduction: false, photos: [] })).toMatchObject({ ok: true })
    const saved = ledger.operation(op.id)!
    expect(saved.deduction).toBe(false)
    expect(saved.photos).toEqual([])
    expect(ledger.sync.pending().at(-1)?.data).not.toHaveProperty("deduction")
    expect(ledger.sync.pending().at(-1)?.data).not.toHaveProperty("photos")
    expect((await reopen()).operation(op.id)).toEqual(saved)
  })

  it("правки не трогают фотографии и отметку, если их не меняли", async () => {
    const { ledger, clock } = await makeLedger()
    const op = await add(ledger, "массаж 3000")
    await ledger.updateOperation(op.id, { deduction: true, photos: [PHOTO] })
    clock.advance(1000)
    await ledger.updateOperation(op.id, { description: "массаж спины" })
    expect(ledger.operation(op.id)).toMatchObject({ description: "массаж спины", deduction: true, photos: [PHOTO] })
  })

  it("у не-расходов отметка и фотографии не появляются", async () => {
    const { ledger } = await makeLedger()
    const income = await add(ledger, "+зарплата 100000", { categoryId: "salary" })
    await ledger.updateOperation(income.id, { deduction: true, photos: [PHOTO] })
    expect(ledger.operation(income.id)!.deduction).toBe(false)
    expect(ledger.operation(income.id)!.photos).toEqual([])
  })

  it("список по месяцам, сначала новые; возвраты уменьшают сумму", async () => {
    const { ledger } = await makeLedger()
    const treatment = await add(ledger, "массаж 3000", { date: "2026-09-10" })
    await ledger.updateOperation(treatment.id, { deduction: true })
    const doctor = await add(ledger, "врач 2000", { date: "2026-08-05" })
    await ledger.updateOperation(doctor.id, { deduction: true })
    await add(ledger, "кофе 300", { date: "2026-09-11" })
    await ledger.addRefund(treatment.id, { amount: 10000, date: "2026-09-20" })

    expect(ledger.deductions()).toEqual([
      { month: "2026-09-01", label: "Сентябрь 2026", total: 290000, items: [expect.objectContaining({ id: treatment.id })] },
      { month: "2026-08-01", label: "Август 2026", total: 200000, items: [expect.objectContaining({ id: doctor.id })] }
    ])
  })

  it("ожидающий расход виден в списке, но не в сумме", async () => {
    const { ledger } = await makeLedger()
    await ledger.sync.receive([recurringOperation({ deduction: true })], 1)
    expect(ledger.deductions()).toEqual([
      { month: "2026-09-01", label: "Сентябрь 2026", total: 0, items: [expect.objectContaining({ id: "rec:net:2026-09" })] }
    ])
  })

  it("без отметок список пуст", async () => {
    const { ledger } = await makeLedger()
    await add(ledger, "кофе 300")
    expect(ledger.deductions()).toEqual([])
  })

  it("фотографии переживают экспорт и импорт копии", async () => {
    const { ledger } = await makeLedger()
    const op = await add(ledger, "массаж 3000")
    await ledger.updateOperation(op.id, { deduction: true, photos: [PHOTO] })
    const text = await ledger.exportBackup()
    const target = await makeLedger()
    expect(await target.ledger.importBackup(text)).toMatchObject({ ok: true })
    expect(target.ledger.operation(op.id)).toMatchObject({ deduction: true, photos: [PHOTO] })
  })
})
