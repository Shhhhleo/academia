"use client"

import { useSyncExternalStore, type ReactNode } from "react"
import { Plus, X } from "lucide-react"
import { Panel } from "@/components/app/page-header"
import { parseWidgetIds } from "./widget-ids"

// shortcut: the choice is saved per device in localStorage, move it to a profile column once one exists.
const WIDGETS_KEY = "academia:dashboard-widgets"
const WIDGETS_EVENT = "academia:dashboard-widgets"

export type DashboardWidget = {
  id: string
  title: string
  /** One line shown in the add list. */
  description: string
  /** Link shown beside the title. */
  action?: ReactNode
  /** The body already renders its own cards, so it gets a heading instead of a Panel. */
  bare?: boolean
  node: ReactNode
}

function readWidgets() {
  try {
    return localStorage.getItem(WIDGETS_KEY) ?? ""
  } catch {
    return ""
  }
}

function subscribeWidgets(cb: () => void) {
  window.addEventListener(WIDGETS_EVENT, cb)
  window.addEventListener("storage", cb)
  return () => {
    window.removeEventListener(WIDGETS_EVENT, cb)
    window.removeEventListener("storage", cb)
  }
}

export function DashboardWidgets({ widgets }: { widgets: DashboardWidget[] }) {
  const raw = useSyncExternalStore(subscribeWidgets, readWidgets, () => "")
  const shownIds = parseWidgetIds(raw, widgets.map((w) => w.id))
  const shown = shownIds.flatMap((id) => widgets.find((w) => w.id === id) ?? [])
  const available = widgets.filter((w) => !shownIds.includes(w.id))

  // The clicked button unmounts, so focus moves to its counterpart instead of being dropped.
  const save = (ids: string[], focusId: string) => {
    try {
      localStorage.setItem(WIDGETS_KEY, JSON.stringify(ids))
    } catch {}
    window.dispatchEvent(new Event(WIDGETS_EVENT))
    requestAnimationFrame(() => document.getElementById(focusId)?.focus())
  }

  return (
    <div className="mt-10 space-y-4">
      {shown.length > 0 && (
        <div className="flex flex-wrap gap-4">
          {shown.map((w) => {
            const actions = (
              <div className="-my-1 -mr-1.5 flex shrink-0 items-center gap-1">
                {w.action}
                <button
                  type="button"
                  id={`dashboard-remove-${w.id}`}
                  onClick={() => save(shownIds.filter((id) => id !== w.id), `dashboard-add-${w.id}`)}
                  aria-label={`Remove ${w.title} from dashboard`}
                  title="Remove from dashboard"
                  className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            )
            return w.bare ? (
              <section key={w.id} aria-labelledby={`dashboard-widget-${w.id}`} className="anim-in min-w-0 basis-full not-first:mt-4">
                <div className="mb-4 flex items-center justify-between gap-4">
                  <h2 id={`dashboard-widget-${w.id}`} className="text-lg font-semibold">
                    {w.title}
                  </h2>
                  {actions}
                </div>
                {w.node}
              </section>
            ) : (
              <Panel key={w.id} title={w.title} action={actions} className="anim-in min-w-0 flex-1 basis-72">
                {w.node}
              </Panel>
            )
          })}
        </div>
      )}

      {available.length > 0 && (
        <section aria-labelledby="dashboard-add-title" className="rounded-[var(--radius-card)] border border-dashed">
          <div className="px-[var(--card-pad)] pt-[var(--card-pad)]">
            <h2 id="dashboard-add-title" className="text-base font-semibold">
              Add to your dashboard
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {shown.length === 0
                ? "Your overview stays at the top. Pick anything else you want to see below it."
                : "Anything you add appears above, in the order you add it."}
            </p>
          </div>
          <ul className="grid gap-x-4 p-[calc(var(--card-pad)-0.5rem)] pt-2 sm:grid-cols-2">
            {available.map((w) => (
              <li key={w.id}>
                <button
                  type="button"
                  id={`dashboard-add-${w.id}`}
                  onClick={() => save([...shownIds, w.id], `dashboard-remove-${w.id}`)}
                  className="group flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-dashed text-muted-foreground transition-colors group-hover:border-primary group-hover:text-primary">
                    <Plus className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">
                      <span className="sr-only">Add </span>
                      {w.title}
                    </span>
                    <span className="block text-xs text-muted-foreground">{w.description}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
