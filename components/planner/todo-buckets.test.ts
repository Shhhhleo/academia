import { expect, it } from "vitest"
import { bucketOf, dueLabel } from "./todo-buckets"

const today = "2026-11-29"

it("puts a due date in its time bucket", () => {
  expect(bucketOf(null, today)).toBe("none")
  expect(bucketOf("2026-11-28", today)).toBe("overdue")
  expect(bucketOf(today, today)).toBe("today")
  expect(bucketOf("2026-12-06", today)).toBe("week")
  expect(bucketOf("2026-12-07", today)).toBe("later")
})

it("labels a due date relative to today", () => {
  expect(dueLabel(null, today)).toBeNull()
  expect(dueLabel(today, today)).toBeNull()
  expect(dueLabel("2026-11-28", today)).toBe("Due yesterday")
  expect(dueLabel("2026-11-20", today)).toBe("9 days late")
  expect(dueLabel("2026-11-30", today)).toBe("Tomorrow")
  expect(dueLabel("2026-12-04", today)).toBe("Fri 4 Dec")
})
