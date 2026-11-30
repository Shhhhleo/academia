/** Stored widget ids in the order they were added, minus anything unknown or repeated. */
export function parseWidgetIds(raw: string, known: string[]): string[] {
  try {
    const value: unknown = JSON.parse(raw || "[]")
    if (!Array.isArray(value)) return []
    return [...new Set(value.filter((id): id is string => typeof id === "string" && known.includes(id)))]
  } catch {
    return []
  }
}
