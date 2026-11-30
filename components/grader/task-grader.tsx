"use client"

import { useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type ReactNode } from "react"
import { AlertCircle, Check, ChevronDown, FileText, ImagePlus, Loader2, Lock, PencilLine, Sparkles, Upload, X } from "lucide-react"
import { cn } from "cn"
import { useShell } from "@/components/app/shell-context"
import { Panel } from "@/components/app/page-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Progress, ProgressLabel } from "@/components/ui/progress"
import { Textarea } from "@/components/ui/textarea"
import { MarkerChoice, readMarker, writeMarker, type Marker } from "@/components/grader/ai-marker"
import { Evaluation } from "@/components/grader/evaluation"
import { useMounted } from "@/hooks/use-mounted"
import { matchTask } from "@/lib/grader/ai/client"
import type { MarkInput } from "@/lib/grader/ai/prompt"
import { builtInRubric, criteriaInSections, isLanguageGroup, markingNotes, taskExample, taskTypesFor, WRITING_MODES, type GradeResult, type TaskType } from "@/lib/grader/rubrics"
import { SUBJECT_GROUPS } from "@/lib/ib"

const OTHER = "__other"
const label = "mb-1.5 block text-sm font-medium"
const hint = "mt-1.5 text-xs text-muted-foreground"
const MAX_TEXT = 200_000 // matches gradeRequest.text
const MAX_PICTURES = 3 // matches markRequest.taskImages

class UserError extends Error {}

// Read files in the browser and send only text: Vercel rejects request bodies over 4.5 MB.
async function fileText(file: File): Promise<string> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name)
  const isDocx = /\.docx$/i.test(file.name)
  const isText = file.type.startsWith("text/") || /\.(txt|md)$/i.test(file.name)
  if (!isPdf && !isDocx && !isText) {
    throw new UserError("Upload a PDF, Word (.docx) or .txt file. Photos of handwriting can't be read, so type or paste the text instead.")
  }
  try {
    const data = await file.arrayBuffer()
    if (isPdf) {
      const { extractText } = await import("unpdf")
      return (await extractText(new Uint8Array(data), { mergePages: true })).text
    }
    if (isDocx) {
      const { default: mammoth } = await import("mammoth")
      return (await mammoth.extractRawText({ arrayBuffer: data })).value
    }
    return new TextDecoder().decode(data)
  } catch (err) {
    console.error("grader: could not read file", err)
    throw new UserError("That file couldn't be opened. Try saving it again as PDF or Word, or paste the text.")
  }
}

/** A picture shrunk in the browser to a JPEG data URL: a phone photo is several MB, and the request to the AI marker must stay small. */
async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("no canvas")
  // A see-through PNG would turn black as a JPEG.
  ctx.fillStyle = "#fff"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL("image/jpeg", 0.8)
}

type Stage = "reading" | "matching" | "grading"
const STAGE_TEXT: Record<Stage, string> = { reading: "Reading your file…", matching: "Checking it answers the task…", grading: "Grading…" }

/** A numbered group of fields. The numbers are the order to fill them in. */
function Step({ n, title, children, className }: { n: number; title: string; children: ReactNode; className?: string }) {
  return (
    <fieldset className={cn("grid min-w-0 content-start gap-4", className)}>
      <legend className="mb-4 flex items-center gap-2.5 font-heading text-base font-semibold">
        <span className="grid size-6 place-items-center rounded-full bg-primary font-mono text-xs text-primary-foreground tabular-nums" aria-hidden="true">
          {n}
        </span>
        {title}
      </legend>
      {children}
    </fieldset>
  )
}

export function TaskGrader({ hostedAi }: { hostedAi: boolean }) {
  const { subjects, profile } = useShell()
  // The saved choice is read after hydration: the server doesn't know it.
  const mounted = useMounted()
  const [chosen, setChosen] = useState<Marker | null>(null)
  const marker = chosen ?? (mounted ? readMarker(hostedAi) : hostedAi ? "hosted" : "checklist")
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? OTHER)
  const subject = subjects.find((s) => s.id === subjectId)
  const [programme, setProgramme] = useState<"MYP" | "DP">(profile.programme)
  const prog = subject?.programme ?? programme
  const [stage, setStage] = useState<Stage | null>(null)
  const [steps, setSteps] = useState<Stage[]>([])
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<GradeResult | null>(null)
  const [feedback, setFeedback] = useState<MarkInput | null>(null)
  const [gradeNo, setGradeNo] = useState(0)
  /** What was graded, in a line: shown above the result while the form is folded away. */
  const [graded, setGraded] = useState("")
  const [editing, setEditing] = useState(true)
  const [chosenType, setChosenType] = useState<TaskType>("Summative assessment")
  const [otherGroup, setOtherGroup] = useState("")
  const [otherName, setOtherName] = useState("")
  const [ticked, setTicked] = useState<{ rubric: string; ids: string[] }>({ rubric: "", ids: [] })
  const [fileName, setFileName] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [pictures, setPictures] = useState<string[]>([])
  const [pictureNote, setPictureNote] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const pictureRef = useRef<HTMLInputElement>(null)

  // Everything below follows the subject: its group decides the task types, the criteria and the examples.
  const group = (subject ? builtInRubric(subject.programme, subject.subject_group ?? undefined, "Other", subject.name) : builtInRubric(programme, otherGroup || undefined, "Other", otherName)).group
  const taskTypes = taskTypesFor(prog, group)
  const taskType = taskTypes.includes(chosenType) ? chosenType : taskTypes[0]
  const preview = subject
    ? builtInRubric(subject.programme, subject.subject_group ?? undefined, taskType, subject.name)
    : builtInRubric(programme, otherGroup || undefined, taskType, otherName)
  const languageSubject = isLanguageGroup(group)
  // Ticks belong to one set of criteria; a different subject or task type starts again.
  const tickedIds = ticked.rubric === preview.label ? ticked.ids : []
  const busy = stage !== null

  function toggle(id: string) {
    setTicked({ rubric: preview.label, ids: tickedIds.includes(id) ? tickedIds.filter((t) => t !== id) : [...tickedIds, id] })
  }

  function pickFile(file: File | undefined) {
    if (!file || !fileRef.current) return
    const dt = new DataTransfer()
    dt.items.add(file)
    fileRef.current.files = dt.files
    setFileName(file.name)
  }

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault()
    setDragging(false)
    pickFile(e.dataTransfer.files[0])
  }

  function clearFile() {
    if (fileRef.current) fileRef.current.value = ""
    setFileName(null)
  }

  async function addPictures(files: File[]) {
    const images = files.filter((f) => f.type.startsWith("image/"))
    if (!images.length) return
    const room = MAX_PICTURES - pictures.length
    const read = (await Promise.all(images.slice(0, room).map((f) => shrink(f).catch(() => null)))).filter((url) => url !== null)
    setPictures((now) => [...now, ...read].slice(0, MAX_PICTURES))
    setPictureNote(
      images.length > room ? `Up to ${MAX_PICTURES} pictures, so the rest were left out.` : read.length < Math.min(images.length, room) ? "A picture couldn't be opened. Try a PNG or JPEG." : null,
    )
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const images = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"))
    if (!images.length) return
    // A copied picture has no text to paste, so nothing is lost by taking it.
    e.preventDefault()
    void addPictures(images)
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    if (subject) {
      fd.set("programme", subject.programme)
      fd.set("subjectName", subject.name)
      if (subject.subject_group) fd.set("subjectGroup", subject.subject_group)
      fd.set("level", subject.level)
    }
    if (tickedIds.length) fd.set("criteria", tickedIds.join(","))
    setError(null)
    setResult(null)
    try {
      const file = fd.get("file")
      fd.delete("file")
      const hasFile = file instanceof File && file.size > 0
      setSteps([...(hasFile ? (["reading"] as const) : []), ...(String(fd.get("task") ?? "").trim() ? (["matching"] as const) : []), "grading"])
      if (hasFile) {
        setStage("reading")
        const read = await fileText(file)
        const pasted = String(fd.get("text") ?? "")
        if (!read.trim() && !pasted.trim()) {
          throw new UserError("No text found in that file. If it's a scanned PDF, upload a typed version or paste the text.")
        }
        // shortcut: grades the first 200k characters (schema cap); raise both if longer work must be graded.
        fd.set("text", `${read}\n\n${pasted}`.slice(0, MAX_TEXT))
      }
      const task = String(fd.get("task") ?? "")
      const work = String(fd.get("text") ?? "")
      if (!work.trim()) throw new UserError("Add your work: upload a file or paste it in.")
      // Meaning match on this device (small open-source model); without it the grader matches the task's words.
      if (task.trim()) {
        setStage("matching")
        const match = await matchTask(task, work)
        if (match !== null) fd.set("taskMatch", match.toFixed(3))
      }
      setStage("grading")
      const res = await fetch("/api/grader", { method: "POST", body: fd })
      const json = await res.json().catch(() => null)
      if (!res.ok) setError(json?.error ?? "Something went wrong while grading. Try again.")
      else {
        const graded = json as GradeResult
        const programmeSent = String(fd.get("programme")) === "DP" ? "DP" : "MYP"
        const year = Number(fd.get("year")) || 1
        const subjectName = String(fd.get("subjectName") ?? "")
        setResult(graded)
        // What an AI can mark: enough text, and the criteria judged from written work.
        const markable = graded.criteria.flatMap(({ id, name, max, asks }) => (asks ? [{ id, name, max, asks }] : []))
        setFeedback(
          work.trim().split(/\s+/).length >= 20 && markable.length
            ? { programme: programmeSent, year, subjectName, taskType, task, taskImages: pictures.length ? pictures : undefined, sections: criteriaInSections(group, taskType), notes: markingNotes(group), criteria: markable, text: work }
            : null,
        )
        setGraded(`${subjectName}, ${programmeSent} ${year}, ${taskType.toLowerCase()}`)
        setGradeNo((n) => n + 1)
        setEditing(false)
      }
    } catch (err) {
      setError(err instanceof UserError ? err.message : "Couldn't reach the grader. Check your connection and try again.")
    } finally {
      setStage(null)
    }
  }

  const defaultYear = Math.min(Math.max(profile.year_level ?? 1, 1), prog === "DP" ? 2 : 5)
  const rubricExample = preview.criteria
    .slice(0, 2)
    .map((c) => `Criterion ${c.id}: ${c.name} (0–${c.max})`)
    .join("\n")

  return (
    <div className="grid gap-4">
      {/* Folded away once there is a result, never unmounted: the fields and the chosen file stay as they were. */}
      <div hidden={!editing}>
        <Panel title="Grade a task" description="Three steps. Academia never saves your work.">
          <form onSubmit={onSubmit} className="grid gap-x-10 gap-y-8 lg:grid-cols-5" aria-busy={busy}>
            <Step n={1} title="The task" className="lg:col-span-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_8rem_minmax(0,2fr)_minmax(0,2fr)]">
                <div>
                  <label htmlFor="g-subject" className={label}>Subject</label>
                  <NativeSelect id="g-subject" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                    <option value={OTHER}>Another subject…</option>
                  </NativeSelect>
                </div>
                <div>
                  <label htmlFor="g-year" className={label}>Year</label>
                  <NativeSelect id="g-year" name="year" defaultValue={defaultYear} key={prog}>
                    {Array.from({ length: prog === "DP" ? 2 : 5 }, (_, i) => (
                      <option key={i + 1} value={i + 1}>{prog} {i + 1}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div>
                  <label htmlFor="g-type" className={label}>Task type</label>
                  <NativeSelect id="g-type" name="taskType" value={taskType} onChange={(e) => setChosenType(e.target.value as TaskType)}>
                    {taskTypes.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </NativeSelect>
                </div>
                {languageSubject && (
                  <div>
                    <label htmlFor="g-mode" className={label}>Type of writing</label>
                    <NativeSelect id="g-mode" name="mode" defaultValue="" aria-describedby="g-mode-hint">
                      <option value="">Work it out from the writing</option>
                      {Object.entries(WRITING_MODES).map(([value, text]) => (
                        <option key={value} value={value}>{text}</option>
                      ))}
                    </NativeSelect>
                    <p id="g-mode-hint" className={hint}>A story is marked on storytelling, a speech on persuasion.</p>
                  </div>
                )}
              </div>

              {!subject && (
                <div className="grid gap-3 rounded-lg border bg-surface-2/50 p-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label htmlFor="g-programme" className={label}>Programme</label>
                    <NativeSelect
                      id="g-programme"
                      name="programme"
                      value={programme}
                      onChange={(e) => {
                        setProgramme(e.target.value as "MYP" | "DP")
                        setOtherGroup("")
                      }}
                    >
                      <option value="MYP">MYP</option>
                      <option value="DP">DP</option>
                    </NativeSelect>
                  </div>
                  <div>
                    <label htmlFor="g-group" className={label}>Subject group</label>
                    <NativeSelect id="g-group" name="subjectGroup" value={otherGroup} onChange={(e) => setOtherGroup(e.target.value)}>
                      <option value="">Work it out from the name</option>
                      {SUBJECT_GROUPS[programme].map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div>
                    <label htmlFor="g-name" className={label}>Subject name</label>
                    <Input id="g-name" name="subjectName" required maxLength={120} value={otherName} onChange={(e) => setOtherName(e.target.value)} placeholder="e.g. Physics" />
                  </div>
                  {programme === "DP" && (
                    <div>
                      <label htmlFor="g-level" className={label}>Level</label>
                      <NativeSelect id="g-level" name="level">
                        <option value="SL">SL</option>
                        <option value="HL">HL</option>
                      </NativeSelect>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="g-task" className={label}>
                  What your teacher asked <span className="font-normal text-muted-foreground">(optional)</span>
                </label>
                <Textarea id="g-task" name="task" rows={2} maxLength={5_000} aria-describedby="g-task-hint" placeholder={`e.g. ${taskExample(group)}`} onPaste={onPaste} />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {pictures.map((url, i) => (
                    <span key={url.slice(-48)} className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element -- a picture held in memory, never a file on the server */}
                      <img src={url} alt={`Picture ${i + 1} of the task`} className="size-20 rounded-md border object-cover" />
                      <button
                        type="button"
                        onClick={() => {
                          setPictures((now) => now.filter((_, at) => at !== i))
                          setPictureNote(null)
                        }}
                        aria-label={`Remove picture ${i + 1}`}
                        // The visible cross is small; the pseudo-element makes the touch target 44px.
                        className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full border bg-card text-muted-foreground shadow-card before:absolute before:-inset-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <X className="size-3" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                  {pictures.length < MAX_PICTURES && (
                    <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => pictureRef.current?.click()}>
                      <ImagePlus aria-hidden="true" />
                      Add a picture
                    </Button>
                  )}
                  <input
                    ref={pictureRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="sr-only"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(e) => {
                      void addPictures([...(e.target.files ?? [])])
                      e.target.value = ""
                    }}
                  />
                </div>
                <p id="g-task-hint" className={hint} aria-live="polite">
                  {pictureNote ??
                    (pictures.length && marker !== "hosted"
                      ? "Only the AI marker can read pictures. Choose it in step 3, or type the task out."
                      : `Paste the task so the grade checks you answered it. You can also paste or add up to ${MAX_PICTURES} pictures of the task sheet for the AI marker to read.`)}
                </p>
              </div>
            </Step>

            <Step n={2} title="Your work" className="lg:col-span-3">
              <div>
                <span className={label} id="g-file-label">Upload it</span>
                <label
                  htmlFor="g-file"
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDragging(true)
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={onDrop}
                  className={cn(
                    "flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed p-4 text-center text-sm transition-colors hover:bg-muted/60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                    dragging && "border-primary bg-primary/10",
                    fileName && "border-solid",
                  )}
                >
                  <input
                    ref={fileRef}
                    id="g-file"
                    name="file"
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    className="sr-only"
                    aria-labelledby="g-file-label"
                    aria-describedby="g-file-hint"
                    onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
                  />
                  {fileName ? (
                    <span className="flex max-w-full items-center gap-2 font-medium">
                      <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      <span className="[overflow-wrap:anywhere]">{fileName}</span>
                    </span>
                  ) : (
                    <>
                      <Upload className="size-5 text-muted-foreground" aria-hidden="true" />
                      <span>
                        <span className="font-medium text-primary">Choose a file</span> or drag it here
                      </span>
                    </>
                  )}
                  <span id="g-file-hint" className="text-xs text-muted-foreground">
                    PDF, Word or .txt, read on your device, any size
                  </span>
                </label>
                {fileName && (
                  <button type="button" onClick={clearFile} className="mt-1.5 inline-flex min-h-6 items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                    <X className="size-3" aria-hidden="true" />
                    Remove file
                  </button>
                )}
              </div>

              <div>
                <label htmlFor="g-text" className={label}>
                  {fileName ? "Anything to add" : "Or paste it here"}
                </label>
                <Textarea id="g-text" name="text" className="min-h-48" maxLength={200_000} aria-describedby={criteriaInSections(group, taskType) ? "g-text-hint" : undefined} placeholder="Paste your essay, report or answers" />
                {criteriaInSections(group, taskType) && (
                  <p id="g-text-hint" className={hint}>
                    It can go in unfinished: a criterion you haven&apos;t written a section for yet is shown as not started, not marked down.
                  </p>
                )}
              </div>
            </Step>

            <Step n={3} title="What's being marked" className="lg:col-span-2">
              <div role="group" aria-labelledby="g-criteria-label" aria-describedby="g-criteria-hint">
                <p id="g-criteria-label" className={label}>
                  {preview.label}
                </p>
                <div className="grid gap-2">
                  {preview.criteria.map((c) => {
                    const on = tickedIds.includes(c.id)
                    return (
                      <label
                        key={c.id}
                        className={cn(
                          "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-muted/60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                          on && "border-primary bg-primary/10 hover:bg-primary/15",
                        )}
                      >
                        <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(c.id)} />
                        <span
                          className={cn("grid size-6 shrink-0 place-items-center rounded-md border font-mono text-xs font-semibold", on && "border-primary bg-primary text-primary-foreground")}
                          aria-hidden="true"
                        >
                          {on ? <Check className="size-3.5" /> : c.id}
                        </span>
                        <span className="flex-1 leading-snug">
                          <span className="sr-only">Criterion {c.id}: </span>
                          {c.name}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">out of {c.max}</span>
                      </label>
                    )
                  })}
                </div>
                <p id="g-criteria-hint" className={hint} aria-live="polite">
                  {tickedIds.length && tickedIds.length < preview.criteria.length
                    ? `Grading ${[...tickedIds].sort().join(", ")} only, with feedback on just ${tickedIds.length === 1 ? "that one" : "those"}.`
                    : `Grading all ${preview.criteria.length} criteria. Tick only the ones your teacher is marking.`}
                </p>
              </div>

              <details className="group rounded-lg border">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 text-sm font-medium hover:bg-muted/60 [&::-webkit-details-marker]:hidden">
                  Use your teacher&apos;s rubric instead
                  <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                </summary>
                <div className="border-t p-3">
                  <label htmlFor="g-brief" className={label}>Teacher&apos;s rubric</label>
                  <Textarea id="g-brief" name="rubric" rows={4} maxLength={20_000} aria-describedby="g-brief-hint" placeholder={rubricExample} />
                  <p id="g-brief-hint" className={hint}>One criterion per line, with its maximum mark. Leave empty to use the IB criteria above.</p>
                </div>
              </details>

              <MarkerChoice
                value={marker}
                hostedAi={hostedAi}
                onChange={(next) => {
                  writeMarker(next)
                  setChosen(next)
                }}
              />
            </Step>

            <div className="grid gap-3 lg:col-span-5">
              {error && (
                <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {error}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Button type="submit" size="lg" className="h-11 w-full px-6 sm:w-auto" disabled={busy}>
                  {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
                  {stage ? STAGE_TEXT[stage] : "Grade my task"}
                </Button>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Lock className="size-3" aria-hidden="true" />
                  Academia never saves your work.
                </p>
              </div>
              {stage && (
                // Each step is shown half done: how long a step takes isn't known.
                <Progress value={Math.round(((steps.indexOf(stage) + 0.5) / steps.length) * 100)}>
                  <ProgressLabel>{STAGE_TEXT[stage]}</ProgressLabel>
                  <span className="ml-auto text-sm text-muted-foreground tabular-nums">
                    Step {steps.indexOf(stage) + 1} of {steps.length}
                  </span>
                </Progress>
              )}
            </div>
          </form>
        </Panel>
      </div>

      {result && (
        <>
          {!editing && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[var(--radius-card)] border bg-card px-[var(--card-pad)] py-3 shadow-card">
              <p className="text-sm">
                <span className="text-muted-foreground">Graded: </span>
                <span className="font-medium">{graded}</span>
              </p>
              <Button variant="outline" className="h-11 sm:h-9" onClick={() => setEditing(true)}>
                <PencilLine aria-hidden="true" />
                Change it or grade another
              </Button>
            </div>
          )}
          <Evaluation key={`${gradeNo}:${marker}`} result={result} markInput={feedback} marker={marker} />
        </>
      )}
    </div>
  )
}
