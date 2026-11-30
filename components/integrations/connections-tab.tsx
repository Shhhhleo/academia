import type { ReactNode } from "react"
import { format } from "date-fns"
import { Panel } from "@/components/app/page-header"
import { CsvImport } from "@/components/integrations/csv-import"
import { ExportFeedPanel, ImportGooglePanel } from "@/components/integrations/google-calendar-panel"
import { ManageBacPanel } from "@/components/integrations/managebac-panel"
import { requireUser } from "@/lib/auth/session"
import { cn } from "@/lib/utils"

type Tone = "success" | "warning" | "muted"

function Section({ id, title, status, tone, children }: { id: string; title: string; status: string; tone: Tone; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={`${id}-h`} className="font-display text-xl font-semibold">
          {title}
        </h2>
        <span
          className={cn(
            "rounded-full px-2.5 py-0.5 text-xs font-medium",
            tone === "success" && "bg-success/10 text-success-text",
            tone === "warning" && "bg-warning/10 text-warning-text",
            tone === "muted" && "bg-muted text-muted-foreground",
          )}
        >
          {status}
        </span>
      </div>
      {children}
    </section>
  )
}

/** Everything the old /integrations/* pages showed. Queries run only when this tab renders. */
export async function ConnectionsTab() {
  const { supabase } = await requireUser()
  const [{ data: mb }, { data: runs }, { data: feed }, { data: google }] = await Promise.all([
    supabase.from("integrations").select("status, feed_host, last_synced_at, last_error").eq("provider", "managebac").maybeSingle(),
    supabase.from("import_runs").select("*").order("started_at", { ascending: false }).limit(10),
    supabase.from("calendar_feeds").select("created_at, last_accessed_at").maybeSingle(),
    supabase.from("integrations").select("status, feed_host, last_synced_at, last_error").eq("provider", "google").maybeSingle(),
  ])

  const mbConnected = Boolean(mb?.feed_host)
  const googleConnected = Boolean(google?.feed_host)

  return (
    <div className="space-y-12">
      <Section
        id="managebac"
        title="ManageBac"
        status={!mbConnected ? "Not connected" : mb?.status === "error" ? "Needs attention" : "Connected"}
        tone={!mbConnected ? "muted" : mb?.status === "error" ? "warning" : "success"}
      >
        <ManageBacPanel
          info={{
            connected: mbConnected,
            host: mb?.feed_host ?? null,
            status: mb?.status ?? "disconnected",
            lastSyncedAt: mb?.last_synced_at ?? null,
            lastError: mb?.last_error ?? null,
          }}
        />
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <CsvImport />
          </div>
          <Panel title="Import history" className="lg:col-span-2">
            {!runs?.length ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No imports yet.</p>
            ) : (
              <table className="w-full text-sm">
                <caption className="sr-only">Recent calendar syncs and CSV imports</caption>
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="pb-2 font-medium">When</th>
                    <th scope="col" className="pb-2 font-medium">Source</th>
                    <th scope="col" className="pb-2 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {runs.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 font-mono text-xs tabular">{format(new Date(r.started_at), "d MMM, HH:mm")}</td>
                      <td className="py-2">{r.kind === "csv" ? "CSV" : r.kind === "google" ? "Google Calendar" : "ManageBac"}</td>
                      <td className="py-2 text-xs">
                        {r.status === "success" ? (
                          <span className="text-success-text">
                            +{r.added} new{r.updated ? ` · ${r.updated} updated` : ""}
                          </span>
                        ) : r.status === "error" ? (
                          <span className="text-warning-text">{r.error ?? "Failed"}</span>
                        ) : (
                          <span className="text-muted-foreground">Running…</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>
        <p className="max-w-3xl text-xs text-muted-foreground">
          Why a calendar link instead of signing in to ManageBac? ManageBac doesn’t offer student sign-in for other apps. Its official API is only
          available to school administrators. The calendar subscription is the secure, student-authorised way to share your deadlines, and it never
          exposes your password.
        </p>
      </Section>

      <Section
        id="google-calendar"
        title="Google Calendar"
        status={googleConnected ? (google?.status === "error" ? "Needs attention" : "Connected") : feed ? "Sharing to Google" : "Not connected"}
        tone={googleConnected ? (google?.status === "error" ? "warning" : "success") : feed ? "success" : "muted"}
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <ExportFeedPanel hasFeed={Boolean(feed)} lastAccessed={feed?.last_accessed_at ?? null} />
          <ImportGooglePanel
            connected={googleConnected}
            status={google?.status ?? "disconnected"}
            lastSyncedAt={google?.last_synced_at ?? null}
            lastError={google?.last_error ?? null}
          />
        </div>
        <p className="max-w-3xl text-xs text-muted-foreground">
          These links work with Apple Calendar and Outlook too. Academia uses calendar subscription links rather than signing in to your Google account, so it
          never sees your Google password or anything outside the calendar you choose to share.
        </p>
      </Section>
    </div>
  )
}
