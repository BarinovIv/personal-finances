import { CATEGORY_EMOJI_PATTERN, CATEGORY_EMOJI_SEGMENTER } from "./constants"
import type { IsoDate } from "@fin/domain"

/** Один эмодзи, включая составные символы, модификаторы и флаги. */
export const isCategoryEmoji = (icon: string): boolean => {
  const [first, second] = CATEGORY_EMOJI_SEGMENTER.segment(icon)
  return first !== undefined && second === undefined && CATEGORY_EMOJI_PATTERN.test(icon)
}

/** Сначала новые: по дате, при равной дате — по времени создания. */
export const newestFirst = <T extends { readonly date: IsoDate; readonly createdAt: number }>(a: T, b: T): number =>
  a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1
