"use server"

import { z } from "zod"
import { requireUser } from "@/lib/auth/session"

// The first part of the address of each page in the app. Trust boundary: anything else is ignored.
const feature = z.enum(["dashboard", "subjects", "assessments", "calendar", "brief", "study", "todos", "reminders", "grader", "calculator", "goals", "analytics", "integrations", "settings"])

/** Notes that the signed-in student opened a feature today, so features nobody uses can be found. */
export async function recordVisit(input: unknown): Promise<void> {
  const parsed = feature.safeParse(input)
  if (!parsed.success) return
  const { supabase } = await requireUser()
  // One row per student, feature and day: a second visit the same day is refused by the primary key, which is the intent.
  await supabase.from("feature_visits").insert({ feature: parsed.data })
}
