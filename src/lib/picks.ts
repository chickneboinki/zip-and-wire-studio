import { useSyncExternalStore } from "react";

export type Pick = { id: string; label: string; detail: string; price: number; book: string; addedAt: string };

const KEY = "edgeline-picks";
const listeners = new Set<() => void>();
let cache: Pick[] | null = null;

function read(): Pick[] {
  if (typeof window === "undefined") return [];
  if (cache) return cache;
  try { cache = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Pick[]; } catch { cache = []; }
  return cache;
}
function write(next: Pick[]) {
  cache = next;
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}
const EMPTY: Pick[] = [];

export function usePicks() {
  const picks = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, read, () => EMPTY);
  return {
    picks,
    has: (id: string) => picks.some((p) => p.id === id),
    toggle: (p: Omit<Pick, "addedAt">) =>
      write(picks.some((x) => x.id === p.id) ? picks.filter((x) => x.id !== p.id) : [...picks, { ...p, addedAt: new Date().toISOString() }]),
    remove: (id: string) => write(picks.filter((x) => x.id !== id)),
    clear: () => write([]),
  };
}
