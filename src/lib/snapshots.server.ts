// Daily snapshots: admin pulls once, every visitor reads the saved copy from Lovable Cloud.
type Kind = "games" | "props" | "trends";

async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export async function readSnapshot<T>(kind: Kind, league: string, day: string): Promise<T | null> {
  try {
    const { data } = await (await db()).from("daily_snapshots").select("data").eq("kind", kind).eq("league", league).eq("day", day).maybeSingle();
    return (data?.data as T) ?? null;
  } catch {
    return null;
  }
}

export async function writeSnapshot(kind: Kind, league: string, day: string, value: unknown) {
  const { error } = await (await db())
    .from("daily_snapshots")
    .upsert({ kind, league, day, data: JSON.parse(JSON.stringify(value)), updated_at: new Date().toISOString() });
  if (error) throw new Error("Could not save snapshot");
}

export async function listSnapshots(day: string) {
  const { data } = await (await db()).from("daily_snapshots").select("kind, league, updated_at").eq("day", day);
  return data ?? [];
}

/** Saved copy first; live scrape only when nothing is saved for that day. */
export async function cached<T>(kind: Kind, league: string, day: string, live: () => Promise<T>): Promise<T> {
  const saved = await readSnapshot<T>(kind, league, day);
  return saved ?? live();
}
