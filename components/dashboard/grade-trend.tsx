"use client"

import { format, parseISO } from "date-fns"
import { ArrowDownRight, ArrowUpRight } from "lucide-react"
import { useState } from "react"
import { Panel } from "@/components/app/page-header"
import { AverageChart, type AveragePoint } from "@/components/charts/average-chart"
import { trendFigures } from "@/lib/data/insights"
import { cn } from "@/lib/utils"

const METRICS = [
  { id: "average", label: "Average" },
  { id: "total", label: "Total points" },
] as const

type Metric = (typeof METRICS)[number]["id"]

// Each figure owns a colour that is repeated on its marker on the chart.
const FIGURE_COLOR = {
  current: "var(--primary)",
  peak: "var(--success)",
  low: "var(--warning)",
  start: "var(--muted-foreground)",
} as const

type FigureId = keyof typeof FIGURE_COLOR

const day = (date: string) => format(parseISO(date), "d MMM")

/** Dashboard trend panel: the average grade or total points over time, with figures linked to marks on the line. */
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
  const [pinned, setPinned] = useState<FigureId | null>(null)
  const [hovered, setHovered] = useState<FigureId | null>(null)
  const active = hovered ?? pinned

  const isTotal = metric === "total"
  const [lo, hi] = isTotal ? [0, maxPoints] : [1, 7]
  const fmt = (n: number) => (isTotal ? String(n) : n.toFixed(2))
  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${fmt(Math.abs(n))}`
  const at = (n: number) => `${((n - lo) / (hi - lo)) * 100}%`

  const f = trendFigures(points, metric)
  // When a peak or low equals today's value, mark it at today's point so the note and the marker agree.
  const here = (p: AveragePoint) => (f && p[metric] === f.current[metric] ? f.current : p)
  const figures = f
    ? [
        {
          id: "current" as const,
          label: "Current",
          value: fmt(f.current[metric]),
          unit: `/${hi}`,
          point: f.current,
          tone: f.step ?? 0,
          note: f.step == null ? "First graded task" : f.step === 0 ? "No change on the last task" : `${signed(f.step)} on the last task`,
        },
        {
          id: "peak" as const,
          label: "Peak",
          value: fmt(f.peak[metric]),
          unit: `/${hi}`,
          point: here(f.peak),
          tone: 0,
          note: here(f.peak) === f.current ? "You are here now" : `Reached ${day(f.peak.date)}`,
        },
        {
          id: "low" as const,
          label: "Lowest",
          value: fmt(f.low[metric]),
          unit: `/${hi}`,
          point: here(f.low),
          tone: 0,
          note: here(f.low) === f.current ? "You are here now" : `On ${day(f.low.date)}`,
        },
        {
          id: "start" as const,
          label: "Change",
          value: signed(f.change),
          unit: "",
          point: f.start,
          tone: f.change,
          note: isTotal ? `Since all ${f.current.subjects} subjects had a grade` : `Since ${day(f.start.date)}`,
        },
      ]
    : []

  const description =
    metric === "average"
      ? "Average of your latest grade in each subject, after every graded task."
      : `Sum of your latest grade in each subject, after every graded task.${excludesCore ? " Core points are not included." : ""}`

  return (
    <Panel
      title="Grade trend"
      className={cn("flex flex-col", className)}
      bodyClassName="flex flex-1 flex-col"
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
      {/* In the body, not the header: beside the switch it wraps into a narrow column on phones. */}
      <p className="-mt-3 mb-4 text-sm text-muted-foreground">{description}</p>
      {points.length > 1 ? (
        // Grows to match the taller panel beside it, so the card has no dead space under the chart.
        <div key={metric} className="anim-fade relative min-h-[220px] flex-1">
          <div className="absolute inset-0">
            <AverageChart
              points={points}
              metric={metric}
              max={maxPoints}
              height="100%"
              marks={figures.map((fig) => ({ id: fig.id, date: fig.point.date, value: fig.point[metric], color: FIGURE_COLOR[fig.id], active: active === fig.id }))}
            />
          </div>
        </div>
      ) : (
        <p className="py-16 text-center text-sm text-muted-foreground">Log a few graded tasks to see your trend line.</p>
      )}

      {f && (
        <div key={`figures-${metric}`} className="anim-fade mt-4 border-t pt-4">
          <div className="flex items-center gap-3 px-3">
            <span className="shrink-0 text-xs text-muted-foreground">Your range</span>
            <span className="font-mono text-[11px] tabular text-muted-foreground" aria-hidden="true">
              {lo}
            </span>
            <div
              className="relative h-1.5 flex-1 rounded-full bg-muted"
              role="img"
              aria-label={`Lowest ${fmt(f.low[metric])}, peak ${fmt(f.peak[metric])}, now ${fmt(f.current[metric])}, on a scale of ${lo} to ${hi}`}
            >
              <div
                className="anim-grow-x absolute inset-y-0 rounded-full bg-primary/35"
                style={{ left: at(f.low[metric]), width: `calc(${at(f.peak[metric])} - ${at(f.low[metric])})` }}
              />
              <span
                className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary transition-[left] duration-300 ease-(--ease-out)"
                style={{ left: at(f.current[metric]) }}
              />
            </div>
            <span className="font-mono text-[11px] tabular text-muted-foreground" aria-hidden="true">
              {hi}
            </span>
          </div>

          <div role="group" aria-label="Trend figures. Select one to find it on the chart." className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4">
            {figures.map((fig) => {
              const Arrow = fig.tone > 0 ? ArrowUpRight : fig.tone < 0 ? ArrowDownRight : null
              return (
                <button
                  key={fig.id}
                  type="button"
                  aria-pressed={pinned === fig.id}
                  onClick={() => {
                    // Touch has no mouse-leave, so a tap must also clear the preview or a figure can never be switched off.
                    setHovered(null)
                    setPinned(pinned === fig.id ? null : fig.id)
                  }}
                  onMouseEnter={() => setHovered(fig.id)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(fig.id)}
                  onBlur={() => setHovered(null)}
                  className={cn(
                    "flex flex-col justify-start rounded-lg border border-transparent px-3 py-2.5 text-left transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    active === fig.id && "bg-surface-2",
                    pinned === fig.id && "border-border",
                  )}
                >
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: FIGURE_COLOR[fig.id] }} aria-hidden="true" />
                    {fig.label}
                  </span>
                  <span className="mt-1 block font-mono text-xl font-semibold tabular">
                    {fig.value}
                    <span className="text-sm font-medium text-muted-foreground">{fig.unit}</span>
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 flex items-start gap-1 text-xs text-muted-foreground",
                      fig.tone > 0 && "text-success-text",
                      fig.tone < 0 && "text-decline-text",
                    )}
                  >
                    {Arrow && <Arrow className="mt-px size-3.5 shrink-0" aria-hidden="true" />}
                    {fig.note}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </Panel>
  )
}
