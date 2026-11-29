import { redirect } from "next/navigation"

export default function ManageBacPage() {
  redirect("/calendar?tab=connections#managebac")
}
