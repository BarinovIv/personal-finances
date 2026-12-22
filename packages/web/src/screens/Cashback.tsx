import { MAX_CASHBACKS, type Ledger } from "@fin/ledger"
import type { JSX } from "preact"
import { createPortal } from "preact/compat"
import { useEffect, useRef, useState } from "preact/hooks"
import { LargeTitle } from "../components/LargeTitle"
import { Sheet } from "../components/Sheet"
import { CloseIcon, PlusIcon, TrashIcon } from "../icons"
import { compressPhoto } from "../photos"
import { useLedgerVersion } from "../state"
import { showToast } from "../toast"

/**
 * Вкладка «Кэшбэк»: скриншоты условий кэшбэка карт на текущий месяц. Карточки на всю ширину —
 * банк и категории видны без нажатия, нажатие открывает полноэкранный просмотр с удалением.
 * С наступлением нового месяца скриншоты удаляются, и список начинается с чистого листа (ADR-0010).
 */
export const CashbackScreen = ({ ledger }: { ledger: Ledger }) => {
  useLedgerVersion(ledger)
  const cashbacks = ledger.cashbacks()
  const [adding, setAdding] = useState(false)
  const [viewing, setViewing] = useState<number | null>(null)
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const busy = useRef(false)

  useEffect(() => {
    if (viewing === null) {
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setViewing(null)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [viewing])

  const add = async (file: File | undefined) => {
    if (!file || busy.current) {
      return
    }
    busy.current = true
    try {
      const image = await compressPhoto(file)
      const result = await ledger.addCashback(image)
      if (!result.ok) {
        showToast({
          text: result.problem === "limit"
            ? `Не больше ${MAX_CASHBACKS} скриншотов за месяц.`
            : "Это не похоже на изображение. Выберите скриншот."
        })
      }
    } catch {
      showToast({ text: "Это не похоже на изображение. Выберите скриншот." })
    } finally {
      busy.current = false
    }
  }

  const remove = async (id: string) => {
    const undo = await ledger.deleteCashback(id)
    if (!undo) {
      return
    }
    setViewing(null)
    showToast({ text: "Скриншот удалён", action: { label: "Отменить", run: () => undo() } })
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

  const viewed = viewing !== null ? cashbacks[viewing] : undefined

  return (
    <LargeTitle title="Кэшбэк">
      <section class="section">
        {cashbacks.length > 0 && (
          <div class="cashback-list">
            {cashbacks.map((cashback, index) => (
              <button
                type="button"
                class="cashback-shot"
                key={cashback.id}
                aria-label={`Скриншот ${index + 1}`}
                onClick={() => setViewing(index)}
              >
                <img src={cashback.image} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        )}
        <div class="card-list">
          <button type="button" class="row row-button action-row" onClick={() => setAdding(true)}>
            <PlusIcon size={18} />
            <span>Добавить скриншот</span>
          </button>
        </div>
        <p class="section-footer">
          Снимите в банковском приложении условия кэшбэка каждой карты — по ним видно, какой картой платить. Банк меняет
          категории раз в месяц: с наступлением нового месяца скриншоты удалятся, и останется добавить свежие.
        </p>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={onPick} />
        <input ref={gallery} type="file" accept="image/*" hidden onChange={onPick} />
        {adding && (
          <Sheet label="Добавление скриншота" onClose={() => setAdding(false)}>
            {(close) => (
              <div class="sheet-form">
                <div class="sheet-title">Добавить скриншот</div>
                <div class="stacked-actions">
                  <button type="button" class="secondary-button" onClick={() => pick(camera.current)}>
                    Снять скриншот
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
        {viewed && createPortal(
          <div class="photo-viewer" role="dialog" aria-modal="true" aria-label="Просмотр скриншота">
            <img src={viewed.image} alt="" />
            <div class="photo-viewer-actions">
              <button type="button" class="photo-viewer-button" aria-label="Закрыть" onClick={() => setViewing(null)}>
                <CloseIcon size={20} />
              </button>
              <button
                type="button"
                class="photo-viewer-button"
                aria-label="Удалить скриншот"
                onClick={() => void remove(viewed.id)}
              >
                <TrashIcon size={20} />
              </button>
            </div>
          </div>,
          document.body
        )}
      </section>
    </LargeTitle>
  )
}
