/** Remounts on every navigation, so each page settles in instead of snapping. */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="anim-in">{children}</div>
}
