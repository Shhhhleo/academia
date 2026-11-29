"use client"

import { format, parseISO } from "date-fns"
import { Area, AreaChart, CartesianGrid, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

export interface AveragePoint {
  date: string
  average: number
  total: number
  subjects: number
}

/** A point called out on the line (current, peak…); the active one is enlarged and gets a guide line. */
export interface ChartMark {
  id: string
  date: string
  value: number
  color: string
  active: boolean
}

/** Single series over time: average grade across subjects, or their total points (title outside names it). */
export function AverageChart({
  points,
  height = 220,
  metric = "average",
  max = 7,
  marks = [],
}: {
  points: AveragePoint[]
  /** Pixels, or "100%" to fill a parent that has its own height. */
  height?: number | "100%"
  metric?: "average" | "total"
  /** Top of the scale when metric is "total". */
  max?: number
  marks?: ChartMark[]
}) {
  const isTotal = metric === "total"
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: -24 }}>
          <defs>
            <linearGradient id="avg-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.18} />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="date"
            tickFormatter={(d: string) => format(parseISO(d), "d MMM")}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            axisLine={{ stroke: "var(--border)" }}
            tickLine={false}
            minTickGap={28}
          />
          <YAxis
            domain={isTotal ? [0, max] : [1, 7]}
            ticks={isTotal ? undefined : [1, 2, 3, 4, 5, 6, 7]}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12, fontFamily: "var(--font-jetbrains)" }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }}
            content={({ active, payload }) => {
              const p = active ? (payload?.[0]?.payload as AveragePoint | undefined) : undefined
              if (!p) return null
              return (
                <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
                  <p className="font-medium text-foreground">{format(parseISO(p.date), "d MMM yyyy")}</p>
                  <p className="mt-1 text-foreground">
                    {isTotal ? "Total" : "Average"}{" "}
                    <span className="font-mono font-semibold tabular">{isTotal ? `${p.total}/${max}` : p.average.toFixed(2)}</span>
                    <span className="text-muted-foreground"> across {p.subjects} subject{p.subjects === 1 ? "" : "s"}</span>
                  </p>
                </div>
              )
            }}
          />
          <Area
            type="monotone"
            dataKey={metric}
            stroke="var(--primary)"
            strokeWidth={2}
            fill="url(#avg-fill)"
            dot={false}
            activeDot={{ r: 5, fill: "var(--primary)", stroke: "var(--card)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
          {marks
            .filter((m) => m.active)
            .map((m) => (
              <ReferenceLine key={`line-${m.id}`} x={m.date} stroke={m.color} strokeDasharray="3 3" />
            ))}
          {/* Active mark is drawn last so it sits on top when two marks share a point */}
          {[...marks]
            .sort((a, b) => Number(a.active) - Number(b.active))
            .map((m) => (
              <ReferenceDot key={m.id} x={m.date} y={m.value} r={m.active ? 6 : 3.5} fill={m.color} stroke="var(--card)" strokeWidth={2} />
            ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
