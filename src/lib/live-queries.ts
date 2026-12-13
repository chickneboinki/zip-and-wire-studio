import { queryOptions } from "@tanstack/react-query";
import { getSportsLive } from "./sports-live.functions";
import type { LeagueId } from "./sports";
export const sportsLiveQuery = (league: LeagueId, day: string) => queryOptions({
  queryKey: ["sports-live", league, day], queryFn: () => getSportsLive({ data: { league, day } }),
  staleTime: 30_000, refetchInterval: 60_000, retry: 1,
});
