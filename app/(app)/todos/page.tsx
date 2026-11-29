import type { Metadata } from "next"
import { PageHeader } from "@/components/app/page-header"
import { TodoBoard } from "@/components/planner/todo-board"
import { getTodos, getWorkspace } from "@/lib/data/queries"
import { localDay } from "@/lib/study/streak"

export const metadata: Metadata = { title: "To-do" }

export default async function TodosPage() {
  const [ws, todos] = await Promise.all([getWorkspace(), getTodos()])
  return (
    <>
      <PageHeader title="To-do" description="Homework, revision and forms to hand in, sorted by when they are due. Tasks with a due date also show up in your Daily Brief." />
      <TodoBoard todos={todos} today={localDay(new Date(), ws.profile.timezone)} />
    </>
  )
}
