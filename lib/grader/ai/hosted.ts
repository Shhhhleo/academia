// Marks the work with an open-source model on a hosted service, so students download nothing.
// Used on the server only: it needs the provider's key, and the student's work is sent to the provider to be marked.
import { z } from "zod"
import { LEVELS, MAX_WORDS, STRICT, strands, student, workForMarking, type MarkInput } from "./prompt"
import type { ChatMessage } from "./protocol"

/**
 * An open-weight model served by Groq. Groq's free plan allows it 30 requests and 8,000 tokens a minute,
 * and 1,000 requests and 200,000 tokens a day, shared by every student: about one long task a minute.
 */
export const HOSTED_MODEL = "openai/gpt-oss-120b"
/** gpt-oss-120b cannot read pictures (it answers 400), so this model turns them into text first. */
export const VISION_MODEL = "qwen/qwen3.8-27b"
const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions"

/** What the page sends to be marked. Trust boundary: validated on the server. */
export const markRequest = z.object({
  programme: z.enum(["MYP", "DP"]),
  year: z.coerce.number().int().min(1).max(5),
  subjectName: z.string().trim().min(1).max(120),
  taskType: z.string().trim().min(1).max(60),
  task: z.string().max(5_000).optional(),
  criteria: z
    .array(z.object({ id: z.string().trim().min(1).max(4), name: z.string().trim().min(1).max(80), max: z.number().int().min(1).max(40), asks: z.array(z.string().trim().max(200)).max(8) }))
    .min(1)
    .max(8),
  text: z.string().trim().min(1).max(200_000),
  sections: z.boolean().optional(),
  taskImages: z.array(z.string().regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/).max(1_400_000)).max(3).optional(),
}) satisfies z.ZodType<MarkInput>

export interface Mark {
  /** The mark on the criterion's own scale; null when the marker gave none. */
  score: number | null
  why: string
  improve: string
  /** No part of the work was written for this criterion yet. */
  notStarted?: true
}

export interface Step {
  criterion: string
  action: string
}

/** The work as the hosted model reads it. Long work with a "Criterion B" style heading per section is cut section by section, so no criterion's section is dropped. */
// shortcut: only headings that say "Criterion X" are recognised; sections headed otherwise ("Planning") are cut from both ends like any long work. Upgrade if students' reports use other headings.
export function workForHosted(text: string): { work: string; cut: boolean } {
  if (text.trim().split(/\s+/).length <= MAX_WORDS) return { work: text.trim(), cut: false }
  const parts = text.split(/^(?=[ \t]*Criteri(?:on|a)\s+[A-H]\b)/im).map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) return workForMarking(text)
  const share = Math.floor(MAX_WORDS / parts.length)
  const kept = parts.map((p) => {
    const words = p.split(/\s+/)
    return words.length <= share ? p : `${words.slice(0, share).join(" ")}\n[…]`
  })
  return { work: kept.join("\n\n"), cut: true }
}

/** Reads the pictures pasted under the task into text. Null on any failure; only a status or error name is logged, never content. */
async function readPictures(images: string[], subjectName: string, apiKey: string, fetcher: typeof fetch): Promise<string | null> {
  try {
    const res = await fetcher(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: VISION_MODEL,
        temperature: 0,
        max_completion_tokens: 700,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: `These pictures were attached to an IB ${subjectName} task. For each picture, write out all the text in it exactly as written, then describe any diagram, chart, artwork or photo in two or three sentences. Do not answer the task and do not add advice.` },
              ...images.map((url) => ({ type: "image_url", image_url: { url } })),
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) {
      console.error("grader: picture reader answered", res.status)
      return null
    }
    const content = (await res.json())?.choices?.[0]?.message?.content
    return typeof content === "string" ? content.trim().slice(0, 3_000) || null : null
  } catch (err) {
    console.error("grader: picture reader failed", err instanceof Error ? err.name : "error")
    return null
  }
}

/** Chat messages asking the model to mark the work on every criterion at once: the work is sent a single time, which the per-minute token limit needs. */
export function buildHostedMessages(input: MarkInput, pictures?: string): ChatMessage[] {
  const criteria = input.criteria.map((c) => `Criterion ${c.id}: ${c.name}.${c.asks.length ? ` The student should:\n${strands(c.asks)}` : ""}`).join("\n\n")
  const { work, cut } = workForHosted(input.text)
  const context = [input.task?.trim() ? `The task was: ${input.task.trim()}` : "", pictures ? `Pictures attached to the task, as read for you:\n"""\n${pictures}\n"""` : ""].filter(Boolean).join("\n")
  return [
    {
      role: "system",
      content: `You are an experienced IB ${input.subjectName} teacher marking ${student(input)} student's work, one criterion at a time. ${STRICT}`,
    },
    {
      role: "user",
      content: `Mark this work (${input.taskType}) on each criterion below, each from 0 to 8, judging each on its own.

${criteria}
${context ? `\n${context}\n` : ""}
${LEVELS}

The student's work:
"""
${work}
"""

${cut ? "Where the work shows […], part of it was left out to fit.\n\n" : ""}${
        // Only work written as a part per criterion can have a criterion that is not started. An essay answers every criterion with the same writing.
        input.sections
          ? `Work like a portfolio, design folder, process journal or project report often has a separate part for each criterion, and the student may not have written every part yet. For each criterion give: "section", the heading or a few words naming the part of the work written for that criterion ("whole work" if the work is one piece), or "none" if no part of the work was written for it; "why", one sentence on what that part does well and what it lacks for the criterion; "improve", one sentence with the single most useful change; then "mark", a whole number from 0 to 8, judged on that part alone. A criterion with "section" "none" has not been started: its mark is 0, "why" says that no part of the work covers it, and "improve" says what to write first. Work that is there but does not do what a criterion asks gets a low mark, not "none".`
          : `For each criterion give: "why", one sentence on what the work does well and what it lacks for that criterion; "improve", one sentence with the single most useful change; then "mark", a whole number from 0 to 8. Work that does not address a criterion gets a low mark on it.`
      }

Then give "steps": the 3 to 5 changes that would raise the marks most, in the order the student should make them, most valuable first. Each has "criterion", the one it helps, and "action", one sentence saying exactly what to add or change and where in the work.`,
    },
  ]
}

const answer = z.object({
  criteria: z.array(z.object({ id: z.string(), section: z.string().default(""), why: z.string(), improve: z.string(), mark: z.number() })),
  steps: z.array(z.object({ criterion: z.string(), action: z.string() })).default([]),
})

// The model sometimes writes "Criterion A" for "A".
const criterionId = (id: string) => id.trim().toUpperCase().replace(/^CRITERION\s+/, "")

/** The model's answer as a mark per criterion asked about, each scaled from 0–8 to the criterion's maximum, and the steps to improve in its order. Null if no mark can be read. */
export function readHostedAnswer(content: string, criteria: MarkInput["criteria"]): { marks: Record<string, Mark>; steps: Step[] } | null {
  let parsed
  try {
    parsed = answer.safeParse(JSON.parse(content))
  } catch {
    return null
  }
  if (!parsed.success) return null
  const marks: Record<string, Mark> = {}
  for (const c of criteria) {
    const got = parsed.data.criteria.find((x) => criterionId(x.id) === c.id.toUpperCase())
    if (!got) continue
    const why = got.why.trim()
    const improve = got.improve.trim()
    // A "none" section is a criterion with no work written for it, whatever number the model gave.
    marks[c.id] = /^none\b/i.test(got.section.trim())
      ? { score: 0, why, improve, notStarted: true }
      : { score: Math.round((Math.min(8, Math.max(0, Math.round(got.mark))) / 8) * c.max), why, improve }
  }
  if (!Object.keys(marks).length) return null
  const steps = parsed.data.steps.map((s) => ({ criterion: criterionId(s.criterion), action: s.action.trim() })).filter((s) => s.action).slice(0, 5)
  return { marks, steps }
}

export type HostedResult = { ok: true; marks: Record<string, Mark>; steps: Step[]; imagesUnread?: true } | { ok: false; reason: "busy" | "failed"; retryAfter?: number }

/** Sends the work to the hosted model and returns its marks. "busy" means the free allowance is used up for now. */
export async function markHosted(input: MarkInput, apiKey: string, fetcher: typeof fetch = fetch): Promise<HostedResult> {
  const ids = input.criteria.map((c) => c.id)
  // Without "section" in the answer, no criterion can come back as not started.
  const section = input.sections ? { section: { type: "string" } } : {}
  const item = {
    type: "object",
    properties: { id: { type: "string", enum: ids }, ...section, why: { type: "string" }, improve: { type: "string" }, mark: { type: "integer" } },
    required: ["id", ...Object.keys(section), "why", "improve", "mark"],
    additionalProperties: false,
  }
  const step = { type: "object", properties: { criterion: { type: "string", enum: ids }, action: { type: "string" } }, required: ["criterion", "action"], additionalProperties: false }
  try {
    // The pictures are read into text first and never sent to the marking model, which cannot read them.
    const pictures = input.taskImages?.length ? await readPictures(input.taskImages, input.subjectName, apiKey, fetcher) : undefined
    const res = await fetcher(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: HOSTED_MODEL,
        messages: buildHostedMessages(input, pictures ?? undefined),
        temperature: 0,
        reasoning_effort: "low",
        include_reasoning: false,
        max_completion_tokens: 2000,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "marks",
            strict: true,
            schema: { type: "object", properties: { criteria: { type: "array", items: item }, steps: { type: "array", items: step } }, required: ["criteria", "steps"], additionalProperties: false },
          },
        },
      }),
      signal: AbortSignal.timeout(45_000),
    })
    if (res.status === 429) return { ok: false, reason: "busy", retryAfter: Math.ceil(Number(res.headers.get("retry-after"))) || 60 }
    if (!res.ok) {
      // The status only: never log the student's work.
      console.error("grader: hosted marker answered", res.status)
      return { ok: false, reason: "failed" }
    }
    const content = (await res.json())?.choices?.[0]?.message?.content
    const read = typeof content === "string" ? readHostedAnswer(content, input.criteria) : null
    return read ? { ok: true, ...read, ...(pictures === null ? { imagesUnread: true as const } : {}) } : { ok: false, reason: "failed" }
  } catch (err) {
    console.error("grader: hosted marker failed", err instanceof Error ? err.name : "error")
    return { ok: false, reason: "failed" }
  }
}
