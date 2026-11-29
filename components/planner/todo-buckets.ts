import { differenceInCalendarDays, format, parseISO } from "date-fns"
import type { Todo } from "@/lib/data/types"
import { addDays } from "@/lib/study/streak"

/** The to-do list is grouped by time, in this order. */
export const BUCKETS = [
  { id: "overdue", title: "Overdue" },
  { id: "today", title: "Today" },
  { id: "week", title: "Next 7 days" },
  { id: "later", title: "Later" },
  { id: "none", title: "No date" },
] as const

export type BucketId = (typeof BUCKETS)[number]["id"]

/** yyyy-mm-dd strings sort as text, so plain comparison is enough. */
export function bucketOf(due: string | null, today: string): BucketId {
  if (!due) return "none"
  if (due < today) return "overdue"
  if (due === today) return "today"
  return due <= addDays(today, 7) ? "week" : "later"
}

/** Short due text for a row. A task due today gets none: its group heading already says so. */
export function dueLabel(due: string | null, today: string): string | null {
  if (!due || due === today) return null
  const days = differenceInCalendarDays(parseISO(due), parseISO(today))
  if (days === -1) return "Due yesterday"
  if (days < 0) return `${-days} days late`
  return days === 1 ? "Tomorrow" : format(parseISO(due), "EEE d MMM")
}

/** Soonest first, then highest priority, then oldest. Undated tasks go last. */
export const byDue = (a: Todo, b: Todo) =>
  (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999") || b.priority - a.priority || a.created_at.localeCompare(b.created_at)
