import { formatMoney } from "@fin/domain"
import {
  dayLabel,
  type EntriesChoice,
  type EntryPreview,
  type EntryPreviewProblem,
  type Ledger,
  type OperationView,
  type Undo
} from "@fin/ledger"
import { memo } from "preact/compat"
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks"
import type { Sync } from "@fin/sync"
import { CategoryBadge } from "../components/CategoryBadge"
import { CategoryFilter } from "../components/CategoryFilter"
import { CategoryGrid } from "../components/CategoryGrid"
import { EntryHelp } from "../components/EntryHelp"
import { EntryError } from "../components/EntryError"
import { operationTitle } from "../components/OperationBadge"
import { OperationRow } from "../components/OperationRow"
import { RecurringAmountSheet } from "../components/RecurringOperation"
import { Sheet } from "../components/Sheet"
import { SyncBadge } from "../components/SyncBadge"
import { LargeTitle } from "../components/LargeTitle"
import { ArrowUpIcon, SearchIcon, WarningIcon } from "../icons"
import { useAnimatedNumber } from "../animatedNumber"
import { plural } from "../format"
import { navigate, useLedgerVersion } from "../state"
import { limitNotes, showToast } from "../toast"
import { useTabActive } from "../tabActivity"
import { confirmRecurringOperation } from "../helpers"

const problemText: Record<EntryPreviewProblem, string> = {
  "invalid-calculation": "Проверьте знаки и скобки: результат должен быть положительной суммой. Делить на ноль нельзя.",
  "no-amount": "Не вижу сумму — добавьте число, например \"кофе 250\".",
  "no-description": "Добавьте описание — что это было?",
  "no-category": "Выберите категорию."
}

const blockingProblem = (previews: ReadonlyArray<EntryPreview>) => {
  for (let index = 0; index < previews.length; index++) {
    const problem = previews[index]!.problems.find((p) => p !== "no-category")
    if (problem) return { index, problem }
  }
  return null
}

/** Сколько тает поиск при закрытии — совпадает с `fin-sink` у `.search-mode.leaving` в styles.css. */
const SEARCH_CLOSE_MS = 200

const NO_CATEGORIES: ReadonlyArray<string> = []

/** Сколько ждать после последнего нажатия, прежде чем самому предложить выбрать категорию. */
const AUTO_PICK_DELAY_MS = 2500

/**
 * Удаляет операцию с задержкой на анимацию исчезновения. «Отменить» в окне задержки просто не даёт удалить,
 * а после него — возвращает операцию вместе с возвратами.
 */
const useRemoveWithUndo = (ledger: Ledger) => {
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set())
  // одна функция на всё время жизни экрана — иначе каждая строка ленты перерисовывалась бы вместе с ним
  const remove = useCallback(
    (op: OperationView) => {
      let cancelled = false
      setLeaving((prev) => new Set(prev).add(op.id))
      const unmark = () =>
        setLeaving((prev) => {
          const next = new Set(prev)
          next.delete(op.id)
          return next
        })
      const deleted = new Promise<Undo | null>((resolve) =>
        setTimeout(() => {
          unmark()
          resolve(cancelled ? null : ledger.deleteOperation(op.id))
        }, 200)
      )
      showToast({
        text: `${op.pending ? "Пропущено в этом месяце" : "Удалено"}: ${operationTitle(op)}`,
        action: {
          label: "Отменить",
          run: () => {
            cancelled = true
            unmark()
            return deleted.then((undo) => undo?.())
          }
        }
      })
    },
    [ledger]
  )
  return { leaving, remove }
}

/**
 * Экран ввода держит только режим поиска; строка ввода, сумма за период и лента — отдельные
 * компоненты со своим состоянием, чтобы набор текста или открытие поиска не перерисовывали ленту.
 */
export const EntryScreen = ({ ledger, sync }: { ledger: Ledger; sync: Sync }) => {
  // "closing" — поиск ещё виден и тает, лента вернётся, когда он уйдёт
  const [search, setSearch] = useState<"closed" | "open" | "closing">("closed")
  const [composerReveal, setComposerReveal] = useState(false)
  const [query, setQuery] = useState("")
  const [filterCategories, setFilterCategories] = useState<ReadonlyArray<string>>(NO_CATEGORIES)
  const searchInput = useRef<HTMLInputElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const feedScroll = useRef(0)
  const closeTimer = useRef<number>()
  const { leaving, remove } = useRemoveWithUndo(ledger)
  const [editingAmount, setEditingAmount] = useState<OperationView | null>(null)
  const confirm = useCallback((op: OperationView) => {
    void confirmRecurringOperation(ledger, op).then((error) => {
      if (error) showToast({ text: error })
    })
  }, [ledger])
  const hasSeen = useCallback((id: string) => ledger.hasSeenRecurringOperation(id), [ledger])
  const markSeen = useCallback((id: string) => ledger.markRecurringOperationSeen(id), [ledger])

  const searchOpen = search !== "closed"

  useEffect(() => {
    if (search === "open") searchInput.current?.focus({ preventScroll: true })
  }, [search])

  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  const openSearch = () => {
    const screen = searchButton.current?.closest<HTMLElement>(".screen")
    feedScroll.current = screen?.scrollTop ?? 0
    if (screen) screen.scrollTop = 0
    setComposerReveal(false)
    setSearch("open")
  }

  /** Уходит только поиск; обычная лента возвращается к прежней прокрутке. */
  const closeSearch = () => {
    if (search !== "open") return
    searchInput.current?.blur()
    const finish = () => {
      setSearch("closed")
      setQuery("")
      setFilterCategories(NO_CATEGORIES)
      setComposerReveal(true)
      requestAnimationFrame(() => {
        const screen = searchButton.current?.closest<HTMLElement>(".screen")
        if (screen) screen.scrollTop = feedScroll.current
      })
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return finish()
    setSearch("closing")
    closeTimer.current = window.setTimeout(finish, SEARCH_CLOSE_MS)
  }

  return (
    <LargeTitle
      title="Ввод"
      heading={<SpentHero ledger={ledger} />}
      actions={
        <>
          <SyncBadge sync={sync} />
          <button
            type="button"
            ref={searchButton}
            class={`glass-button${search === "open" ? " active" : ""}`}
            aria-label="Поиск"
            aria-pressed={search === "open"}
            onClick={() => (search === "open" ? closeSearch() : search === "closed" && openSearch())}
          >
            <SearchIcon />
          </button>
        </>
      }
    >
      <div hidden={searchOpen}>
        <Composer ledger={ledger} reveal={composerReveal} enabled={!searchOpen} />
      </div>
      {searchOpen && (
        <div class={`search-mode${search === "closing" ? " leaving" : ""}`}>
          <div class="search-bar">
            <label class="search-field">
              <SearchIcon size={17} />
              <input
                ref={searchInput}
                type="search"
                placeholder="Описание или сумма"
                aria-label="Поиск по описанию или сумме"
                value={query}
                onInput={(e) => setQuery(e.currentTarget.value)}
              />
            </label>
            <button type="button" class="text-button" onClick={closeSearch}>
              Отмена
            </button>
          </div>
          <CategoryFilter ledger={ledger} selected={filterCategories} onChange={setFilterCategories} />
        </div>
      )}
      <Feed
        ledger={ledger}
        searching={searchOpen}
        query={query}
        categoryIds={filterCategories}
        leaving={leaving}
        onDelete={remove}
        onConfirm={confirm}
        onEditAmount={setEditingAmount}
        hasSeen={hasSeen}
        markSeen={markSeen}
      />
      {editingAmount && <RecurringAmountSheet ledger={ledger} op={editingAmount} onClose={() => setEditingAmount(null)} details />}
    </LargeTitle>
  )
}

/** Потрачено за текущий период — пересчитывается только при изменении журнала. */
const SpentHero = memo(({ ledger }: { ledger: Ledger }) => {
  useLedgerVersion(ledger)
  const currentPeriod = ledger.dashboard({ mode: ledger.dashboardMode(), offset: 0 })
  const expenses = useAnimatedNumber(currentPeriod.expenses)
  return (
    <button type="button" class="spent-hero" onClick={() => navigate("/dashboard")}>
      <h1 class="visually-hidden">Ввод</h1>
      <span class="spent-hero-label">Потрачено за период</span>
      <span class="spent-hero-value num">{formatMoney(expenses)}</span>
    </button>
  )
})

/** Строка ввода с распознаванием; её состояние живёт здесь, чтобы набор текста не трогал остальной экран. */
const Composer = memo(({ ledger, reveal, enabled }: { ledger: Ledger; reveal: boolean; enabled: boolean }) => {
  const version = useLedgerVersion(ledger)
  const tabActive = useTabActive()
  const active = tabActive && enabled
  const [text, setText] = useState("")
  const [choice, setChoice] = useState<EntriesChoice>({})
  // для какой операции строки открыт выбор категории
  const [pickerFor, setPickerFor] = useState<number | null>(null)
  // шторка выбора сама всплывает, только когда строка дописана и набор затих
  const [autoPick, setAutoPick] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const submitting = useRef(false)
  const [inputFocused, setInputFocused] = useState(false)
  const [caretAtEnd, setCaretAtEnd] = useState(true)
  const input = useRef<HTMLInputElement>(null)
  const pendingChoice = useRef<EntriesChoice | null>(null)

  const previews = ledger.previewEntries(text, choice)
  const first = previews[0]!
  const many = previews.length > 1
  const expenseDescriptions = useMemo(() => ledger.days().flatMap(({ items }) => items
    .filter(({ kind, pending }) => kind === "expense" && !pending)
    .map(({ description }) => description)), [ledger, version])
  const prefix = text.toLocaleLowerCase("ru")
  const matchingDescription = active && !choice.quickName && inputFocused && caretAtEnd && prefix.trim() && !many
    && first.kind === "expense" && first.amount === null && first.problems.includes("no-amount")
    ? expenseDescriptions.find((description) => description.toLocaleLowerCase("ru").startsWith(prefix)
      && /\S/.test(description.charAt(text.length)))
    : undefined
  const completion = matchingDescription?.slice(text.length).split(/\s/, 1)[0]

  const acceptCompletion = () => {
    if (!completion) { return }
    setText(`${text}${completion} `)
    setErrorMessage(null)
    input.current?.focus()
  }
  const has = text.trim() !== ""
  const shortcuts = !has ? ledger.categories("expense").filter((category) => category.quickAlias) : []
  const blocked = blockingProblem(previews)
  const waitingForAmount = choice.quickName && text === `${choice.quickName} `
  const hasError = has && !waitingForAmount && blocked !== null
  const needsPick = (p: EntryPreview) => p.description !== "" && p.categoryId === null
  // без категории отправить можно: отправка откроет выбор категории
  const categoryOf = (p: EntryPreview) =>
    p.categoryId ? ledger.categories(p.kind).find((c) => c.id === p.categoryId) : undefined
  const today = ledger.today()
  const awaiting = previews.findIndex((p) => needsPick(p) && p.problems.every((problem) => problem === "no-category"))
  const picking = !has ? null : (pickerFor ?? (autoPick && awaiting >= 0 ? awaiting : null))
  const picked = picking === null ? undefined : previews[picking]

  useEffect(() => {
    setAutoPick(false)
    if (!active || helpOpen || errorMessage || hasError || awaiting < 0) return
    const timer = window.setTimeout(() => setAutoPick(true), AUTO_PICK_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [text, awaiting, active, helpOpen, errorMessage, hasError])

  // шторка поверх открытой клавиатуры закрыта ею наполовину — убираем клавиатуру
  useEffect(() => {
    if (active && picking !== null) input.current?.blur()
  }, [picking !== null, active])

  const reset = () => {
    setText("")
    setChoice({})
    setPickerFor(null)
    setErrorMessage(null)
  }

  const pick = (index: number, categoryId: string): EntriesChoice => {
    const categoryIds = previews.map((_, i) => (i === index ? categoryId : (choice.categoryIds?.[i] ?? null)))
    const next = { ...choice, categoryIds }
    setChoice(next)
    setErrorMessage(null)
    return next
  }

  const explain = (items: ReadonlyArray<EntryPreview>, index: number, problem: EntryPreviewProblem) =>
    items.length > 1 ? `Операция ${index + 1} ("${items[index]!.description || "без описания"}"): ${problemText[problem]}` : problemText[problem]

  const showError = () => {
    if (!blocked) return
    setPickerFor(null)
    setAutoPick(false)
    setErrorMessage(explain(previews, blocked.index, blocked.problem))
  }

  const add = async (submittedChoice: EntriesChoice = choice) => {
    if (!text.trim() || submitting.current) return
    submitting.current = true
    try {
      const submittedPreviews = ledger.previewEntries(text, submittedChoice)
      const submittedError = blockingProblem(submittedPreviews)
      if (submittedError) {
        setPickerFor(null)
        setAutoPick(false)
        setErrorMessage(explain(submittedPreviews, submittedError.index, submittedError.problem))
        return
      }
      const submittedFirst = submittedPreviews[0]!
      const result = await ledger.submitEntries(text, submittedChoice)
      if (!result.ok) {
        const problem = result.problems[0]!
        // без категории открывается выбор — он сам и есть объяснение
        if (problem === "no-category") setPickerFor(result.index)
        else setErrorMessage(explain(submittedPreviews, result.index, problem))
        return
      }
      const ops = result.operations
      let done: string
      if (ops.length > 1) {
        const total = ops.reduce((sum, op) => sum + (op.kind === "expense" ? op.amount : 0), 0)
        const count = `${ops.length} ${plural(ops.length, "операция", "операции", "операций")}`
        done = total > 0 ? `Добавлено: ${count} · ${formatMoney(total, { sign: "−" })}` : `Добавлено: ${count}`
      } else {
        const op = ops[0]!
        const taught = submittedFirst.categorySource === "manual"
        // строка ввода создаёт только расходы и доходы — у них категория есть всегда
        const category = op.category!.name
        done = taught ? `Запомнил: "${op.description}" → ${category}` : `Добавлено: ${op.description} · ${category}`
      }
      // «Отменить» удаляет всё сохранённое строкой и возвращает её в поле — поправить опечатку и сохранить заново
      const line = text
      const lineChoice = submittedChoice
      showToast({
        text: done,
        notes: limitNotes(result.warnings),
        action: {
          label: "Отменить",
          run: () => {
            // фокус — прямо в нажатии, иначе телефон не откроет клавиатуру
            input.current?.focus()
            return result.undo().then((outcome) => {
              if (!outcome.ok) return outcome
              setText(line)
              setChoice(lineChoice)
              setErrorMessage(null)
              return outcome
            })
          }
        }
      })
      reset()
    } finally {
      submitting.current = false
    }
  }

  const finishPicker = () => {
    setPickerFor(null)
    setAutoPick(false)
    const nextChoice = pendingChoice.current
    pendingChoice.current = null
    if (nextChoice) void add(nextChoice)
  }
  const signed = (p: EntryPreview) => formatMoney(p.amount!, { sign: p.kind === "income" ? "+" : "−" })
  const sameDate = previews.every((p) => p.date === first.date)
  const dateChip = (
    <label class="chip">
      <span>{sameDate ? dayLabel(first.date, today) : "Разные дни"}</span>
      <input
        type="date"
        aria-label={many ? "Дата всех операций" : "Дата операции"}
        value={first.date}
        max={today}
        onChange={(e) => {
          const date = e.currentTarget.value
          if (date) setChoice({ ...choice, date })
        }}
      />
    </label>
  )
  const expenses = previews.reduce((sum, p) => sum + (p.kind === "expense" ? (p.amount ?? 0) : 0), 0)

  return (
    <div class={`composer${reveal ? " reveal" : ""}`}>
      <div class={`composer-field${has ? " filled" : ""}`}>
        <div class="line-input-wrap">
          <input
            ref={input}
            id="line"
            aria-label="Что потратил или получил?"
            aria-invalid={hasError || undefined}
            class="line-input"
            inputMode={choice.quickName ? "decimal" : "text"}
            type="text"
            placeholder="футболка 1500"
            autocomplete="off"
            autocapitalize="off"
            enterKeyHint="done"
            value={text}
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            onSelect={({ currentTarget }) => {
              setCaretAtEnd(currentTarget.selectionStart === text.length && currentTarget.selectionEnd === text.length)
            }}
            onInput={(e) => {
              const value = e.currentTarget.value
              setText(value)
              setCaretAtEnd(e.currentTarget.selectionStart === value.length)
              setErrorMessage(null)
              if (!value.trim()) {
                setChoice({})
                setPickerFor(null)
              } else if (choice.quickName && !value.startsWith(`${choice.quickName} `)) {
                setChoice({ date: choice.date })
              }
            }}
            onKeyDown={(e) => {
              if (e.isComposing) return
              if (e.key === "Tab" && !e.shiftKey && completion
                && e.currentTarget.selectionStart === text.length && e.currentTarget.selectionEnd === text.length) {
                e.preventDefault()
                acceptCompletion()
              }
              if (e.key === "Enter") {
                e.preventDefault()
                void add()
              }
            }}
          />
          {completion && (
            <div class="line-completion">
              <span aria-hidden="true">{text}</span>
              <button
                type="button"
                tabIndex={-1}
                aria-label={text + completion}
                onMouseDown={(e) => e.preventDefault()}
                onClick={acceptCompletion}
              >
                {completion}
              </button>
            </div>
          )}
        </div>
        {!inputFocused && text === "" && (
          <button
            type="button"
            class="entry-help-icon"
            aria-label="Примеры ввода"
            aria-haspopup="dialog"
            aria-expanded={helpOpen}
            onClick={() => setHelpOpen(true)}
          >
            <span aria-hidden="true">?</span>
          </button>
        )}
        {hasError ? (
          <button
            type="button"
            class="entry-error-trigger"
            aria-label="Ошибка ввода"
            aria-haspopup="dialog"
            aria-expanded={errorMessage !== null}
            onClick={showError}
          >
            <WarningIcon />
          </button>
        ) : has && !waitingForAmount && (
          <button type="button" class="send-button" aria-label="Добавить" onClick={() => void add()}>
            <ArrowUpIcon />
          </button>
        )}
      </div>
      {shortcuts.length > 0 && (
        <div class="quick-expenses">
          {shortcuts.map(({ id, name, quickAlias }) => (
            <button
              key={id}
              type="button"
              class="chip"
              aria-label={`${quickAlias}: ${name}`}
              onClick={() => {
                const field = input.current
                if (!field) { return }
                const prefix = `${name} `
                setText(prefix)
                setChoice({ categoryIds: [id], quickName: name })
                field.inputMode = "decimal"
                field.value = prefix
                field.focus()
                field.setSelectionRange(prefix.length, prefix.length)
              }}
            >
              {quickAlias}
            </button>
          ))}
        </div>
      )}
      {has && many ? (
        <div class="recognized-many">
          <div class="card-list">
            {previews.map((p, i) => {
              const category = categoryOf(p)
              return (
                <button type="button" class="row row-button recognized-row" key={i} onClick={() => setPickerFor(i)}>
                  <CategoryBadge category={category ?? { color: "gray", icon: "dots", name: "" }} size={32} />
                  <span class="row-main">
                    <span class="row-title">{p.description || "что это?"}</span>
                    <span class="row-sub">
                      {category ? category.name : <span class="missing">Категория?</span>}
                      {!sameDate && ` · ${dayLabel(p.date, today)}`}
                    </span>
                  </span>
                  <span class={`op-amount num ${p.kind}`}>{p.amount ? signed(p) : "сумма?"}</span>
                </button>
              )
            })}
          </div>
          <div class="recognized">
            {dateChip}
            <span class="amount-preview num">{expenses > 0 ? formatMoney(expenses, { sign: "−" }) : ""}</span>
          </div>
        </div>
      ) : has ? (
        <div class="recognized">
          <button type="button" class="chip" onClick={() => setPickerFor(pickerFor === null ? 0 : null)}>
            <CategoryBadge category={categoryOf(first) ?? { color: "gray", icon: "dots", name: "" }} size={22} />
            <span>{categoryOf(first)?.name ?? "Категория?"}</span>
          </button>
          {dateChip}
          <span class={`amount-preview num ${first.kind}`}>{first.amount ? signed(first) : "сумма?"}</span>
        </div>
      ) : null}
      {active && helpOpen && <EntryHelp onClose={() => setHelpOpen(false)} />}
      {active && !helpOpen && !errorMessage && picking !== null && picked && (
        <Sheet
          key={`category-${picking}`}
          label="Выбор категории"
          onClose={finishPicker}
        >
          {(close) => (
            <div class="picker">
              <div class="sheet-title">
                {needsPick(picked) || many
                  ? `Куда отнести «${picked.description}»?`
                  : picked.kind === "income"
                    ? "Категория дохода"
                    : "Категория расхода"}
              </div>
              <CategoryGrid
                categories={ledger.categories(picked.kind)}
                selected={picked.categoryId}
                onPick={(categoryId) => {
                  pendingChoice.current = pick(picking, categoryId)
                  close()
                }}
              />
              {needsPick(picked) && <div class="hint">Выбор запомнится — в следующий раз подставлю сам.</div>}
            </div>
          )}
        </Sheet>
      )}
      {active && errorMessage && (
        <EntryError
          message={errorMessage}
          onClose={() => setErrorMessage(null)}
        />
      )}
    </div>
  )
})

/**
 * Лента по дням — и обычная, и результаты поиска. Один и тот же экземпляр в обоих режимах:
 * при открытии поиска с пустым запросом строки не пересоздаются и сохраняют состояние свайпа.
 */
const Feed = memo(
  ({
    ledger,
    searching,
    query,
    categoryIds,
    leaving,
    onDelete,
    onConfirm,
    onEditAmount,
    hasSeen,
    markSeen
  }: {
    ledger: Ledger
    searching: boolean
    query: string
    categoryIds: ReadonlyArray<string>
    leaving: ReadonlySet<string>
    onDelete: (op: OperationView) => void
    onConfirm: (op: OperationView) => void
    onEditAmount: (op: OperationView) => void
    hasSeen: (id: string) => boolean
    markSeen: (id: string) => Promise<void>
  }) => {
    const version = useLedgerVersion(ledger)
    // подписи дней («Сегодня», «Вчера») зависят от даты — пересчитываем и при её смене
    const today = ledger.today()
    const found = useMemo(
      () => (searching ? ledger.search(query, categoryIds) : null),
      [ledger, version, today, searching, query, categoryIds]
    )
    const all = useMemo(() => (searching ? null : ledger.days()), [ledger, version, today, searching])
    const days = found?.days ?? all ?? []

    return (
      <div class="feed">
        <div class="days">
          {found && (
            <div class="search-summary">
              {found.count} {plural(found.count, "операция", "операции", "операций")} · {formatMoney(found.total)}
            </div>
          )}
          {days.length === 0 ? (
            <div class="empty">{found ? "Ничего не нашлось" : "Пока нет операций. Введите расход или доход строкой выше — здесь появится ваша лента."}</div>
          ) : (
            days.map((day) => (
              <section class="day" key={day.date}>
                <div class="day-head">
                  <span>{day.label}</span>
                  {!found && <span class="num">{day.expenseTotal > 0 ? formatMoney(day.expenseTotal, { sign: "−" }) : ""}</span>}
                </div>
                <div class="card-list">
                  {day.items.map((op) => (
                    <OperationRow key={op.id} op={op} onDelete={onDelete} onConfirm={onConfirm}
                      onEditAmount={onEditAmount} hasSeen={hasSeen} markSeen={markSeen} leaving={leaving.has(op.id)} />
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    )
  }
)
