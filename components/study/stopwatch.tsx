"use client"

import { useEffect, useId, useMemo, useRef, useState, useTransition, type ReactNode } from "react"
import { Check, ChevronDown, CircleCheck, Flame, Hourglass, Loader2, Pause, Play, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import { useShell } from "@/components/app/shell-context"
import { ProgressRing } from "@/components/charts/progress-ring"
import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { logStudySession } from "@/lib/data/planner-actions"
import { formatMinutes, localDay, type StreakInfo } from "@/lib/study/streak"
import { cn } from "@/lib/utils"
import { EMPTY, elapsedMs, formatClock, useStopwatchState, writeStopwatch } from "./stopwatch-store"
import { EditGoals, LogSessionForm } from "./study-forms"

/**
 * The Study Log's primary zone: a pausable timer inside today's goal ring, with streak, today and week beside it.
 * Stopping logs the time as a study session for the chosen subject.
 */
export function Stopwatch({
  today,
  goal,
  weeklyGoal,
  weekMinutes,
  streak,
}: {
  today: string
  goal: number
  weeklyGoal: number
  weekMinutes: number
  streak: StreakInfo
}) {
  const { subjects, profile } = useShell()
  const state = useStopwatchState()
  const [now, setNow] = useState(0)
  const [pending, start] = useTransition()
  const [manualOpen, setManualOpen] = useState(false)
  const manualId = useId()
  const toggleRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!state.running) return
    const tick = () => setNow(Date.now())
    const t = setInterval(tick, 250)
    tick()
    return () => clearInterval(t)
  }, [state.running])

  const ms = elapsedMs(state, now || state.runStartedAt || 0)
  const clock = formatClock(ms)
  const mode = state.running ? "running" : state.accumulatedMs > 0 ? "paused" : "idle"

  useEffect(() => {
    if (!state.running) return
    const base = document.title
    document.title = `${clock} · Studying`
    return () => {
      document.title = base
    }
  }, [state.running, clock])

  // The unlogged session counts toward today only if it would be logged to today.
  const countsToday = useMemo(
    () => !state.firstStartedAt || localDay(new Date(state.firstStartedAt), profile.timezone) === today,
    [state.firstStartedAt, profile.timezone, today],
  )
  const unlogged = countsToday ? ms / 60_000 : 0
  const todayLive = streak.todayMinutes + unlogged
  const weekLive = weekMinutes + unlogged
  const reached = todayLive >= goal

  const left = formatMinutes(Math.ceil(goal - todayLive))
  const outcome = streak.atRisk ? `keep your ${streak.current} day streak` : "start a streak"
  const headline = streak.metToday
    ? "Today’s goal is done"
    : reached
      ? "Goal reached. Stop and log to save it."
      : todayLive < 1
        ? `Study ${left} today to ${outcome}`
        : `${left} more today to ${outcome}`

  const play = () => {
    const t = Date.now()
    setNow(t)
    writeStopwatch({ ...state, running: true, runStartedAt: t, firstStartedAt: state.firstStartedAt ?? t })
  }
  const pause = () => {
    const t = Date.now()
    writeStopwatch({ ...state, running: false, runStartedAt: null, accumulatedMs: elapsedMs(state, t) })
  }
  const reset = () => {
    const previous = state
    writeStopwatch({ ...EMPTY, subjectId: state.subjectId })
    toggleRef.current?.focus()
    toast("Timer reset", { action: { label: "Undo", onClick: () => writeStopwatch(previous) } })
  }
  const finish = () => {
    const total = elapsedMs(state, Date.now())
    const minutes = Math.max(1, Math.round(total / 60_000))
    start(async () => {
      const r = await logStudySession({
        subjectId: state.subjectId || null,
        studiedOn: localDay(new Date(state.firstStartedAt ?? Date.now()), profile.timezone),
        minutes,
        startedAt: state.firstStartedAt ? new Date(state.firstStartedAt).toISOString() : null,
      })
      if (!r.ok) return void toast.error(r.error)
      toast.success(`Logged ${formatMinutes(minutes)} of study`)
      writeStopwatch({ ...EMPTY, subjectId: state.subjectId })
      toggleRef.current?.focus()
    })
  }

  return (
    <section
      aria-label="Study timer"
      className={cn(
        "@container mb-6 rounded-[var(--radius-card)] border bg-card shadow-card transition-colors duration-200",
        mode === "running" && "border-primary/40",
      )}
    >
      <div className="grid @4xl:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="p-[var(--card-pad)]">
          <div className="grid gap-6 @2xl:grid-cols-[auto_minmax(0,1fr)] @2xl:items-center @2xl:gap-8">
            <div className="relative grid place-items-center">
              <ProgressRing
                value={todayLive / Math.max(1, goal)}
                size={216}
                stroke={10}
                // Transparent at zero so the round line cap cannot leave a dot on an empty ring.
                color={todayLive <= 0 ? "transparent" : reached ? "var(--success)" : "var(--primary)"}
                label="Today’s study goal"
              />
              {/* Sits over the ring, not inside it: the ring is role="img", which would hide the timer from screen readers. */}
              <div className="absolute inset-0 grid place-content-center justify-items-center gap-2">
                <p
                  className={cn(
                    "font-mono text-4xl leading-none font-semibold tracking-tight tabular transition-colors duration-200",
                    mode === "idle" && "text-muted-foreground",
                  )}
                  role="timer"
                  aria-live="off"
                  aria-label={`Elapsed ${clock}`}
                >
                  {clock}
                </p>
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground" aria-live="polite">
                  <span
                    className={cn(
                      "size-1.5 rounded-full transition-colors duration-200",
                      mode === "running" ? "animate-pulse bg-primary" : mode === "paused" ? "bg-warning" : "bg-muted-foreground/50",
                    )}
                    aria-hidden="true"
                  />
                  {mode === "running" ? "Running" : mode === "paused" ? "Paused" : "Ready"}
                </p>
              </div>
            </div>

            <div className="mx-auto grid w-full max-w-md gap-4 @2xl:mx-0">
              <div>
                <h2 className="text-xl font-semibold">{headline}</h2>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 text-sm text-muted-foreground">
                  <span>
                    Daily goal <span className="font-mono text-foreground tabular">{formatMinutes(goal)}</span>
                  </span>
                  <EditGoals daily={goal} weekly={weeklyGoal} />
                </div>
              </div>

              <div>
                <label htmlFor="sw-subject" className="mb-1.5 block text-sm font-medium">
                  Subject
                </label>
                <NativeSelect id="sw-subject" value={state.subjectId} onChange={(e) => writeStopwatch({ ...state, subjectId: e.target.value })}>
                  <option value="">General study</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              {/* All three stay mounted so nothing moves under the pointer and focus survives a state change. */}
              <div className="flex flex-wrap gap-2">
                <Button
                  ref={toggleRef}
                  size="lg"
                  variant={mode === "idle" ? "default" : "outline"}
                  className="h-10 flex-1"
                  onClick={mode === "running" ? pause : play}
                >
                  {mode === "running" ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                  {mode === "running" ? "Pause" : mode === "paused" ? "Resume" : "Start"}
                </Button>
                <Button size="lg" variant={mode === "idle" ? "secondary" : "default"} className="h-10" onClick={finish} disabled={mode === "idle" || pending}>
                  {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />} Stop and log
                </Button>
                <Button
                  size="icon-lg"
                  variant="ghost"
                  className="size-10"
                  onClick={reset}
                  disabled={mode === "idle" || pending}
                  aria-label="Reset timer"
                  title="Reset timer"
                >
                  <RotateCcw aria-hidden="true" />
                </Button>
              </div>

              <Button
                variant="ghost"
                size="sm"
                className="-ml-2.5 justify-self-start text-muted-foreground"
                aria-expanded={manualOpen}
                aria-controls={manualId}
                onClick={() => setManualOpen((o) => !o)}
              >
                Log a past session
                <ChevronDown className={cn("transition-transform duration-200", manualOpen && "rotate-180")} aria-hidden="true" />
              </Button>
            </div>
          </div>

          {/* The 4px bleed keeps focus rings from being clipped by the collapsible's overflow. */}
          <div id={manualId} className="collapsible -mx-1" data-open={manualOpen}>
            <div inert={!manualOpen}>
              <div className="mx-1 mt-[var(--card-pad)] mb-1 border-t pt-[var(--card-pad)]">
                <LogSessionForm today={today} />
              </div>
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-3 divide-x border-t @4xl:auto-rows-fr @4xl:grid-cols-1 @4xl:divide-x-0 @4xl:divide-y @4xl:border-t-0 @4xl:border-l">
          <Stat
            label="Streak"
            note={
              streak.metToday ? (
                <span className="flex items-center gap-1 text-success-text">
                  <CircleCheck className="size-3.5 shrink-0" aria-hidden="true" /> Safe today
                </span>
              ) : streak.atRisk ? (
                <span className="flex items-center gap-1 font-medium text-warning-text">
                  <Hourglass className="size-3.5 shrink-0" aria-hidden="true" /> At risk today
                </span>
              ) : streak.best > 0 ? (
                `Best ${streak.best} day${streak.best === 1 ? "" : "s"}`
              ) : (
                "No streak yet"
              )
            }
          >
            {streak.current > 0 && <Flame className="size-4 shrink-0 text-warning" aria-hidden="true" />}
            {streak.current}
            <span className="font-sans text-sm font-medium text-muted-foreground">day{streak.current === 1 ? "" : "s"}</span>
          </Stat>

          <Stat
            label="Today"
            note={mode !== "idle" && unlogged >= 1 ? `${formatMinutes(Math.floor(unlogged))} not logged yet` : `of ${formatMinutes(goal)} goal`}
          >
            {formatMinutes(Math.floor(todayLive))}
          </Stat>

          <Stat
            label="This week"
            note={weeklyGoal > 0 ? `of ${formatMinutes(weeklyGoal)} target` : "No weekly target"}
            after={
              weeklyGoal > 0 && (
                <span
                  className="mt-2 block h-1.5 overflow-hidden rounded-full bg-muted"
                  role="meter"
                  aria-label="Weekly study target"
                  aria-valuemin={0}
                  aria-valuemax={weeklyGoal}
                  aria-valuenow={Math.min(weeklyGoal, Math.floor(weekLive))}
                  aria-valuetext={`${formatMinutes(Math.floor(weekLive))} of ${formatMinutes(weeklyGoal)}`}
                >
                  <span
                    className={cn("anim-grow-x block h-full rounded-full", weekLive >= weeklyGoal ? "bg-success" : "bg-primary")}
                    style={{ width: `${Math.min(100, (weekLive / weeklyGoal) * 100)}%` }}
                  />
                </span>
              )
            }
          >
            {formatMinutes(Math.floor(weekLive))}
          </Stat>
        </dl>
      </div>
    </section>
  )
}

function Stat({ label, note, after, children }: { label: string; note: ReactNode; after?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0 px-3 py-3.5 @md:px-4 @2xl:px-[var(--card-pad)] @4xl:flex @4xl:flex-col @4xl:justify-center @4xl:py-4">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1">
        <span className="flex items-center gap-1.5 font-mono text-lg leading-tight font-semibold tabular @2xl:text-xl">{children}</span>
        <span className="mt-1 block text-xs text-muted-foreground">{note}</span>
        {after}
      </dd>
    </div>
  )
}
