import type { Ledger, OperationView } from "@fin/ledger"
import type { JSX } from "preact"
import { createPortal } from "preact/compat"
import { useEffect, useRef, useState } from "preact/hooks"
import { CloseIcon, PlusIcon, TrashIcon } from "../icons"
import { compressPhoto } from "../photos"
import { showToast } from "../toast"
import { Sheet } from "./Sheet"

/**
 * Секция фотографий чека в карточке расхода: сетка миниатюр, полноэкранный просмотр
 * с удалением и добавление с камеры или из галереи. Каждое фото сразу сжимается и сохраняется в журнале.
 */
export const OpPhotos = ({ ledger, op }: { ledger: Ledger; op: OperationView }) => {
  const [adding, setAdding] = useState(false)
  const [viewing, setViewing] = useState<number | null>(null)
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const busy = useRef(false)

  useEffect(() => {
    if (viewing === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setViewing(null)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [viewing])

  const add = async (file: File | undefined) => {
    if (!file || busy.current) return
    busy.current = true
    try {
      const photo = await compressPhoto(file)
      const result = await ledger.updateOperation(op.id, { photos: [...op.photos, photo] })
      if (!result.ok) showToast({ text: "Не удалось сохранить фото. Попробуйте ещё раз." })
    } catch {
      showToast({ text: "Это не похоже на фото. Выберите изображение." })
    } finally {
      busy.current = false
    }
  }

  const remove = async (index: number) => {
    if (!window.confirm("Удалить фото?")) return
    const photos = op.photos.filter((_, i) => i !== index)
    const result = await ledger.updateOperation(op.id, { photos })
    if (result.ok) setViewing(null)
    else showToast({ text: "Не удалось сохранить фото. Попробуйте ещё раз." })
  }

  const onPick = (e: JSX.TargetedEvent<HTMLInputElement>) => {
    const input = e.currentTarget
    const file = input.files?.[0]
    input.value = ""
    void add(file)
  }

  const pick = (input: HTMLInputElement | null) => {
    setAdding(false)
    input?.click()
  }

  return (
    <section class="section">
      <h2 class="section-header">Фотографии</h2>
      {op.photos.length > 0 && (
        <div class="photo-grid">
          {op.photos.map((photo, index) => (
            <button type="button" class="photo-thumb" key={`${index}:${photo.length}`} aria-label={`Фото ${index + 1}`} onClick={() => setViewing(index)}>
              <img src={photo} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
      <div class="card-list">
        <button type="button" class="row row-button action-row" onClick={() => setAdding(true)}>
          <PlusIcon size={18} />
          <span>Добавить фото</span>
        </button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={onPick} />
      <input ref={gallery} type="file" accept="image/*" hidden onChange={onPick} />
      {adding && (
        <Sheet label="Добавление фото" onClose={() => setAdding(false)}>
          {(close) => (
            <div class="sheet-form">
              <div class="sheet-title">Добавить фото</div>
              <div class="stacked-actions">
                <button type="button" class="secondary-button" onClick={() => pick(camera.current)}>
                  Снять фото
                </button>
                <button type="button" class="secondary-button" onClick={() => pick(gallery.current)}>
                  Из галереи
                </button>
                <button type="button" class="secondary-button" onClick={close}>
                  Отмена
                </button>
              </div>
            </div>
          )}
        </Sheet>
      )}
      {viewing !== null && op.photos[viewing] && createPortal(
        <div class="photo-viewer" role="dialog" aria-modal="true" aria-label="Просмотр фото">
          <img src={op.photos[viewing]} alt="" />
          <div class="photo-viewer-actions">
            <button type="button" class="photo-viewer-button" aria-label="Закрыть" onClick={() => setViewing(null)}>
              <CloseIcon size={20} />
            </button>
            <button type="button" class="photo-viewer-button" aria-label="Удалить фото" onClick={() => void remove(viewing)}>
              <TrashIcon size={20} />
            </button>
          </div>
        </div>,
        document.body
      )}
    </section>
  )
}
