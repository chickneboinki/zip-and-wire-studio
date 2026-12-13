export const todayISO = () => new Date().toISOString().slice(0, 10);
export function nextDays(n: number) {
  const now = Date.now();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(now + i * 86400_000);
    const iso = d.toISOString().slice(0, 10);
    return { id: iso, label: i === 0 ? "Today" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }), sub: d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }) };
  });
}
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
/** Day strip around a center date: `back` days before through `fwd` days after. */
export function dayRange(back: number, fwd: number) {
  const today = todayISO();
  const base = Date.parse(`${today}T12:00:00Z`);
  return Array.from({ length: back + fwd + 1 }, (_, k) => {
    const d = new Date(base + (k - back) * 86400_000);
    const iso = d.toISOString().slice(0, 10);
    return { id: iso, label: iso === today ? "Today" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }), sub: d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }) };
  });
}
