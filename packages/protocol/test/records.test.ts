import { describe, expect, it } from "vitest"
import { Schema } from "effect"
import { SyncRecord } from "@fin/protocol"

const PHOTO = "data:image/jpeg;base64,AAA"

const operation = (data: Record<string, unknown>) => ({
  collection: "operations",
  id: "e1",
  updatedAt: 1,
  deleted: false,
  data: {
    kind: "expense",
    amount: 30000,
    description: "массаж",
    categoryId: "health",
    date: "2026-09-28",
    createdAt: 1,
    categorizedAt: 1,
    refundOf: null,
    recurringId: null,
    ...data
  }
})

const encode = (record: unknown) => Schema.encodeEither(SyncRecord)(record as never)

describe("схема операции: вычет и фотографии", () => {
  it("расход с отметкой и фотографиями проходит схему", () => {
    expect(encode(operation({ deduction: true, photos: [PHOTO] }))._tag).toBe("Right")
  })

  it("без новых полей — как раньше", () => {
    expect(encode(operation({}))._tag).toBe("Right")
  })

  it("фотографии и отметка бывают только у расхода", () => {
    expect(encode(operation({ kind: "income", categoryId: "salary", photos: [PHOTO] }))._tag).toBe("Left")
    expect(encode(operation({ kind: "lent", person: "Пётр", deduction: true }))._tag).toBe("Left")
  })

  it("фотография — это data URL изображения", () => {
    expect(encode(operation({ photos: ["not-a-photo"] }))._tag).toBe("Left")
    expect(encode(operation({ photos: [42] }))._tag).toBe("Left")
  })
})
