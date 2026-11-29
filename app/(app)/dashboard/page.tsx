import type { Metadata } from "next"
import Link from "next/link"
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns"
import { BookOpen, CalendarClock, Sigma, Target, TrendingUp } from "lucide-react"
import { EmptyState } from "@/components/app/empty-state"
import { PageHeader, Panel } from "@/components/app/page-header"
import { ProgressRing } from "@/components/charts/progress-ring"
import { DashboardWidgets, type DashboardWidget } from "@/components/dashboard/dashboard-widgets"
import { RecentAssessments, UpcomingList } from "@/components/dashboard/lists"
import { TargetBars } from "@/components/dashboard/target-bars"
import { SubjectCard } from "@/components/subjects/subject-card"
import { AddAssessmentButton } from "@/components/subjects/subject-actions"
import { SubjectDialog } from "@/components/subjects/subject-dialog"
import { Button } from "@/components/ui/button"
import { GradeTrend } from "@/components/dashboard/grade-trend"
import { averageTimeline, upcomingItems } from "@/lib/data/insights"
import { getEvents, getGoals, getWorkspace } from "@/lib/data/queries"
import { GOAL_STATUS_LABEL, goalProgress } from "@/lib/goals/progress"

export const metadata: Metadata = { title: "Dashboard" }

const iso = (d: Date) => d.toISOString().slice(0, 10)

export default async function DashboardPage() {
  const today = iso(new Date())
  const [ws, goals, events] = await Promise.all([getWorkspace(), getGoals(), getEvents(today, iso(addDays(new Date(), 60)))])
  const { subjects, overview, profile } = ws
  const firstName = profile.display_name.split(" ")[0]

  if (subjects.length === 0) {
    return (
      <>
        <PageHeader title={`Welcome, ${firstName}`} description="Let’s set up your year. Add your subjects, then log each summative as it’s graded." />
        <EmptyState
          icon={BookOpen}
          title="Add your subjects to get started"
          description="Academia turns every criterion level and score you enter into a live IB grade, trend and target check."
          action={
            <SubjectDialog
              defaultOpen={false}
              trigger={
                <Button size="lg" className="h-10 px-4">
                  Add your first subject
                </Button>
              }
            />
          }
        />
      </>
    )
  }

  const timeline = averageTimeline(subjects)
  const upcoming = upcomingItems(subjects, events, today, 6)
  const goalRows = goals.map((g) => ({ g, p: goalProgress(g, { subjects, overview }) }))
  const goalsOk = goalRows.filter((x) => x.p.status === "achieved" || x.p.status === "on-track").length
  const next = upcoming[0]
  const nextDays = next ? differenceInCalendarDays(parseISO(next.date), parseISO(today)) : null

  // Optional widgets: all rendered here, the client component shows only the ones the user added.
  const widgets: DashboardWidget[] = [
    {
      id: "subjects",
      title: "Subjects",
      description: "A card for each subject with its grade, trend and target.",
      bare: true,
      node: (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {subjects.map((s) => (
            <SubjectCard key={s.id} subject={s} />
          ))}
        </div>
      ),
    },
    {
      id: "recent",
      title: "Recent assessments",
      description: "Your latest graded tasks and their results.",
      action: <Link href="/assessments" className={widgetLink}>View all</Link>,
      node: <RecentAssessments subjects={subjects} />,
    },
    {
      id: "upcoming",
      title: "Coming up",
      description: "The next deadlines and calendar events.",
      action: <Link href="/calendar" className={widgetLink}>Calendar</Link>,
      node: <UpcomingList items={upcoming} today={today} />,
    },
    {
      id: "goals",
      title: "Goals",
      description: "Progress on the targets you have set.",
      action: <Link href="/goals" className={widgetLink}>Manage</Link>,
      node:
        goalRows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Set a target like “7 in Physics” or “38 points” on{" "}
            <Link href="/goals" className="font-medium text-primary hover:underline">Goals &amp; Progress</Link>.
          </p>
        ) : (
          <ul className="space-y-3">
            {goalRows.slice(0, 4).map(({ g, p }) => (
              <li key={g.id} className="flex items-center gap-3">
                <ProgressRing value={p.ratio} size={44} stroke={5} label={g.title}>
                  <span className="font-mono text-[11px] font-semibold tabular">{Math.round(p.ratio * 100)}</span>
                </ProgressRing>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{g.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {GOAL_STATUS_LABEL[p.status]}
                    {g.deadline && ` · by ${format(parseISO(g.deadline), "d MMM")}`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ),
    },
  ]

  return (
    <>
      <PageHeader
        eyebrow={`${ws.year.label} · ${profile.programme}`}
        title={`Welcome back, ${firstName}`}
        description="Here’s where you stand across every subject right now."
        actions={<AddAssessmentButton />}
      />

      <section aria-label="Overview" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={TrendingUp} label="Average grade" note={`across ${overview.gradedSubjects} of ${subjects.length} subjects`}>
          {overview.average == null ? "–" : overview.average.toFixed(2)}
          <span className="text-base font-medium text-muted-foreground">/7</span>
        </Stat>
        <Stat icon={Sigma} label={profile.programme === "DP" ? "Diploma points" : "Total points"} note={profile.programme === "DP" ? "6 subjects + core" : `${subjects.length} subjects × 7`}>
          {overview.totalPoints}
          <span className="text-base font-medium text-muted-foreground">/{overview.maxPoints}</span>
        </Stat>
        <Stat icon={Target} label="Goals on track" note={goals.length ? "achieved or within reach" : "set a goal to track"}>
          {goals.length ? goalsOk : "–"}
          {goals.length > 0 && <span className="text-base font-medium text-muted-foreground">/{goals.length}</span>}
        </Stat>
        <Stat
          icon={CalendarClock}
          label="Next deadline"
          note={next ? next.title : "nothing scheduled"}
        >
          {nextDays == null ? "–" : nextDays === 0 ? "Today" : `${nextDays}d`}
        </Stat>
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <GradeTrend points={timeline} maxPoints={subjects.length * 7} excludesCore={profile.programme === "DP"} className="lg:col-span-2" />
        <Panel title="Current vs target" description="Bar shows your grade; the tick marks your target." action={<Link href="/goals" className="text-xs font-medium text-primary hover:underline">Goals</Link>}>
          <TargetBars subjects={subjects} />
        </Panel>
      </div>

      <DashboardWidgets widgets={widgets} />
    </>
  )
}

const widgetLink = "text-xs font-medium text-primary hover:underline"

function Stat({
  icon: Icon,
  label,
  note,
  children,
}: {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>
  label: string
  note: string
  children: React.ReactNode
}) {
  return (
    <div className="rounded-[var(--radius-card)] border bg-card p-4 shadow-card sm:p-5">
      <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" aria-hidden={true} />
        {label}
      </p>
      <p className="mt-2 font-mono text-3xl font-semibold tracking-tight tabular">{children}</p>
      <p className="mt-1 truncate text-xs text-muted-foreground">{note}</p>
    </div>
  )
}
