// Every visitor pulls fresh data; no shared daily sync.
type Kind = "games" | "props" | "trends";
export async function cached<T>(_kind: Kind, _league: string, _day: string, live: () => Promise<T>): Promise<T> {
  return live();
}
