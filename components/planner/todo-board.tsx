"use client"

import { useOptimistic, useRef, useState, useTransition } from "react"
import Link from "next/link"
import { ChevronRight, CircleCheckBig, ListTodo, Plus } from "lucide-react"
import { toast } from "sonner"
import { EmptyState } from "@/components/app/empty-state"
import { useShell } from "@/components/app/shell-context"
import { Button } from "@/components/ui/button"
import { clearCompletedTodos, deleteTodo, saveTodo, setTodoDone } from "@/lib/data/planner-actions"
import type { Todo } from "@/lib/data/types"
import { addDays, localDay } from "@/lib/study/streak"
import { cn } from "@/lib/utils"
import { BUCKETS, bucketOf, byDue } from "./todo-buckets"
import { LEAVE_HOLD_MS, TodoOptions, TodoRow, type TodoDraft } from "./todo-row"

type Patch =
  | { type: "add" | "save"; todo: Todo }
  | { type: "done"; id: string; at: string | null }
  | { type: "remove"; id: string }
  | { type: "clear" }

function applyPatch(state: Todo[], patch: Patch): Todo[] {
  switch (patch.type) {
    case "add":
      return [...state, patch.todo]
    case "save":
      return state.map((t) => (t.id === patch.todo.id ? patch.todo : t))
    case "done":
      return state.map((t) => (t.id === patch.id ? { ...t, done_at: patch.at } : t))
    case "remove":
      return state.filter((t) => t.id !== patch.id)
    case "clear":
      return state.filter((t) => !t.done_at)
  }
}

const BLANK: TodoDraft = { title: "", due: "", subjectId: "", priority: 1 }
/** Hold, then the 220ms fold of `.collapsible`, plus a little slack. */
const LEAVE_MS = LEAVE_HOLD_MS + 280
const DONE_SHOWN = 50

export function TodoBoard({ todos, today }: { todos: Todo[]; today: string }) {
  const { profile } = useShell()
  const [optimistic, setOptimistic] = useOptimistic(todos, applyPatch)
  const [draft, setDraft] = useState(BLANK)
  const [expanded, setExpanded] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set())
  const [, start] = useTransition()
  const titleInput = useRef<HTMLInputElement>(null)

  const finished = optimistic
    .filter((t): t is Todo & { done_at: string } => t.done_at != null)
    .sort((a, b) => b.done_at.localeCompare(a.done_at))
  const done = finished.filter((t) => !leaving.has(t.id))
  const waiting = optimistic.filter((t) => t.done_at == null)
  // A task that was just ticked stays in its group until its row has folded away.
  const listed = optimistic.filter((t) => t.done_at == null || leaving.has(t.id)).sort(byDue)
  const groups = BUCKETS.map((b) => ({ ...b, items: listed.filter((t) => bucketOf(t.due_on, today) === b.id) })).filter((g) => g.items.length > 0)

  const dueNow = waiting.filter((t) => t.due_on != null && t.due_on <= today).length
  const overdue = waiting.filter((t) => t.due_on != null && t.due_on < today).length
  let doneToday = 0
  let doneWeek = 0
  const weekStart = addDays(today, -6)
  for (const t of finished) {
    const day = localDay(new Date(t.done_at), profile.timezone)
    if (day < weekStart) break // newest first, so everything after this is older
    doneWeek++
    if (day >= today) doneToday++
  }
  const planned = doneToday + dueNow
  const hasItems = optimistic.length > 0

  const add = (e: React.FormEvent) => {
    e.preventDefault()
    const title = draft.title.trim()
    if (!title) return
    const fields = { title, dueOn: draft.due || null, subjectId: draft.subjectId || null, priority: draft.priority }
    const now = new Date().toISOString()
    setDraft({ ...draft, title: "", due: "" })
    titleInput.current?.focus()
    start(async () => {
      setOptimistic({
        type: "add",
        todo: { id: `tmp-${crypto.randomUUID()}`, user_id: profile.id, title, notes: null, due_on: fields.dueOn, subject_id: fields.subjectId, priority: fields.priority, done_at: null, created_at: now },
      })
      const r = await saveTodo(fields)
      if (r.ok) return
      toast.error(r.fieldErrors?.title ?? r.error)
      setDraft((d) => (d.title ? d : { ...d, title })) // hand the text back so it is not lost
    })
  }

  const save = (next: Todo) =>
    start(async () => {
      setOptimistic({ type: "save", todo: next })
      // notes are passed through: saveTodo would otherwise clear them
      const r = await saveTodo({ id: next.id, title: next.title, notes: next.notes, dueOn: next.due_on, subjectId: next.subject_id, priority: next.priority })
      if (!r.ok) toast.error(r.fieldErrors?.title ?? r.error)
    })

  const setDone = (t: Todo, isDone: boolean) =>
    start(async () => {
      setOptimistic({ type: "done", id: t.id, at: isDone ? new Date().toISOString() : null })
      const r = await setTodoDone(t.id, isDone)
      if (!r.ok) toast.error(r.error)
      else if (isDone) toast.success(`Done: ${t.title}`, { action: { label: "Undo", onClick: () => setDone(t, false) } })
    })

  const toggle = (t: Todo) => {
    if (leaving.has(t.id)) return
    if (t.done_at) return setDone(t, false)
    setLeaving((s) => new Set(s).add(t.id))
    window.setTimeout(() => {
      // Keyboard focus would be lost with the row, so pass it to a neighbour first.
      const row = document.getElementById(`todo-${t.id}`)
      if (row?.contains(document.activeElement)) {
        const neighbour = (row.nextElementSibling ?? row.previousElementSibling)?.querySelector<HTMLElement>("[role=checkbox]")
        ;(neighbour ?? titleInput.current)?.focus()
      }
      setLeaving((s) => new Set([...s].filter((id) => id !== t.id)))
    }, LEAVE_MS)
    setDone(t, true)
  }

  const restore = (t: Todo) =>
    start(async () => {
      const r = await saveTodo({ title: t.title, notes: t.notes, dueOn: t.due_on, subjectId: t.subject_id, priority: t.priority })
      if (!r.ok) return void toast.error(r.error)
      if (t.done_at) await setTodoDone(r.id, true)
    })

  const remove = (t: Todo) =>
    start(async () => {
      setOptimistic({ type: "remove", id: t.id })
      const r = await deleteTodo(t.id)
      if (!r.ok) return void toast.error(r.error)
      toast(`Deleted: ${t.title}`, { action: { label: "Undo", onClick: () => restore(t) } })
    })

  const clear = () =>
    start(async () => {
      setOptimistic({ type: "clear" })
      const r = await clearCompletedTodos()
      if (!r.ok) toast.error(r.error)
    })

  const row = (t: Todo) => <TodoRow key={t.id} todo={t} today={today} leaving={leaving.has(t.id)} onToggle={toggle} onSave={save} onDelete={remove} />

  return (
    <div className="flex flex-col gap-5 lg:grid lg:grid-cols-3 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-6">
      <form
        onSubmit={add}
        onFocus={() => setExpanded(true)}
        className={cn(
          "order-1 rounded-[var(--radius-card)] border bg-card shadow-card transition-[border-color,box-shadow] duration-150 has-[#todo-title:focus-visible]:border-ring has-[#todo-title:focus-visible]:ring-2 has-[#todo-title:focus-visible]:ring-ring/25 lg:col-start-1 lg:row-start-1",
          hasItems ? "lg:col-span-2" : "lg:col-span-3",
        )}
      >
        <div className="flex items-center gap-2 py-2 pr-2 pl-4">
          <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <label htmlFor="todo-title" className="sr-only">
            New task
          </label>
          <input
            id="todo-title"
            ref={titleInput}
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            placeholder="Add a task and press Enter"
            maxLength={200}
            autoComplete="off"
            enterKeyHint="done"
            className="h-10 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          />
          <Button type="submit" size="lg" className="h-9 px-4" disabled={!draft.title.trim()}>
            Add
          </Button>
        </div>
        {/* Opens on first focus and stays open, so the list below never jumps while you aim at it. */}
        <div className="collapsible" data-open={expanded} inert={!expanded}>
          <div>
            <div className="border-t px-4 py-3">
              <TodoOptions value={draft} onChange={(patch) => setDraft({ ...draft, ...patch })} today={today} />
            </div>
          </div>
        </div>
      </form>

      {/* One column on small screens (summary above the list, Done below it); a side rail from lg up. */}
      <div className="contents lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:block lg:space-y-4">
        {hasItems && (
          <section aria-label="Progress" className="order-2 rounded-[var(--radius-card)] border bg-card p-4 shadow-card">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-medium">
                <span className="font-mono tabular">{doneToday}</span> done today
              </p>
              <p className="text-xs text-muted-foreground">{dueNow ? `${dueNow} still due` : "Nothing due today"}</p>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div
                className={cn("h-full rounded-full transition-[width,background-color] duration-300 ease-out", planned > 0 && dueNow === 0 ? "bg-success" : "bg-primary")}
                style={{ width: `${planned ? Math.round((doneToday / planned) * 100) : 0}%` }}
              />
            </div>
            <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
              <Stat label="Open" value={waiting.length} />
              {overdue > 0 && <Stat label="Overdue" value={overdue} className="text-decline-text" />}
              <Stat label="Done in 7 days" value={doneWeek} />
            </dl>
          </section>
        )}

        {done.length > 0 && (
          <section aria-label="Done" className="order-4 rounded-[var(--radius-card)] border bg-card shadow-card">
            <h2 className="text-sm font-semibold">
              <button
                type="button"
                aria-expanded={showDone}
                aria-controls="todo-done"
                onClick={() => setShowDone((v) => !v)}
                className="flex w-full items-center gap-2 rounded-[var(--radius-card)] px-4 py-3 text-left hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ChevronRight className={cn("size-4 text-muted-foreground transition-transform duration-200", showDone && "rotate-90")} aria-hidden="true" />
                Done
                {/* keyed so the count pops when a finished task lands here */}
                <span key={done.length} className="anim-pop inline-block font-mono text-xs font-normal tabular text-muted-foreground">
                  {done.length}
                </span>
              </button>
            </h2>
            <div id="todo-done" className="collapsible" data-open={showDone} inert={!showDone}>
              <div>
                <ul role="list" className="border-t p-2">
                  {done.slice(0, DONE_SHOWN).map(row)}
                </ul>
                <div className="flex items-center justify-between gap-3 border-t py-1.5 pr-2 pl-4 text-xs text-muted-foreground">
                  <span>{done.length > DONE_SHOWN ? `Showing the latest ${DONE_SHOWN}` : "Untick a task to reopen it"}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={clear}>
                    Clear done
                  </Button>
                </div>
              </div>
            </div>
          </section>
        )}
      </div>

      <div className={cn("order-3 lg:col-start-1 lg:row-start-2", hasItems ? "lg:col-span-2" : "lg:col-span-3")}>
        {groups.length > 0 ? (
          <div className="rounded-[var(--radius-card)] border bg-card shadow-card">
            {groups.map((g) => (
              <section key={g.id} aria-labelledby={`todo-group-${g.id}`} className="border-t px-2 pt-3 pb-2 first:border-t-0">
                <h2 id={`todo-group-${g.id}`} className={cn("flex items-baseline gap-2 px-2 pb-1 text-sm font-semibold", g.id === "overdue" && "text-decline-text")}>
                  {g.title}
                  <span className="font-mono text-xs font-normal tabular text-muted-foreground">{g.items.length}</span>
                </h2>
                <ul role="list">{g.items.map(row)}</ul>
              </section>
            ))}
          </div>
        ) : hasItems ? (
          <EmptyState icon={CircleCheckBig} title="All done" description="Nothing left on your list. Add the next task when it comes up." />
        ) : (
          <EmptyState
            icon={ListTodo}
            title="Nothing on your list yet"
            description={
              <>
                Add homework, revision or a form to hand in. Give a task a due date and it shows up in your{" "}
                <Link href="/brief" className="font-medium text-primary hover:underline">
                  Daily Brief
                </Link>{" "}
                on the day.
              </>
            }
          />
        )}
      </div>
    </div>
  )
}

function Stat({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt>{label}</dt>
      <dd className={cn("font-mono font-medium tabular text-foreground", className)}>{value}</dd>
    </div>
  )
}
