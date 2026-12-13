import { useState } from "react";
import type { ParlayResult } from "@/lib/parlay.server";
import { downloadParlay, parlayLink } from "@/lib/parlay-share";

export function ParlayShareActions({ result }: { result: ParlayResult }) {
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  return <div className="mt-3 space-y-2 border-t pt-3">
    <div className="flex flex-wrap gap-2">
      <button disabled={busy} className="rounded-lg border px-3 py-2 text-xs font-bold" onClick={async () => { setBusy(true); try { await downloadParlay(result); setMessage("Image downloaded."); } catch { setMessage("Couldn't download the image. Please try again."); } finally { setBusy(false); } }}>Download image</button>
      <button className="rounded-lg border px-3 py-2 text-xs font-bold" onClick={async () => { try { const url = parlayLink(result, window.location.hostname === "localhost" ? window.location.origin : "https://edgeline-sports-pulse.lovable.app"); setLink(url); await navigator.clipboard.writeText(url); setMessage("Parlay link copied."); } catch { setMessage("Select and copy the link below."); } }}>Copy parlay link</button>
    </div>
    {link && <input aria-label="Parlay share link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-md border bg-background px-2 py-1 text-xs" />}
    {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
    <p className="text-xs text-muted-foreground">Anyone with the link can view this snapshot. Not a placed wager.</p>
  </div>;
}
