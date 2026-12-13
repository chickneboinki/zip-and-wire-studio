// Pure eligibility rules shared by the builder and tests.
export function playerKey(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}
export function unavailablePlayer(status: string): boolean {
  return /\b(out|injured reserve|ir|suspended|inactive|doubtful)\b/i.test(status);
}
export function weatherSummary(indoor: boolean | undefined, forecast?: { rain: number | null; wind: number | null; temp: number | null }): string {
  if (indoor === true) return "Indoor venue: outdoor weather does not apply (verify roof status if retractable).";
  if (!forecast) return `${indoor === false ? "Outdoor venue; " : "Venue type unknown; "}game-time weather unavailable.`;
  return `Game-time forecast: rain ${forecast.rain ?? "unknown"}%, wind ${forecast.wind ?? "unknown"} mph, temperature ${forecast.temp ?? "unknown"} F.`;
}
