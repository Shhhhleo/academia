"use client"

import { useRef, useState } from "react"
import { CalendarDays, Flag, Pencil, Trash2 } from "lucide-react"
import { useShell } from "@/components/app/shell-context"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import type { Todo } from "@/lib/data/types"
import { addDays } from "@/lib/study/streak"
import { cn } from "@/lib/utils"
import { dueLabel } from "./todo-buckets"

export type TodoDraft = { title: string; due: string; subjectId: string; priority: number }

const PRIORITY = ["Low", "Normal", "High"]

/** A finished task holds for this long (tick, strike-through) before its row folds away. */
export const LEAVE_HOLD_MS = 240

const CHIP =
  "h-9 shrink-0 rounded-full border px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none aria-pressed:border-primary aria-pressed:bg-primary-soft aria-pressed:text-primary"

const ICON_BUTTON =
  "grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [@media(hover:none)]:size-9"

/** Due date, subject and priority. Shared by the quick-add row and the inline editor. */
export function TodoOptions({ value, onChange, today }: { value: TodoDraft; onChange: (patch: Partial<TodoDraft>) => void; today: string }) {
  const { subjects } = useShell()
  const quick = [
    { label: "Today", day: today },
    { label: "Tomorrow", day: addDays(today, 1) },
  ]
  // Sized by its own width, not the viewport: one line when there is room, otherwise the due date on top and the two selects below.
  return (
    <div className="@container">
      <div className="grid grid-cols-2 gap-2 @[38rem]:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]">
        <div role="group" aria-label="Due date" className="col-span-2 flex items-center gap-2 @[38rem]:col-span-1">
          {quick.map((q) => (
            <button key={q.label} type="button" aria-pressed={value.due === q.day} onClick={() => onChange({ due: value.due === q.day ? "" : q.day })} className={CHIP}>
              {q.label}
            </button>
          ))}
          <div className="min-w-0 flex-1 @[38rem]:w-36 @[38rem]:flex-none">
            <Input type="date" aria-label="Pick a due date" value={value.due} onChange={(e) => onChange({ due: e.target.value })} />
          </div>
        </div>
        <NativeSelect aria-label="Subject" value={value.subjectId} onChange={(e) => onChange({ subjectId: e.target.value })}>
          <option value="">No subject</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Priority" value={value.priority} onChange={(e) => onChange({ priority: Number(e.target.value) })}>
          {PRIORITY.map((label, v) => (
            <option key={label} value={v}>
              {label} priority
            </option>
          ))}
        </NativeSelect>
      </div>
    </div>
  )
}

export function TodoRow({
  todo: t,
  today,
  leaving = false,
  onToggle,
  onSave,
  onDelete,
}: {
  todo: Todo
  today: string
  /** Just ticked off: shown as done while the row folds away. */
  leaving?: boolean
  onToggle: (t: Todo) => void
  onSave: (t: Todo) => void
  onDelete: (t: Todo) => void
}) {
  const { subjects } = useShell()
  const [draft, setDraft] = useState<TodoDraft | null>(null)
  const editButton = useRef<HTMLButtonElement>(null)

  const subject = t.subject_id ? subjects.find((s) => s.id === t.subject_id) : undefined
  const done = Boolean(t.done_at) || leaving
  // A row in the Done list. A leaving row keeps its details and buttons so nothing reflows mid-exit.
  const settled = done && !leaving
  const saving = t.id.startsWith("tmp-")
  const due = settled ? null : dueLabel(t.due_on, today)
  const overdue = t.due_on != null && t.due_on < today
  const hold = leaving ? { transitionDelay: `${LEAVE_HOLD_MS}ms` } : undefined

  const closeEdit = () => {
    setDraft(null)
    requestAnimationFrame(() => editButton.current?.focus())
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const title = draft?.title.trim()
    if (!draft || !title) return
    onSave({ ...t, title, due_on: draft.due || null, subject_id: draft.subjectId || null, priority: draft.priority })
    closeEdit()
  }

  return (
    <li id={`todo-${t.id}`} className="collapsible" data-open={!leaving} style={hold}>
      <div>
        {draft ? (
          <form
            onSubmit={submit}
            onKeyDown={(e) => {
              if (e.key === "Escape") closeEdit()
            }}
            aria-label={`Edit “${t.title}”`} className="grid gap-3 px-2 py-3">
            <Input autoFocus aria-label="Task" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={200} />
            <TodoOptions value={draft} onChange={(patch) => setDraft({ ...draft, ...patch })} today={today} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={closeEdit}>
                Cancel
              </Button>
              <Button type="submit" disabled={!draft.title.trim()}>
                Save
              </Button>
            </div>
          </form>
        ) : (
          <div
            className={cn(
              "group flex items-start gap-3 rounded-lg px-2 py-[var(--row-pad)] transition-[opacity,background-color] duration-200 hover:bg-accent/50",
              saving && "anim-in",
              leaving && "opacity-0",
            )}
            style={hold}
          >
            <Checkbox
              checked={done}
              disabled={saving}
              onCheckedChange={() => onToggle(t)}
              aria-label={`Mark “${t.title}” as ${done ? "not done" : "done"}`}
              className="size-5 rounded-full border-muted-foreground transition-[background-color,border-color,scale] duration-150 after:-inset-x-3 after:-inset-y-3 hover:border-primary active:scale-90 [&_[data-slot=checkbox-indicator]]:[animation:pop-in_200ms_var(--ease-out)_both]"
            />
            <div className="min-w-0 flex-1">
              <p className={cn("text-sm font-medium break-words transition-colors duration-150", done && "text-muted-foreground line-through")}>{t.title}</p>
              {(due || subject || t.priority !== 1) && (
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                  {due && (
                    <span className={cn("inline-flex items-center gap-1", overdue && "font-medium text-decline-text")}>
                      <CalendarDays className="size-3" aria-hidden="true" />
                      {due}
                    </span>
                  )}
                  {subject && (
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: subject.color }} aria-hidden="true" />
                      <span className="truncate">{subject.name}</span>
                    </span>
                  )}
                  {t.priority !== 1 && (
                    <span className={cn("inline-flex items-center gap-1", t.priority === 2 && !settled && "text-warning-text")}>
                      <Flag className="size-3" aria-hidden="true" />
                      {PRIORITY[t.priority] ?? "Normal"}
                    </span>
                  )}
                </p>
              )}
            </div>
            {!saving && (
              <div
                className={cn(
                  "-my-1.5 flex shrink-0 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100",
                  leaving && "invisible",
                )}
              >
                {!settled && (
                  <button
                    ref={editButton}
                    type="button"
                    onClick={() => setDraft({ title: t.title, due: t.due_on ?? "", subjectId: t.subject_id ?? "", priority: t.priority })}
                    aria-label={`Edit “${t.title}”`}
                    className={ICON_BUTTON}
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                  </button>
                )}
                <button type="button" onClick={() => onDelete(t)} aria-label={`Delete “${t.title}”`} className={ICON_BUTTON}>
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  )
}
