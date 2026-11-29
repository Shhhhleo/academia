"use client"

import { useState, useTransition } from "react"
import { Loader2, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { useShell } from "@/components/app/shell-context"
import { FormField, FormMessage } from "@/components/forms/form-field"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { deleteStudySession, logStudySession, saveStudyGoals } from "@/lib/data/planner-actions"
import type { StudySession } from "@/lib/data/types"
import { formatMinutes } from "@/lib/study/streak"
import { cn } from "@/lib/utils"

/** Log a session after the fact: subject, day, hours and minutes. Lives in the timer's "Log a past session" disclosure. */
export function LogSessionForm({ today }: { today: string }) {
  const { subjects } = useShell()
  const [subjectId, setSubjectId] = useState("")
  const [date, setDate] = useState(today)
  const [hours, setHours] = useState("0")
  const [mins, setMins] = useState("45")
  const [note, setNote] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string>()
  const [pending, start] = useTransition()

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const minutes = (Number(hours) || 0) * 60 + (Number(mins) || 0)
    start(async () => {
      const r = await logStudySession({ subjectId: subjectId || null, studiedOn: date, minutes, note: note || null })
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {})
        setFormError(r.error)
        return
      }
      setErrors({})
      setFormError(undefined)
      setNote("")
      toast.success(`Logged ${formatMinutes(minutes)}`)
    })
  }

  return (
    <form onSubmit={submit} aria-label="Log a past session" className="grid gap-4" noValidate>
      <FormMessage status="error" message={formError} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="ls-subject" label="Subject">
          {(p) => (
            <NativeSelect {...p} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">General study</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id="ls-date" label="Day" error={errors.studiedOn}>
          {(p) => <Input {...p} type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />}
        </FormField>
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-sm leading-none font-medium">How long</legend>
          <div className="grid grid-cols-2 gap-2">
            <NativeSelect
              aria-label="Hours"
              aria-invalid={errors.minutes ? true : undefined}
              aria-describedby={errors.minutes ? "ls-minutes-error" : undefined}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              className="font-mono"
            >
              {Array.from({ length: 13 }, (_, i) => (
                <option key={i} value={i}>
                  {i} h
                </option>
              ))}
            </NativeSelect>
            <NativeSelect
              aria-label="Minutes"
              aria-invalid={errors.minutes ? true : undefined}
              aria-describedby={errors.minutes ? "ls-minutes-error" : undefined}
              value={mins}
              onChange={(e) => setMins(e.target.value)}
              className="font-mono"
            >
              {Array.from({ length: 12 }, (_, i) => i * 5).map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </NativeSelect>
          </div>
          {errors.minutes && (
            <p id="ls-minutes-error" className="mt-1.5 text-xs font-medium text-destructive">
              {errors.minutes}
            </p>
          )}
        </fieldset>
        <FormField id="ls-note" label="Note (optional)">
          {(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Past paper 2, question 3" />}
        </FormField>
      </div>
      <Button type="submit" size="lg" className="h-10 sm:justify-self-start sm:px-5" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden="true" />} Log session
      </Button>
    </form>
  )
}

const DAILY = [15, 30, 45, 60, 90, 120, 180, 240]
const WEEKLY = [0, 120, 180, 300, 420, 600, 840, 1200]
const withCurrent = (options: number[], current: number) => (options.includes(current) ? options : [...options, current].sort((a, b) => a - b))

/** "Edit goals" popover. The daily goal drives the streak; the weekly target drives the weekly bar. */
export function EditGoals({ daily, weekly }: { daily: number; weekly: number }) {
  const [open, setOpen] = useState(false)
  const [d, setD] = useState(String(daily))
  const [w, setW] = useState(String(weekly))
  const [pending, start] = useTransition()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn(buttonVariants({ variant: "link", size: "sm" }), "px-0")}>Edit goals</PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-3 p-4">
        <PopoverHeader>
          <PopoverTitle>Study goals</PopoverTitle>
          <PopoverDescription>Hit the daily goal every day to keep your streak.</PopoverDescription>
        </PopoverHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            start(async () => {
              const r = await saveStudyGoals({ daily: Number(d), weekly: Number(w) })
              if (!r.ok) return void toast.error(r.error)
              toast.success("Study goals saved")
              setOpen(false)
            })
          }}
        >
          <label className="grid gap-1.5 text-sm font-medium">
            Study every day for
            <NativeSelect value={d} onChange={(e) => setD(e.target.value)}>
              {withCurrent(DAILY, daily).map((m) => (
                <option key={m} value={m}>
                  {formatMinutes(m)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Weekly target
            <NativeSelect value={w} onChange={(e) => setW(e.target.value)}>
              {withCurrent(WEEKLY, weekly).map((m) => (
                <option key={m} value={m}>
                  {m === 0 ? "No weekly target" : formatMinutes(m)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <Button type="submit" className="h-9" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden="true" />} Save goals
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

/** Deletes straight away; the toast offers Undo, which logs the same session again. */
export function DeleteSessionButton({
  session,
  label,
}: {
  session: Pick<StudySession, "id" | "subject_id" | "studied_on" | "minutes" | "note" | "started_at">
  label: string
}) {
  const [pending, start] = useTransition()
  const restore = async () => {
    const r = await logStudySession({
      subjectId: session.subject_id,
      studiedOn: session.studied_on,
      minutes: session.minutes,
      note: session.note,
      startedAt: session.started_at ? new Date(session.started_at).toISOString() : null,
    })
    if (!r.ok) toast.error(r.error)
  }
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await deleteStudySession(session.id)
          if (!r.ok) return void toast.error(r.error)
          toast("Session deleted", { action: { label: "Undo", onClick: () => void restore() } })
        })
      }
      className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
      aria-label={label}
    >
      {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Trash2 className="size-3.5" aria-hidden="true" />}
    </button>
  )
}
