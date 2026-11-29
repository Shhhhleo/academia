import { redirect } from "next/navigation"

export default function GoogleCalendarPage() {
  redirect("/calendar?tab=connections#google-calendar")
}
