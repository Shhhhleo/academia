"use client"

import { useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from "lucide-react"
import { Logo, LogoMark } from "@/components/brand/logo"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { NAV_SECTIONS, SETTINGS_ITEM, type NavItem } from "@/lib/nav"
import { cn } from "@/lib/utils"
import { useShell } from "./shell-context"

const GROUPS_KEY = "academia:nav-groups"
const GROUPS_EVENT = "academia:nav-groups"

// Raw JSON string is the snapshot so useSyncExternalStore sees a stable value.
function readGroups() {
  try {
    return localStorage.getItem(GROUPS_KEY) ?? ""
  } catch {
    return ""
  }
}

function subscribeGroups(cb: () => void) {
  window.addEventListener(GROUPS_EVENT, cb)
  window.addEventListener("storage", cb)
  return () => {
    window.removeEventListener(GROUPS_EVENT, cb)
    window.removeEventListener("storage", cb)
  }
}

function parseGroups(raw: string): Record<string, boolean> {
  try {
    const v = JSON.parse(raw)
    return v && typeof v === "object" ? v : {}
  } catch {
    return {}
  }
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

function NavLink({ item, collapsed, onNavigate }: { item: NavItem; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname()
  const active = isActive(pathname, item.href)
  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none",
        active && "bg-sidebar-accent font-semibold text-sidebar-foreground",
        collapsed && "justify-center px-0",
      )}
    >
      <item.icon
        className={cn("size-4 shrink-0", active ? "text-primary" : "text-sidebar-foreground/60 group-hover:text-sidebar-foreground")}
        aria-hidden="true"
      />
      {collapsed ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
      {active && !collapsed && <span className="ml-auto size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />}
    </Link>
  )
  if (!collapsed) return link
  return (
    <Tooltip>
      <TooltipTrigger render={link} />
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  )
}

function Group({
  label,
  open,
  onToggle,
  tour,
  children,
}: {
  label: string
  open: boolean
  onToggle: () => void
  tour?: string
  children: ReactNode
}) {
  const bodyId = useId()
  // Animate only after a click, so groups restored from storage don't replay opening on every reload.
  const [animate, setAnimate] = useState(false)
  return (
    <div data-tour={tour}>
      <button
        type="button"
        onClick={() => {
          setAnimate(true)
          onToggle()
        }}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex h-8 w-full items-center justify-between rounded-md px-2.5 text-[11px] font-medium tracking-wide text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
      >
        {label}
        <ChevronDown className={cn("size-3.5 transition-transform duration-200", !open && "-rotate-90")} aria-hidden="true" />
      </button>
      <div id={bodyId} className={cn("collapsible", !animate && "transition-none")} data-open={open} inert={!open}>
        <div>{children}</div>
      </div>
    </div>
  )
}

export function SidebarNav({
  collapsed = false,
  onToggle,
  onNavigate,
}: {
  collapsed?: boolean
  onToggle?: () => void
  onNavigate?: () => void
}) {
  const { subjects } = useShell()
  const pathname = usePathname()
  const raw = useSyncExternalStore(subscribeGroups, readGroups, () => "")
  const stored = useMemo(() => parseGroups(raw), [raw])

  // Stored choice wins, except the group holding the current page is always open.
  const isOpen = (label: string, hasActive: boolean) => hasActive || (stored[label] ?? label === "Workspace")
  const toggleGroup = (label: string, open: boolean) => {
    try {
      localStorage.setItem(GROUPS_KEY, JSON.stringify({ ...stored, [label]: !open }))
    } catch {}
    window.dispatchEvent(new Event(GROUPS_EVENT))
  }

  const subjectsOpen = isOpen("Subjects", subjects.some((s) => pathname === `/subjects/${s.id}`))

  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex h-14 items-center gap-2 px-3", collapsed && "justify-center px-0")}>
        <Link
          href="/dashboard"
          onClick={onNavigate}
          className="rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          aria-label="Academia dashboard"
        >
          {collapsed ? <LogoMark /> : <Logo />}
        </Link>
        {onToggle && !collapsed && (
          <button
            type="button"
            onClick={onToggle}
            className="ml-auto grid size-8 place-items-center rounded-md text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <nav aria-label="Main" className={cn("flex-1 overflow-y-auto px-2 pb-4", collapsed ? "space-y-2" : "space-y-1")}>
        {NAV_SECTIONS.map((section, i) => {
          const list = (
            <ul className="space-y-0.5 pb-1">
              {section.items.map((item) => (
                <li key={item.href}>
                  <NavLink item={item} collapsed={collapsed} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          )
          const tour = `nav-${section.label.toLowerCase()}`
          if (collapsed) {
            return (
              <div key={section.label} data-tour={tour} className={cn(i > 0 && "border-t border-sidebar-border pt-2")}>
                {list}
              </div>
            )
          }
          const hasActive = section.items.some((item) => isActive(pathname, item.href))
          const open = isOpen(section.label, hasActive)
          return (
            <Group key={section.label} label={section.label} open={open} onToggle={() => toggleGroup(section.label, open)} tour={tour}>
              {list}
            </Group>
          )
        })}

        {!collapsed && subjects.length > 0 && (
          <Group label="Subjects" open={subjectsOpen} onToggle={() => toggleGroup("Subjects", subjectsOpen)}>
            <ul className="space-y-0.5 pb-1">
              {subjects.map((s) => {
                const href = `/subjects/${s.id}`
                const active = pathname === href
                return (
                  <li key={s.id}>
                    <Link
                      href={href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none",
                        active && "bg-sidebar-accent font-semibold text-sidebar-foreground",
                      )}
                    >
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden="true" />
                      <span className="flex-1 truncate">{s.name}</span>
                      <span className="font-mono text-xs tabular text-sidebar-foreground/60">{s.effectiveGrade ?? "–"}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </Group>
        )}
      </nav>

      <div className="space-y-0.5 border-t border-sidebar-border p-2">
        <NavLink item={SETTINGS_ITEM} collapsed={collapsed} onNavigate={onNavigate} />
        {onToggle && collapsed && (
          <button
            type="button"
            onClick={onToggle}
            className="flex h-9 w-full items-center justify-center rounded-lg text-sidebar-foreground/60 hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  )
}
