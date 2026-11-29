"use client"

import { useEffect, useRef } from "react"
import { Loader2 } from "lucide-react"
import { cn } from "cn"
import { Panel } from "@/components/app/page-header"
import { GradeNumber } from "@/components/grades/grade-badge"
import { MarkerStatus, useAiMarks, type Marker } from "@/components/grader/ai-marker"
import type { MarkInput } from "@/lib/grader/ai/prompt"
import type { GradeResult } from "@/lib/grader/rubrics"
import { DEFAULT_DP_BOUNDARIES, mypGradeFromTotal, percentToGrade } from "@/lib/grades"

const BANDS = ["Limited", "Adequate", "Substantial", "Excellent"]

/**
 * The mark shown the way an IB rubric is laid out: four achievement levels across the scale, filled up to the mark,
 * with the level reached named. On the MYP's 0–8 scale each level is two marks.
 */
function BandRuler({ score, max }: { score: number; max: number }) {
  const size = max / 4
  // Whole marks per level show as separate cells; other scales fill each level in proportion.
  const cells = Number.isInteger(size) && size <= 3 ? size : 1
  const reached = score <= 0 ? -1 : Math.min(3, Math.ceil(score / size) - 1)
  return (
    <div role="img" aria-label={`${score} out of ${max}${reached >= 0 ? `: ${BANDS[reached].toLowerCase()}` : ""}`}>
      <div className="grid grid-cols-4 gap-1.5">
        {BANDS.map((name, band) => (
          <div key={name} className="grid gap-1.5">
            <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${cells}, minmax(0, 1fr))` }}>
              {Array.from({ length: cells }, (_, cell) => {
                const start = band * size + (cell * size) / cells
                const fill = Math.min(1, Math.max(0, (score - start) / (size / cells)))
                return (
                  <div key={cell} className="h-2.5 overflow-hidden rounded-sm bg-muted">
                    <div className="h-full bg-primary" style={{ width: `${fill * 100}%` }} />
                  </div>
                )
              })}
            </div>
            <span className={cn("text-xs leading-tight", band === reached ? "font-medium text-foreground" : "text-muted-foreground")}>{name}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null
  return (
    <div>
      <h4 className="text-sm font-medium">{title}</h4>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {items.map((s, i) => <li key={i}>{s}</li>)}
      </ul>
    </div>
  )
}

const MARKED_BY: Record<Marker, string> = {
  hosted: "Marked by Academia",
  device: "Marked by the AI on this device",
  checklist: "Estimated from a checklist",
}

const names = (list: { name: string }[]) => new Intl.ListFormat("en", { type: "conjunction" }).format(list.map((c) => c.name))

/** The result: the mark, what to do next in order, then every criterion laid out like a rubric sheet. */
export function Evaluation({ result, markInput, marker }: { result: GradeResult; markInput: MarkInput | null; marker: Marker }) {
  const ai = useAiMarks(markInput, marker)
  // The result replaces the form on screen, so a keyboard or screen-reader user is taken to it.
  const top = useRef<HTMLHeadingElement>(null)
  useEffect(() => top.current?.focus(), [])

  // An AI's mark and comment replace the checklist estimate for each criterion it marked.
  const criteria = result.criteria.map((c) => {
    const mark = ai.marks[c.id]
    const marked = mark?.score != null ? mark : null
    return { ...c, score: marked?.score ?? c.score, marked, notStarted: !!marked?.notStarted, waiting: ai.on && !ai.settled && !!c.asks && !marked }
  })
  const waiting = criteria.some((c) => c.waiting)
  const byAi = criteria.some((c) => c.marked)
  // A criterion with no section in the work yet isn't counted: the mark is for what has been written.
  const missing = criteria.filter((c) => c.notStarted)
  const counted = criteria.filter((c) => !c.notStarted)
  const total = counted.reduce((a, c) => a + c.score, 0)
  const max = counted.reduce((a, c) => a + c.max, 0)
  // A 1–7 grade needs every criterion. With only some marked, show the marks (out of 8 each in the MYP).
  const partial = result.partial || missing.length > 0
  const grade = !byAi ? result.overall_grade : markInput?.programme === "MYP" ? mypGradeFromTotal(Math.round((total / max) * 32)) : percentToGrade((total / max) * 100, DEFAULT_DP_BOUNDARIES)
  const estimated = counted.filter((c) => !c.marked)
  const steps = byAi ? ai.steps : []

  return (
    <div className="grid gap-4">
      <div className="grid items-start gap-4 lg:grid-cols-5">
        <Panel className="lg:col-span-2">
          <div className="grid gap-4">
            <div>
              <h2 ref={top} tabIndex={-1} className="text-base font-semibold outline-none">
                {counted.length === 0 ? "Nothing to mark yet" : missing.length ? "Your mark so far" : partial ? "Your mark" : "Your grade"}
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {waiting ? "Being marked now" : byAi ? MARKED_BY[marker] : marker !== "checklist" && ai.settled ? "Not marked by the AI: this is a checklist estimate" : MARKED_BY.checklist}
              </p>
            </div>
            {waiting ? (
              <Loader2 className="size-9 animate-spin text-muted-foreground motion-reduce:animate-none" aria-label="Being marked" />
            ) : counted.length === 0 ? null : partial ? (
              <p className="inline-flex items-baseline gap-1 font-mono font-semibold tracking-tight tabular-nums">
                <span className="text-7xl leading-none">{total}</span>
                <span className="text-xl font-medium text-muted-foreground">/{max}</span>
              </p>
            ) : (
              <div className="flex items-end gap-3">
                <GradeNumber grade={grade} size="xl" />
                <span className="pb-1 text-sm text-muted-foreground tabular-nums">
                  {total}/{max} marks
                </span>
              </div>
            )}
            {!waiting && (
              <div className="grid gap-2 text-sm">
                {missing.length > 0 && (
                  <p>
                    {names(missing)} {missing.length === 1 ? "has" : "have"} no section in this work yet, so {missing.length === 1 ? "it isn't" : "they aren't"} counted.
                  </p>
                )}
                {ai.imagesUnread && <p>The AI couldn&apos;t read the pictures you added, so it marked without them.</p>}
                <p className={cn(byAi && "text-muted-foreground")}>
                  {byAi
                    ? estimated.length
                      ? `The AI couldn't mark ${names(estimated)} from written work, so ${estimated.length === 1 ? "that mark is a checklist estimate" : "those marks are checklist estimates"}.`
                      : "An AI marker is usually close but can be a mark or two out, so read its reasons against your work."
                    : result.summary}
                </p>
              </div>
            )}
            <MarkerStatus ai={ai} />
          </div>
        </Panel>

        <Panel title="What to do next, in order" description={steps.length ? "Start at the top: the first change is worth the most." : undefined} className="lg:col-span-3">
          {waiting ? (
            <div className="grid gap-3" aria-busy="true" aria-label="Working out what to do next">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
              ))}
            </div>
          ) : (
            <ol className="grid gap-3">
              {(steps.length ? steps : result.next_steps.map((action) => ({ criterion: "", action }))).map((s, i) => {
                const criterion = criteria.find((c) => c.id === s.criterion)
                return (
                  <li key={i} className="grid grid-cols-[auto_1fr] gap-3">
                    <span className="grid size-7 place-items-center rounded-full bg-primary font-mono text-sm font-semibold text-primary-foreground tabular-nums" aria-hidden="true">
                      {i + 1}
                    </span>
                    <div className="pt-0.5 text-sm leading-relaxed">
                      <span className="sr-only">Step {i + 1}: </span>
                      {s.action}
                      {criterion && (
                        <span className="mt-1 block text-xs text-muted-foreground">
                          Raises Criterion {criterion.id}, {criterion.name}
                        </span>
                      )}
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </Panel>
      </div>

      <Panel title="Criterion by criterion" bodyClassName="p-0 pt-0">
        <ul className="divide-y">
          {criteria.map((c) => (
            <li key={c.id} className="grid gap-x-8 gap-y-3 px-[var(--card-pad)] py-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <div className="grid content-start gap-3">
                <div className="flex items-start justify-between gap-4">
                  <h3 className="flex items-center gap-2.5 text-base font-semibold">
                    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 font-mono text-sm text-primary" aria-hidden="true">
                      {c.id}
                    </span>
                    <span>
                      <span className="sr-only">Criterion {c.id}: </span>
                      {c.name}
                    </span>
                  </h3>
                  {c.waiting ? (
                    <Loader2 className="size-5 animate-spin text-muted-foreground motion-reduce:animate-none" aria-label="Being marked" />
                  ) : c.notStarted ? (
                    <span className="shrink-0 rounded-md bg-warning/15 px-2 py-1 text-xs font-medium text-warning-text">Not started</span>
                  ) : (
                    <span className="font-mono text-xl leading-7 font-semibold tabular-nums">
                      {c.score}
                      <span className="text-sm font-medium text-muted-foreground">/{c.max}</span>
                    </span>
                  )}
                </div>
                {!c.waiting && !c.notStarted && <BandRuler score={c.score} max={c.max} />}
              </div>
              {c.waiting ? (
                <p className="text-sm text-muted-foreground">The AI hasn&apos;t marked this yet.</p>
              ) : c.marked ? (
                // The AI read the work, so its reasons replace the checklist's band line and lists.
                <div className="grid content-start gap-2 text-sm leading-relaxed">
                  {c.marked.why && <p>{c.marked.why}</p>}
                  {c.marked.improve && (
                    <p className="border-l-2 border-primary pl-3">
                      <span className="font-medium">{c.notStarted ? "Start here: " : "To improve: "}</span>
                      {c.marked.improve}
                    </p>
                  )}
                </div>
              ) : (
                <div className="grid content-start gap-3">
                  <p className="text-sm">{c.justification}</p>
                  <List title="Strengths" items={c.strengths} />
                  <List title="To improve" items={c.improvements} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </Panel>

      <p className="text-xs text-muted-foreground">
        {result.caveats && <>Note: {result.caveats} </>}
        This is an estimate against IB criteria, not an official mark. Your teacher&apos;s grade is what counts.
      </p>
    </div>
  )
}
