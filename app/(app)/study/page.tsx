import type { Metadata } from "next"
import { format, parseISO } from "date-fns"
import { CircleCheck, Timer } from "lucide-react"
import { EmptyState } from "@/components/app/empty-state"
import { PageHeader, Panel } from "@/components/app/page-header"
import { Stopwatch } from "@/components/study/stopwatch"
import { DeleteSessionButton } from "@/components/study/study-forms"
import { WeeklyStudyChart } from "@/components/study/weekly-chart"
import { getStudySessions, getWorkspace } from "@/lib/data/queries"
import type { StudySession } from "@/lib/data/types"
import { addDays, computeStreak, dailyTotals, formatMinutes, localDay, weekSummary } from "@/lib/study/streak"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Study Log" }

const RECENT = 15

export default async function StudyPage() {
  const [ws, sessions] = await Promise.all([getWorkspace(), getStudySessions()])
  const { profile, subjects } = ws
  const now = new Date()
  const today = localDay(now, profile.timezone)
  const totals = dailyTotals(sessions)
  const goal = profile.daily_study_goal_minutes
  const streak = computeStreak(totals, goal, today)
  const week = weekSummary(totals, today, profile.week_start === 0 ? 0 : 1)
  const byId = new Map(subjects.map((s) => [s.id, s]))

  const weekSessions = sessions.filter((s) => s.studied_on >= week.start && s.studied_on <= week.days[6].date)
  const bySubject = new Map<string, number>()
  for (const s of weekSessions) bySubject.set(s.subject_id ?? "", (bySubject.get(s.subject_id ?? "") ?? 0) + s.minutes)
  const subjectRows = [...bySubject.entries()].sort((a, b) => b[1] - a[1])
  const maxSubject = Math.max(1, ...subjectRows.map(([, m]) => m))

  // Sessions arrive newest day first, so consecutive rows from the same day form a group.
  const days: { day: string; items: StudySession[] }[] = []
  for (const s of sessions.slice(0, RECENT)) {
    const last = days[days.length - 1]
    if (last?.day === s.studied_on) last.items.push(s)
    else days.push({ day: s.studied_on, items: [s] })
  }
  const dayLabel = (d: string) => (d === today ? "Today" : d === addDays(today, -1) ? "Yesterday" : format(parseISO(d), "EEE d MMM"))

  return (
    <>
      <PageHeader title="Study Log" description="Time a session, log it by subject, and hit your daily goal to keep your streak." />

      <Stopwatch today={today} goal={goal} weeklyGoal={profile.weekly_study_goal_minutes} weekMinutes={week.total} streak={streak} />

      {sessions.length === 0 ? (
        <EmptyState
          icon={Timer}
          title="No sessions yet"
          description={`Start the timer when you sit down and log it when you finish. Reach ${formatMinutes(goal)} in a day and your streak begins.`}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-5 lg:items-start">
          <div className="grid min-w-0 gap-4 lg:col-span-3">
            <WeeklyStudyChart days={week.days} goal={goal} />
            <Panel title="By subject this week">
              {subjectRows.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No study logged this week yet.</p>
              ) : (
                <ul className="space-y-3">
                  {subjectRows.map(([id, minutes]) => {
                    const s = byId.get(id)
                    return (
                      <li key={id || "general"} className="grid grid-cols-[minmax(6rem,9rem)_1fr_3.5rem] items-center gap-3 text-sm">
                        <span className="truncate">{s?.name ?? "General study"}</span>
                        <div className="h-2.5 rounded-full bg-muted" aria-hidden="true">
                          <div
                            className="anim-grow-x h-full rounded-full"
                            style={{ width: `${(minutes / maxSubject) * 100}%`, backgroundColor: s?.color ?? "var(--muted-foreground)" }}
                          />
                        </div>
                        <span className="text-right font-mono text-xs tabular">{formatMinutes(minutes)}</span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Panel>
          </div>

          <Panel title="Recent sessions" description={sessions.length > RECENT ? `Your latest ${RECENT}.` : undefined} className="min-w-0 lg:col-span-2">
            <div className="space-y-5">
              {days.map(({ day, items }) => {
                const total = totals.get(day) ?? 0
                const met = total >= goal
                return (
                  <section key={day} aria-labelledby={`sessions-${day}`}>
                    <div className="flex items-center justify-between gap-3 border-b pb-1.5 text-xs text-muted-foreground">
                      <h3 id={`sessions-${day}`} className="font-sans font-medium tracking-normal">
                        {dayLabel(day)}
                      </h3>
                      <p className="flex items-center gap-1.5">
                        {met && <CircleCheck className="size-3.5 text-success" aria-hidden="true" />}
                        <span className="font-mono tabular">{formatMinutes(total)}</span>
                        {met && <span className="sr-only">, goal met</span>}
                      </p>
                    </div>
                    <ul className="divide-y">
                      {items.map((s) => {
                        const name = (s.subject_id ? byId.get(s.subject_id)?.name : undefined) ?? "General study"
                        const color = (s.subject_id ? byId.get(s.subject_id)?.color : undefined) ?? "var(--muted-foreground)"
                        // A session logged a moment ago settles in instead of popping into the list.
                        const fresh = now.getTime() - Date.parse(s.created_at) < 20_000
                        return (
                          <li key={s.id} className={cn("flex items-center gap-3 py-[calc(var(--row-pad)-0.25rem)]", fresh && "anim-in")}>
                            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{name}</span>
                              {s.note && <span className="block truncate text-xs text-muted-foreground">{s.note}</span>}
                            </span>
                            <span className="font-mono text-sm tabular">{formatMinutes(s.minutes)}</span>
                            <DeleteSessionButton
                              session={{ id: s.id, subject_id: s.subject_id, studied_on: s.studied_on, minutes: s.minutes, note: s.note, started_at: s.started_at }}
                              label={`Delete session: ${name}, ${formatMinutes(s.minutes)}, ${dayLabel(day)}`}
                            />
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )
              })}
            </div>
          </Panel>
        </div>
      )}
    </>
  )
}
