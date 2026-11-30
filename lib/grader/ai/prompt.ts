import type { ChatMessage } from "./protocol"

export interface MarkInput {
  programme: "MYP" | "DP"
  year: number
  subjectName: string
  taskType: string
  task?: string
  /** What markers of this subject look for that the criteria's own wording doesn't say. Hosted marker only. */
  notes?: string
  /** The criteria the AI can mark, each with what it asks for (its strands). */
  criteria: { id: string; name: string; max: number; asks: string[] }[]
  text: string
  /** Pictures pasted under the task (a task sheet, a stimulus, a diagram), as data URLs. Read by the hosted marker only. */
  taskImages?: string[]
  /** The work has a part per criterion (a portfolio, design folder or project report), so a criterion can be not started. Hosted marker only. */
  sections?: boolean
}

// shortcut: a 4 GB graphics card holds about 2,400 words of work beside the model; longer work is read from both ends. Raise when models that list fewer scores per token are published.
export const MAX_WORDS = 2400
/** Words of work the hosted marker takes in one request. Groq's free plan gives its model 8,000 tokens a minute, and the question and the answer need about 2,000 of them. */
export const HOSTED_WORDS = 4000

const count = (text: string) => text.trim().split(/\s+/).length

/** The work as the model reads it, and whether the middle was cut out: the first three quarters of what fits, then the end. */
export function workForMarking(text: string, max = MAX_WORDS) {
  const words = text.trim().split(/\s+/)
  if (words.length <= max) return { work: text.trim(), cut: false }
  const head = Math.round(max * 0.75)
  return { work: `${words.slice(0, head).join(" ")}\n[…]\n${words.slice(head - max).join(" ")}`, cut: true }
}

/** The work split at its "Criterion B" style headings, each part with the criterion it was written for. Anything before the first heading stays with the first part. */
// shortcut: only headings that say "Criterion X" are recognised; a report headed otherwise ("Planning") is read as one piece. Upgrade if students' reports use other headings.
const HEADING = /^[ \t]*Criteri(?:on|a)\s+([A-H])\b/im
export function criterionParts(text: string) {
  const parts = text.split(/^(?=[ \t]*Criteri(?:on|a)\s+[A-H]\b)/im).map((p) => p.trim()).filter(Boolean)
  if (parts.length > 1 && parts[0].search(HEADING) !== 0) parts.splice(0, 2, `${parts[0]}\n\n${parts[1]}`)
  return parts.map((part) => ({ part, id: part.match(HEADING)?.[1].toUpperCase() }))
}

/**
 * The work as the hosted model reads it. The page sends a long report a few parts at a time (hostedBatches), so this only cuts
 * what still doesn't fit: each "Criterion B" style part keeps its start and its end, so no criterion's part is dropped.
 */
export function workForHosted(text: string): { work: string; cut: boolean } {
  const parts = criterionParts(text)
  if (parts.length < 2) return workForMarking(text, HOSTED_WORDS)
  if (text.trim().split(/\s+/).length <= HOSTED_WORDS) return { work: text.trim(), cut: false }
  const share = Math.floor(HOSTED_WORDS / parts.length)
  return { work: parts.map(({ part }) => workForMarking(part, share).work).join("\n\n"), cut: true }
}

/**
 * The requests that mark the work with the hosted marker. Work that fits in one request goes in one. A longer report written
 * as a part per criterion goes a few parts at a time, each with the criteria its parts were written for, so every part is read whole.
 */
export function hostedBatches(input: MarkInput): MarkInput[] {
  const parts = input.sections && count(input.text) > HOSTED_WORDS ? criterionParts(input.text) : []
  if (parts.length < 2) return [input]
  const groups: { text: string; ids: (string | undefined)[] }[] = []
  for (const { part, id } of parts) {
    const last = groups.at(-1)
    if (last && count(last.text) + count(part) <= HOSTED_WORDS) groups[groups.length - 1] = { text: `${last.text}\n\n${part}`, ids: [...last.ids, id] }
    else groups.push({ text: part, ids: [id] })
  }
  const headed = new Set(parts.map((p) => p.id))
  // A criterion with no heading of its own could be written anywhere, so every request asks about it.
  const batches = groups.map((g) => ({ ...input, text: g.text, criteria: input.criteria.filter((c) => g.ids.includes(c.id.toUpperCase()) || !headed.has(c.id.toUpperCase())) })).filter((b) => b.criteria.length)
  if (batches.length < 2) return [input]
  // shortcut: the task's pictures go with the first request only, because the picture reader's allowance covers one reading a minute. Send them with each if that allowance grows.
  return batches.map((b, i) => (i ? { ...b, taskImages: undefined } : b))
}

/** One request's marks added to those of earlier requests. A criterion that several requests were asked about keeps the mark from the one that found its part. */
export function mergeMarks<M extends { notStarted?: true }>(marks: Record<string, M>, next: Record<string, M>) {
  const merged = { ...marks }
  for (const [id, mark] of Object.entries(next)) if (!merged[id] || merged[id].notStarted) merged[id] = mark
  return merged
}

/** Each request's steps taken in turn, so the first step for every part of a report comes before anyone's second. */
export const interleave = <T>(lists: T[][]) => Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => lists.flatMap((l) => l.slice(i, i + 1))).flat()

const NUMERALS = ["i", "ii", "iii", "iv", "v", "vi"]

// Shared by the on-device and the hosted marker.
export const student = (input: MarkInput) => (input.programme === "MYP" ? `an MYP Year ${input.year}` : "a Diploma Programme")
export const STRICT =
  "You give the mark a moderator would agree with. Be strict: long, fluent or well-referenced work is not automatically good. Judge the depth, accuracy and relevance of the thinking, and whether each part really does what the criterion asks."
export const LEVELS = `Levels:
1-2 limited: lists a few facts or steps with little explanation; mostly description; gaps or errors
3-4 adequate: covers the main points with some explanation, but parts are thin, generic, descriptive or not linked together
5-6 substantial: detailed and mostly accurate, explains reasons and effects, clearly linked to the task or statement of inquiry, with some depth missing
7-8 excellent: thorough, accurate and insightful throughout, precise subject vocabulary, every part justified and linked to the task or statement of inquiry`
/** What a criterion asks for, as the numbered strands of the rubric. */
export const strands = (asks: string[]) => asks.map((a, i) => `${NUMERALS[i] ?? i + 1}. ${a}`).join("\n")

/**
 * Chat messages asking the on-device model to mark the work on one criterion.
 * Every criterion is marked on the MYP's 0–8 scale (two marks per level) and scaled to its own maximum by parseMark.
 */
export function buildMarkMessages(input: MarkInput, criterion: MarkInput["criteria"][number]): ChatMessage[] {
  const asks = criterion.asks.length ? ` The student should:\n${strands(criterion.asks)}` : ""
  return [
    {
      role: "system",
      content: `You are an experienced IB ${input.subjectName} teacher marking ${student(input)} student's work against one criterion. ${STRICT}`,
    },
    {
      role: "user",
      content: `Criterion ${criterion.id}: ${criterion.name} (0 to 8).${asks}
${input.task?.trim() ? `\nThe task was: ${input.task.trim()}\n` : ""}
${LEVELS}

The student's work (${input.taskType}):
"""
${workForMarking(input.text).work}
"""

Mark the work on Criterion ${criterion.id}. Answer in exactly this layout:
Mark: a whole number from 0 to 8
Why: one sentence on what the work does well and what it lacks for this criterion
To improve: one sentence with the single most useful change /no_think`,
    },
  ]
}

/** The start of the model's answer, written for it: the next thing it writes is the mark, so the mark arrives first. */
export const MARK_PREFILL = "<think>\n\n</think>\n\nMark: "

/** Room for the mark and two sentences. */
export const MARK_TOKENS = 100

/** Reads the model's answer (which continues MARK_PREFILL): the mark scaled to the criterion's maximum, and its two comments. */
export function parseMark(reply: string, max: number) {
  const level = reply.match(/^\s*([0-8])(?!\d)/)?.[1]
  const field = (label: string) => reply.match(new RegExp(`^${label}:[ \\t]*(.+)$`, "im"))?.[1].replace(/\*\*/g, "").trim() ?? ""
  return { score: level === undefined ? null : Math.round((Number(level) / 8) * max), why: field("Why"), improve: field("To improve") }
}
