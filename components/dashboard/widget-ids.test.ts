import { expect, it } from "vitest"
import { parseWidgetIds } from "./widget-ids"

const known = ["subjects", "recent", "goals"]

it("keeps known ids in the order they were added", () => {
  expect(parseWidgetIds('["goals","subjects"]', known)).toEqual(["goals", "subjects"])
})

it("drops unknown, repeated and non-string entries", () => {
  expect(parseWidgetIds('["goals","gone",7,"goals",null]', known)).toEqual(["goals"])
})

it("shows nothing for empty, malformed or non-array storage", () => {
  expect(parseWidgetIds("", known)).toEqual([])
  expect(parseWidgetIds("{oops", known)).toEqual([])
  expect(parseWidgetIds('{"goals":true}', known)).toEqual([])
})
