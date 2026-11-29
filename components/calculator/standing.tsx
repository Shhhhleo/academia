"use client"

import { Panel } from "@/components/app/page-header"
import { toEngineAssessment } from "@/lib/data/to-engine"
import type { SubjectWithGrade } from "@/lib/data/types"
import { requiredForTarget } from "@/lib/grades"
import { cn } from "@/lib/utils"

/** What the next task must score to hit the target (or the next grade up). Null when it cannot be worked out honestly. */
function nextTask(s: SubjectWithGrade) {
  const grade = s.result.grade
  if (grade == null || s.assessments.length === 0) return null
  const goal = s.target_grade ?? Math.min(grade + 1, 7)
  if (grade >= goal) return { text: "On target", tone: "ok" as const, goal }
  const need = requiredForTarget(s.assessments.map(toEngineAssessment), s.config, goal, { weight: 1 })
  if (!need.achievable || need.required == null) return { text: "Out of reach", tone: "warn" as const, goal }
  return {
    text: need.unit === "level" ? `${need.required}+ in each criterion` : `${Math.ceil(need.required)}%`,
    tone: "plain" as const,
    goal,
  }
}

export function Standing({
  subjects,
  selectedId,
  onPick,
}: {
  subjects: SubjectWithGrade[]
  selectedId: string
  onPick: (id: string) => void
}) {
  return (
    <Panel
      title="Where each subject stands"
      description="Pick a subject to load it into the calculator. The last column is the lowest score on your next task (weight 1) that reaches your target, or the next grade up if you have no target."
    >
      <div className="-mx-1 overflow-x-auto">
        <table className="w-full min-w-[30rem] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="px-1 pb-2 font-medium">Subject</th>
              <th scope="col" className="px-2 pb-2 text-right font-medium">Grade</th>
              <th scope="col" className="px-2 pb-2 text-right font-medium">Target</th>
              <th scope="col" className="px-2 pb-2 text-right font-medium">Gap</th>
              <th scope="col" className="px-1 pb-2 text-right font-medium">Next task needs</th>
            </tr>
          </thead>
          <tbody className="anim-stagger">
            {subjects.map((s) => {
              const grade = s.effectiveGrade
              const gap = grade != null && s.target_grade != null ? grade - s.target_grade : null
              const need = nextTask(s)
              return (
                <tr key={s.id} className="border-t">
                  <td className="p-0">
                    <button
                      type="button"
                      onClick={() => onPick(s.id)}
                      aria-pressed={s.id === selectedId}
                      className={cn(
                        "w-full rounded-md px-1 py-2.5 text-left font-medium outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring",
                        s.id === selectedId && "text-primary",
                      )}
                    >
                      {s.name}
                    </button>
                  </td>
                  <td className="px-2 text-right font-mono tabular">{grade ?? <span className="text-muted-foreground">No grades yet</span>}</td>
                  <td className="px-2 text-right font-mono tabular">{s.target_grade ?? <span className="text-muted-foreground">–</span>}</td>
                  <td
                    className={cn(
                      "px-2 text-right font-mono tabular",
                      gap == null && "text-muted-foreground",
                      gap != null && gap >= 0 && "text-success-text",
                      gap != null && gap < 0 && "text-decline-text",
                    )}
                  >
                    {gap == null ? "–" : gap > 0 ? `+${gap}` : gap}
                  </td>
                  <td
                    className={cn(
                      "px-1 text-right font-mono tabular",
                      !need && "text-muted-foreground",
                      need?.tone === "ok" && "text-success-text",
                      need?.tone === "warn" && "text-warning-text",
                    )}
                  >
                    {need ? need.text : "–"}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}
