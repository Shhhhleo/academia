"use client"

import { format, parseISO } from "date-fns"
import { useState } from "react"
import { Panel } from "@/components/app/page-header"
import { AverageChart, type AveragePoint } from "@/components/charts/average-chart"
import { cn } from "@/lib/utils"

const METRICS = [
  { id: "average", label: "Average" },
  { id: "total", label: "Total points" },
] as const

type Metric = (typeof METRICS)[number]["id"]

/** Dashboard trend panel: switch between the average grade and the total points over time. */
export function GradeTrend({
  points,
  maxPoints,
  excludesCore,
  className,
}: {
  points: AveragePoint[]
  /** Subjects × 7: the most the subject grades can add up to. */
  maxPoints: number
  /** DP only: core points have no history, so the total line leaves them out. */
  excludesCore: boolean
  className?: string
}) {
  const [metric, setMetric] = useState<Metric>("average")
  const current = points.at(-1)
  const peakAverage = peakOf(points, "average")
  const peakTotal = peakOf(points, "total")
  const description =
    metric === "average"
      ? "Average of your latest grade in each subject, after every graded task."
      : `Sum of your latest grade in each subject, after every graded task.${excludesCore ? " Core points are not included." : ""}`

  return (
    <Panel
      title="Grade trend"
      description={description}
      className={className}
      action={
        <div role="group" aria-label="Trend to show" className="flex shrink-0 rounded-lg border bg-surface-2 p-0.5">
          {METRICS.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={metric === m.id}
              onClick={() => setMetric(m.id)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                metric === m.id && "bg-card text-foreground shadow-card",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      }
    >
      {points.length > 1 ? (
        <div key={metric} className="anim-fade">
          <AverageChart points={points} metric={metric} max={maxPoints} />
        </div>
      ) : (
        <p className="py-16 text-center text-sm text-muted-foreground">Log a few graded tasks to see your trend line.</p>
      )}
      {current && (
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-t pt-4 sm:grid-cols-4">
          <Figure label="Current average" value={current.average.toFixed(2)} unit="/7" />
          <Figure label="Peak average" value={peakAverage.average.toFixed(2)} unit="/7" note={peakNote(peakAverage, peakAverage.average === current.average)} />
          <Figure label="Current points" value={current.total} unit={`/${maxPoints}`} />
          <Figure label="Peak points" value={peakTotal.total} unit={`/${maxPoints}`} note={peakNote(peakTotal, peakTotal.total === current.total)} />
        </dl>
      )}
    </Panel>
  )
}

/** First point with the highest value, so the date is when the peak was first reached. */
const peakOf = (points: AveragePoint[], key: Metric) => points.reduce((best, p) => (p[key] > best[key] ? p : best), points[0])

const peakNote = (peak: AveragePoint, atPeak: boolean) => (atPeak ? "You are here now" : `Reached ${format(parseISO(peak.date), "d MMM")}`)

function Figure({ label, value, unit, note }: { label: string; value: string | number; unit: string; note?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-mono text-xl font-semibold tabular">
        {value}
        <span className="text-sm font-medium text-muted-foreground">{unit}</span>
      </dd>
      {note && <dd className="mt-0.5 text-xs text-muted-foreground">{note}</dd>}
    </div>
  )
}
