import { describe, expect, it } from "vitest"
import { gradeRequest } from "../rubrics"
import { narrativeStrong, narrativeWeak } from "../fixtures"
import { gradeTask } from "../score"
import { chunkText, cosine, coverageFromMatch } from "./meaning"
import { cachePath, folderCache } from "./folder"
import { buildHostedMessages, HOSTED_MODEL, markHosted, markRequest, readHostedAnswer, VISION_MODEL, workForHosted } from "./hosted"
import { buildMarkMessages, HOSTED_WORDS, hostedBatches, interleave, MARK_PREFILL, mergeMarks, parseMark, workForMarking } from "./prompt"

const req = (o: Record<string, string>) =>
  gradeRequest.parse({ programme: "MYP", subjectName: "English", subjectGroup: "Language and literature", year: "3", taskType: "Practice worksheet", ...o })

describe("meaning helpers", () => {
  it("measures similarity of normalised vectors", () => {
    expect(cosine([1, 0], [1, 0])).toBe(1)
    expect(cosine([1, 0], [0, 1])).toBe(0)
  })

  it("splits work into paragraph-sized pieces", () => {
    const long = Array.from({ length: 300 }, (_, i) => `word${i}`).join(" ")
    const chunks = chunkText(`${long}\n\nshort\n\nThis paragraph has more than eight words in it, so it stays.`)
    expect(chunks.map((c) => c.split(" ").length)).toEqual([120, 120, 60, 12])
    expect(chunkText("too short")).toEqual(["too short"])
  })

  it("maps similarity to task coverage using the calibrated range", () => {
    expect(coverageFromMatch(0.1)).toBe(0) // unrelated work measured up to 0.30
    expect(coverageFromMatch(0.25)).toBeCloseTo(0.5)
    expect(coverageFromMatch(0.36)).toBe(1) // own-task matches measured 0.32-0.74
  })
})

describe("grading with the meaning match", () => {
  const task = "Write a narrative about a moment of unexpected courage."

  it("lets a story that fits the task in meaning pass, without naming the theme", () => {
    const r = gradeTask(req({ task, taskMatch: "0.32", criteria: "C,D" }), narrativeStrong.replace("quiet courage", "quiet kindness"))
    expect(r.next_steps.join(" ")).not.toMatch(/Answer the task directly/)
    expect(r.summary).toMatch(/Task fit: strong match in meaning/)
  })

  it("flags a story that doesn't respond to the task", () => {
    const onTask = gradeTask(req({ task, taskMatch: "0.32", criteria: "C,D" }), narrativeStrong)
    const offTask = gradeTask(req({ task, taskMatch: "0.05", criteria: "C,D" }), narrativeStrong)
    expect(offTask.next_steps[0]).toMatch(/Answer the task directly: your work doesn't seem to respond to "Write a narrative/)
    expect(offTask.summary).toMatch(/weak match/)
    expect(offTask.criteria[0].score).toBeLessThan(onTask.criteria[0].score)
  })

  it("counts synonyms: the meaning match overrides missing task words", () => {
    const essay = `In "The Sea", the poet uses imagery of crashing waves to suggest the speaker's loneliness. This suggests that isolation is overwhelming, because the reader feels the force of the water. Furthermore, the phrase "silent shore" implies calm acceptance of grief, and the tide represents the passing of time.`
    const sorrowTask = "Analyse how the poet presents sorrow and mourning."
    const literalOnly = gradeTask(req({ task: sorrowTask, taskType: "Essay" }), essay)
    const withMeaning = gradeTask(req({ task: sorrowTask, taskType: "Essay", taskMatch: "0.6" }), essay)
    expect(literalOnly.next_steps.join(" ")).toMatch(/Answer the task directly/)
    expect(withMeaning.next_steps.join(" ")).not.toMatch(/Answer the task directly/)
  })

  it("ignores a match when no task was given, and reports the type of writing", () => {
    const r = gradeTask(req({ taskMatch: "0.05", criteria: "C,D" }), narrativeWeak)
    expect(r.summary).not.toMatch(/Task fit/)
    expect(r.mode).toBe("narrative")
  })
})

describe("on-device marking prompt", () => {
  const input = {
    programme: "MYP" as const,
    year: 5,
    subjectName: "Visual Arts",
    taskType: "Summative assessment",
    task: "Investigate an art movement.",
    criteria: [{ id: "A", name: "Investigating", max: 8, asks: ["investigate a movement or genre", "critique an artwork or performance from it"] }],
    text: "Impressionism began in Paris in the 1860s.\n\nMonet painted light.",
  }

  it("gives the model one criterion, its strands, the levels and the work, and asks for the mark first", () => {
    const [system, user] = buildMarkMessages(input, input.criteria[0])
    expect(system.content).toMatch(/IB Visual Arts teacher marking an MYP Year 5 student's work/)
    expect(system.content).toMatch(/Be strict/)
    expect(user.content).toContain("Criterion A: Investigating (0 to 8). The student should:\ni. investigate a movement or genre\nii. critique an artwork or performance from it\n")
    expect(user.content).toContain("The task was: Investigate an art movement.")
    expect(user.content).toContain("7-8 excellent:")
    expect(user.content).toContain('"""\nImpressionism began in Paris in the 1860s.\n\nMonet painted light.\n"""')
    expect(user.content).toMatch(/layout:\nMark: a whole number from 0 to 8\nWhy: /)
    expect(MARK_PREFILL.endsWith("Mark: ")).toBe(true)
  })

  it("names the criterion alone when it has no strands, for a Diploma student", () => {
    const [system, user] = buildMarkMessages({ ...input, programme: "DP", task: "" }, { id: "B", name: "Organisation", max: 5, asks: [] })
    expect(system.content).toMatch(/marking a Diploma Programme student's work/)
    expect(user.content).toContain("Criterion B: Organisation (0 to 8).\n\nLevels:")
  })

  it("reads long work from both ends", () => {
    const words = Array.from({ length: 3000 }, (_, i) => `w${i}`)
    const { work, cut } = workForMarking(words.join(" "))
    expect(cut).toBe(true)
    expect(work.split(/\s+/)).toEqual([...words.slice(0, 1800), "[…]", ...words.slice(-600)])
    expect(workForMarking("short work")).toEqual({ work: "short work", cut: false })
  })

  it("reads the mark and comments from the model's answer, scaling the mark to the criterion's maximum", () => {
    const reply = "6\nWhy: The movement is explained in detail but the critique **lacks depth**.\nTo improve: Link each feature of the painting to its effect."
    expect(parseMark(reply, 8)).toEqual({ score: 6, why: "The movement is explained in detail but the critique lacks depth.", improve: "Link each feature of the painting to its effect." })
    expect(parseMark(reply, 10).score).toBe(8)
    expect(parseMark("4", 8)).toEqual({ score: 4, why: "", improve: "" }) // the mark arrives first, before the comments
    expect(parseMark("The work is good.", 8).score).toBeNull()
    expect(parseMark("9\nWhy: x", 8).score).toBeNull()
  })

  it("tells the marker what each criterion asks for, except those judged from a performance", () => {
    const arts = gradeTask(req({ subjectName: "Visual Arts", subjectGroup: "Arts", criteria: "A,C" }), narrativeStrong)
    expect(arts.criteria.map((c) => c.asks)).toEqual([["investigate a movement or genre", "critique an artwork or performance from it"], undefined])
  })
})

describe("keeping the models in a folder the student chose", () => {
  // A stand-in for the browser's folder handle: folders and files in memory. Like the browser, it makes an empty file as soon as one is asked for, and a write only lands on close.
  type Dir = { dirs: Record<string, Dir>; files: Record<string, Blob> }
  const dir = (): Dir => ({ dirs: {}, files: {} })
  const missing = () => new DOMException("not found", "NotFoundError")
  const handle = (d: Dir): FileSystemDirectoryHandle =>
    ({
      async getDirectoryHandle(name: string, options?: { create?: boolean }) {
        if (!d.dirs[name] && !options?.create) throw missing()
        return handle((d.dirs[name] ??= dir()))
      },
      async getFileHandle(name: string, options?: { create?: boolean }) {
        if (!d.files[name] && !options?.create) throw missing()
        d.files[name] ??= new Blob([])
        return {
          getFile: async () => d.files[name],
          createWritable: async () => {
            const chunks: BlobPart[] = []
            return new WritableStream<Uint8Array>({ write: (chunk) => void chunks.push(chunk.slice()), close: () => void (d.files[name] = new Blob(chunks)) })
          },
        }
      },
      removeEntry: async (name: string) => void delete d.files[name],
    }) as unknown as FileSystemDirectoryHandle

  const url = "https://huggingface.co/onnx-community/Qwen3-4B-ONNX/resolve/main/onnx/model_q4f16.onnx"

  it("lays files out by the address they came from, with names every system accepts", () => {
    expect(cachePath(url)).toEqual(["Academia AI models", "huggingface.co", "onnx-community", "Qwen3-4B-ONNX", "resolve", "main", "onnx", "model_q4f16.onnx"])
    expect(cachePath("/models/../a:b/c?.json")).toEqual(["Academia AI models", "models", "a_b", "c_.json"])
  })

  it("saves a download and reads it back, and reports what isn't there yet", async () => {
    const root = dir()
    const cache = folderCache(handle(root))
    expect(await cache.match(url)).toBeUndefined()
    await cache.put(url, new Response(new Uint8Array([1, 2, 3, 4])))
    const hit = await cache.match(url)
    expect(hit?.headers.get("content-length")).toBe("4")
    expect([...new Uint8Array(await hit!.arrayBuffer())]).toEqual([1, 2, 3, 4])
    expect(Object.keys(root.dirs)).toEqual(["Academia AI models"])
  })

  it("leaves nothing behind when a download stops halfway", async () => {
    const root = dir()
    const cache = folderCache(handle(root))
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]))
        controller.error(new Error("connection lost"))
      },
    })
    await expect(cache.put(url, new Response(broken))).rejects.toThrow("connection lost")
    expect(await cache.match(url)).toBeUndefined()
    expect(root.dirs["Academia AI models"].dirs["huggingface.co"].dirs["onnx-community"].dirs["Qwen3-4B-ONNX"].dirs.resolve.dirs.main.dirs.onnx.files).toEqual({})
  })
})

describe("hosted marking (no download)", () => {
  const input = {
    programme: "MYP" as const,
    year: 5,
    subjectName: "Visual Arts",
    taskType: "Summative assessment",
    task: "Investigate an art movement.",
    criteria: [
      { id: "A", name: "Investigating", max: 8, asks: ["investigate a movement or genre", "critique an artwork or performance from it"] },
      { id: "B", name: "Organisation", max: 10, asks: [] },
    ],
    text: "Impressionism began in Paris in the 1860s. Monet painted light.",
  }
  const reply = (body: unknown, init?: ResponseInit) => async () => new Response(JSON.stringify(body), init)
  const answer = { criteria: [{ id: "a", why: "Explains the movement but the critique is thin.", improve: "Link each feature to its effect.", mark: 5 }, { id: "B", why: "Clear order.", improve: "Add headings.", mark: 11 }] }

  it("sends the work once, with every criterion, its strands and the levels", () => {
    const [system, user] = buildHostedMessages(input)
    expect(system.content).toMatch(/IB Visual Arts teacher marking an MYP Year 5 student's work/)
    expect(system.content).toMatch(/Be strict/)
    expect(user.content).toContain("Criterion A: Investigating. The student should:")
    expect(user.content).toContain("ii. critique an artwork or performance from it")
    expect(user.content).toContain("Criterion B: Organisation.")
    expect(user.content).toContain("The task was: Investigate an art movement.")
    expect(user.content).toContain("7-8 excellent:")
    expect(user.content.split("Impressionism began in Paris").length).toBe(2)
  })

  it("reads a mark per criterion, scaled to its maximum and kept inside the scale", () => {
    expect(readHostedAnswer(JSON.stringify(answer), input.criteria)).toEqual({
      marks: {
        A: { score: 5, why: "Explains the movement but the critique is thin.", improve: "Link each feature to its effect." },
        B: { score: 10, why: "Clear order.", improve: "Add headings." }, // 11 is capped at 8 of 8, which is 10 of 10
      },
      steps: [],
    })
    expect(readHostedAnswer("not json", input.criteria)).toBeNull()
    expect(readHostedAnswer(JSON.stringify({ criteria: [{ id: "Z", why: "", improve: "", mark: 3 }] }), input.criteria)).toBeNull()
  })

  it("asks the open model for a fixed answer shape and returns its marks", async () => {
    let sent: { url: string; headers: Record<string, string>; body: { model: string; response_format: { type: string }; messages: unknown[] } } | undefined
    const fetcher = (async (url: string, init: RequestInit) => {
      sent = { url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) }
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }))
    }) as unknown as typeof fetch
    const result = await markHosted(input, "test-key", fetcher)
    expect(result).toMatchObject({ ok: true, marks: { A: { score: 5 }, B: { score: 10 } } })
    expect(sent?.url).toBe("https://api.groq.com/openai/v1/chat/completions")
    expect(sent?.headers.Authorization).toBe("Bearer test-key")
    expect(sent?.body.model).toBe(HOSTED_MODEL)
    expect(sent?.body.response_format.type).toBe("json_schema")
    // The model may only label a mark with a criterion asked about, so "Criterion A" can't come back.
    expect(sent?.body).toMatchObject({ response_format: { json_schema: { schema: { properties: { criteria: { items: { properties: { id: { enum: ["A", "B"] } } } } } } } } })
  })

  it('reads a mark labelled "Criterion A" as Criterion A', () => {
    const labelled = { criteria: [{ id: "Criterion A", why: "Thin critique.", improve: "Analyse one work.", mark: 4 }] }
    expect(readHostedAnswer(JSON.stringify(labelled), input.criteria)).toEqual({ marks: { A: { score: 4, why: "Thin critique.", improve: "Analyse one work." } }, steps: [] })
  })

  it('reads a "none" section as not started, with 0 whatever mark the model wrote', () => {
    const body = { criteria: [{ id: "A", section: "Criterion A", why: "Fine.", improve: "More.", mark: 6 }, { id: "B", section: "None", why: "Nothing covers it.", improve: "Write the plan first.", mark: 3 }] }
    expect(readHostedAnswer(JSON.stringify(body), input.criteria)?.marks).toEqual({
      A: { score: 6, why: "Fine.", improve: "More." },
      B: { score: 0, why: "Nothing covers it.", improve: "Write the plan first.", notStarted: true },
    })
  })

  it("reads the steps in order, normalising the criterion, dropping empty ones and keeping five", () => {
    const step = (criterion: string, action: string) => ({ criterion, action })
    const steps = [step("Criterion B", " Add headings. "), step("A", "  "), step("A", "two"), step("A", "three"), step("B", "four"), step("A", "five"), step("B", "six")]
    expect(readHostedAnswer(JSON.stringify({ ...answer, steps }), input.criteria)?.steps).toEqual([step("B", "Add headings."), step("A", "two"), step("A", "three"), step("B", "four"), step("A", "five")])
  })

  it("still returns the marks when the answer has no steps", () => {
    const read = readHostedAnswer(JSON.stringify(answer), input.criteria)
    expect(read?.steps).toEqual([])
    expect(read?.marks.A.score).toBe(5)
  })

  it("asks for a section per criterion and an ordered list of steps", async () => {
    let body: { max_completion_tokens: number; response_format: { json_schema: { schema: { required: string[]; properties: { criteria: { items: { required: string[]; properties: Record<string, unknown> } }; steps: { items: { properties: { criterion: { enum: string[] } } } } } } } } } | undefined
    const fetcher = (async (_url: string, init: RequestInit) => {
      body = JSON.parse(String(init.body))
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }))
    }) as unknown as typeof fetch
    await markHosted({ ...input, sections: true }, "k", fetcher)
    const schema = body!.response_format.json_schema.schema
    expect(schema.required).toEqual(["criteria", "steps"])
    expect(Object.keys(schema.properties.criteria.items.properties)).toEqual(["id", "section", "why", "improve", "mark"])
    expect(schema.properties.criteria.items.required).toEqual(["id", "section", "why", "improve", "mark"])
    expect(schema.properties.steps.items.properties.criterion.enum).toEqual(["A", "B"])
    expect(body!.max_completion_tokens).toBe(2000)
  })

  it("asks which part covers a criterion only for work written in sections", () => {
    expect(buildHostedMessages({ ...input, sections: true })[1].content).toContain('"none" if no part of the work was written for it')
    expect(buildHostedMessages(input)[1].content).not.toContain('"none"')
  })

  it("an essay's answer can't come back as not started: its schema has no section", async () => {
    let body: { response_format: { json_schema: { schema: { properties: { criteria: { items: { required: string[] } } } } } } } | undefined
    const fetcher = (async (_url: string, init: RequestInit) => {
      body = JSON.parse(String(init.body))
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }))
    }) as unknown as typeof fetch
    await markHosted(input, "k", fetcher)
    expect(body!.response_format.json_schema.schema.properties.criteria.items.required).toEqual(["id", "why", "improve", "mark"])
  })

  it("cuts work that still doesn't fit part by part, keeping the start and the end of every criterion's part", () => {
    expect(workForHosted("  short work ")).toEqual({ work: "short work", cut: false })
    const section = (id: string) => `Criterion ${id}\n${Array.from({ length: 1500 }, (_, i) => `${id.toLowerCase()}${i}`).join(" ")}`
    const { work, cut } = workForHosted(["A", "B", "C", "D"].map(section).join("\n\n"))
    expect(cut).toBe(true)
    for (const id of ["A", "B", "C", "D"]) {
      expect(work).toContain(`Criterion ${id} ${id.toLowerCase()}0 `)
      expect(work).toContain(`${id.toLowerCase()}1499`)
    }
    expect(work.split(/\s+/).length).toBeLessThanOrEqual(HOSTED_WORDS + 8)
    expect(work).not.toContain("d1000")
    const plain = Array.from({ length: 5000 }, (_, i) => `w${i}`).join(" ")
    expect(workForHosted(plain)).toEqual(workForMarking(plain, HOSTED_WORDS))
  })

  it("sends a long report a few parts at a time, each with the criteria its parts were written for", () => {
    const part = (id: string, n: number) => `Criterion ${id}: heading\n${Array.from({ length: n }, (_, i) => `${id.toLowerCase()}${i}`).join(" ")}`
    const criteria = ["A", "B", "C"].map((id) => ({ id, name: id, max: 8, asks: [] }))
    const report = { ...input, sections: true, taskImages: ["data:image/png;base64,AAAA"], criteria, text: `My project\n\n${part("A", 3000)}\n\n${part("B", 800)}\n\n${part("C", 2500)}` }
    const batches = hostedBatches(report)
    expect(batches.map((b) => b.criteria.map((c) => c.id))).toEqual([["A", "B"], ["C"]])
    expect(batches[0].text).toMatch(/^My project\n\nCriterion A/)
    expect(batches[0].text).toContain("b799")
    expect(batches[1].text).toMatch(/^Criterion C: heading\nc0 /)
    expect(batches.map((b) => b.taskImages?.length)).toEqual([1, undefined])
    // Every word of the report is in exactly one request.
    expect(batches.flatMap((b) => b.text.split(/\s+/)).length).toBe(report.text.split(/\s+/).length)
    // A criterion with no heading of its own could be written anywhere, so every request asks about it.
    expect(hostedBatches({ ...report, text: `${part("A", 3000)}\n\n${part("B", 2000)}` }).map((b) => b.criteria.map((c) => c.id))).toEqual([["A", "C"], ["B", "C"]])
    // Work that fits, an essay, and a report with no criterion headings each go in one request.
    expect(hostedBatches({ ...report, text: part("A", 100) })).toHaveLength(1)
    expect(hostedBatches({ ...report, sections: false })).toHaveLength(1)
    expect(hostedBatches({ ...report, text: Array.from({ length: 6000 }, () => "w").join(" ") })).toHaveLength(1)
  })

  it("combines the answers to several requests", () => {
    const started = { score: 5, why: "", improve: "" }
    const none = { score: 0, why: "", improve: "", notStarted: true as const }
    expect(mergeMarks<{ score: number; notStarted?: true }>({ A: started, C: none }, { B: started, C: started })).toEqual({ A: started, B: started, C: started })
    expect(mergeMarks<{ score: number; notStarted?: true }>({ C: started }, { C: none })).toEqual({ C: started })
    expect(interleave([["a1", "a2", "a3"], ["b1"], []])).toEqual(["a1", "b1", "a2", "a3"])
  })

  it("passes on how the subject is marked, and that tables and figures may not have survived the copy", () => {
    const sent = buildHostedMessages({ ...input, notes: "The product is a thing." })[1].content
    expect(sent).toContain("How this subject is marked:\nThe product is a thing.")
    expect(sent).toContain("Do not mark the work down for layout")
    expect(buildHostedMessages(input)[1].content).not.toContain("How this subject is marked")
    expect(markRequest.safeParse({ ...input, notes: "x".repeat(1501) }).success).toBe(false)
  })

  it("sends the pictures' text to the marker and never the pictures themselves", async () => {
    const calls: { model: string; messages: { content: unknown }[] }[] = []
    const picture = "data:image/png;base64,iVBORw0KGgo="
    const fetcher = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      calls.push(body)
      const content = body.model === VISION_MODEL ? "A diagram of a water cycle." : JSON.stringify(answer)
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }))
    }) as unknown as typeof fetch
    const result = await markHosted({ ...input, task: "", taskImages: [picture] }, "k", fetcher)
    expect(result).toMatchObject({ ok: true, marks: { A: { score: 5 } } })
    expect(result).not.toHaveProperty("imagesUnread")
    expect(calls.map((c) => c.model)).toEqual([VISION_MODEL, HOSTED_MODEL])
    expect(calls[0].messages[0].content).toMatchObject([{ type: "text" }, { type: "image_url", image_url: { url: picture } }])
    const marking = JSON.stringify(calls[1])
    expect(marking).toContain('Pictures attached to the task, as read for you:\\n\\"\\"\\"\\nA diagram of a water cycle.')
    expect(marking).not.toContain("data:image")
  })

  it("still marks, and says the pictures went unread, when the picture reader fails", async () => {
    const fetcher = (async (_url: string, init: RequestInit) => {
      if (JSON.parse(String(init.body)).model === VISION_MODEL) return new Response("{}", { status: 500 })
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }))
    }) as unknown as typeof fetch
    const result = await markHosted({ ...input, taskImages: ["data:image/png;base64,iVBORw0KGgo="] }, "k", fetcher)
    expect(result).toMatchObject({ ok: true, imagesUnread: true, marks: { A: { score: 5 } } })
  })

  it("reports a used-up allowance as busy, with when to try again, and anything else as failed", async () => {
    expect(await markHosted(input, "k", reply({}, { status: 429, headers: { "retry-after": "12.4" } }) as unknown as typeof fetch)).toEqual({ ok: false, reason: "busy", retryAfter: 13 })
    expect(await markHosted(input, "k", reply({}, { status: 500 }) as unknown as typeof fetch)).toEqual({ ok: false, reason: "failed" })
    expect(await markHosted(input, "k", reply({ choices: [{ message: { content: "sorry" } }] }) as unknown as typeof fetch)).toEqual({ ok: false, reason: "failed" })
    expect(await markHosted(input, "k", (async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch)).toEqual({ ok: false, reason: "failed" })
  })

  it("rejects requests that aren't a marking request", () => {
    expect(markRequest.safeParse(input).success).toBe(true)
    expect(markRequest.safeParse({ ...input, criteria: [] }).success).toBe(false)
    expect(markRequest.safeParse({ ...input, text: " " }).success).toBe(false)
    const png = "data:image/png;base64,iVBORw0KGgo="
    expect(markRequest.safeParse({ ...input, taskImages: [png, png, png] }).success).toBe(true)
    expect(markRequest.safeParse({ ...input, taskImages: [png, png, png, png] }).success).toBe(false)
    expect(markRequest.safeParse({ ...input, taskImages: ["data:text/html;base64,PGI+"] }).success).toBe(false)
  })
})
