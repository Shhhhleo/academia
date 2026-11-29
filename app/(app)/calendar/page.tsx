import type { Metadata } from "next"
import Link from "next/link"
import { addDays, endOfMonth, endOfWeek, format, isValid, parseISO, startOfMonth, startOfWeek } from "date-fns"
import { PageHeader } from "@/components/app/page-header"
import { CalendarView, type CalendarMode } from "@/components/calendar/calendar-view"
import { ConnectionsTab } from "@/components/integrations/connections-tab"
import { requireUser } from "@/lib/auth/session"
import { getEvents, getWorkspace } from "@/lib/data/queries"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Calendar" }

const fmt = (d: Date) => format(d, "yyyy-MM-dd")

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const sp = await searchParams
  const connections = sp.tab === "connections"
  const today = fmt(new Date())
  const parsed = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? parseISO(sp.date) : null
  const anchor = parsed && isValid(parsed) ? parsed : new Date()
  const view: CalendarMode = sp.view === "week" || sp.view === "agenda" ? sp.view : "month"

  // Keep the calendar's own view and date when moving between tabs.
  const keep = new URLSearchParams()
  if (sp.view === "week" || sp.view === "agenda" || sp.view === "month") keep.set("view", sp.view)
  if (parsed && isValid(parsed)) keep.set("date", fmt(parsed))
  const qs = (extra?: string) => {
    const p = new URLSearchParams(extra)
    keep.forEach((v, k) => p.set(k, v))
    return p.size ? `/calendar?${p}` : "/calendar"
  }
  const tabs = [
    { label: "Calendar", href: qs(), active: !connections },
    { label: "Connections", href: qs("tab=connections"), active: connections },
  ]

  const header = (
    <>
      <PageHeader
        title="Calendar"
        description={
          connections
            ? "Link ManageBac and Google Calendar so deadlines and events flow into Academia."
            : "Assessments, ManageBac deadlines and your own study plans in one place."
        }
      />
      <nav className="-mt-4 mb-6 inline-flex rounded-lg border bg-muted p-0.5" aria-label="Calendar sections">
        {tabs.map((t) => (
          <Link
            key={t.label}
            href={t.href}
            aria-current={t.active ? "page" : undefined}
            className={cn(
              "h-8 rounded-md px-4 text-sm font-medium leading-8 text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              t.active && "bg-card text-foreground shadow-sm",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </>
  )

  if (connections) {
    return (
      <>
        {header}
        <ConnectionsTab />
      </>
    )
  }

  const ws = await getWorkspace()
  const weekStartsOn = ws.profile.week_start === 0 ? 0 : 1
  const [from, to] =
    view === "month"
      ? [startOfWeek(startOfMonth(anchor), { weekStartsOn }), endOfWeek(endOfMonth(anchor), { weekStartsOn })]
      : view === "week"
        ? [startOfWeek(anchor, { weekStartsOn }), endOfWeek(anchor, { weekStartsOn })]
        : [anchor, addDays(anchor, 60)]

  const { supabase } = await requireUser()
  const [events, { data: integration }] = await Promise.all([
    getEvents(fmt(addDays(from, -1)), fmt(addDays(to, 1))),
    supabase.from("integrations").select("status, last_synced_at, feed_host").eq("provider", "managebac").maybeSingle(),
  ])

  return (
    <>
      {header}
      <CalendarView
        events={events}
        date={fmt(anchor)}
        view={view}
        today={today}
        integration={{
          connected: Boolean(integration?.feed_host),
          lastSyncedAt: integration?.last_synced_at ?? null,
          status: integration?.status ?? "disconnected",
        }}
      />
    </>
  )
}
