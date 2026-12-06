import { useEffect, useState } from "react";
import { request } from "./api";
import { ErrorNotice, Loading } from "./components";

type Summary = { clicks: number; downloads: number; pendingEvents: number; files: number; usedBytes: number; shortLinks: number; shares: number };
export function Analytics() {
  const [summary, setSummary] = useState<Summary>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true); setError("");
    try { setSummary(await request<Summary>("/api/analytics")); }
    catch(e) { setError(e instanceof Error ? e.message : "Could not load your activity."); }
    finally { setBusy(false); }
  }
  useEffect(()=>{void load();},[]);
  return <section className="panel analytics" aria-label="Your activity"><h2>Your activity</h2>
    {error ? <ErrorNotice message={error} retry={()=>void load()} /> : !summary ? <Loading>Loading your activity…</Loading> : <>
      <dl className="activity-metrics">
        <div><dt>Stored files</dt><dd>{summary.files}</dd></div><div><dt>Storage used</dt><dd>{summary.usedBytes.toLocaleString()} bytes</dd></div>
        <div><dt>Short links</dt><dd>{summary.shortLinks}</dd></div><div><dt>Shares</dt><dd>{summary.shares}</dd></div>
        <div><dt>Accepted redirects</dt><dd>{summary.clicks}</dd></div><div><dt>Share download attempts</dt><dd>{summary.downloads}</dd></div>
      </dl>
      {summary.clicks===0 && summary.downloads===0 && <p>No recorded activity yet. Share a file or open an active short link to get started.</p>}
      {summary.pendingEvents>0 && <p role="status">{summary.pendingEvents} activity events are waiting to be recorded. Counts will update after recovery.</p>}
      <p>All-time counts for your account. Download attempts include authorized reservations whose transfer failed. Direct vault downloads are excluded.</p>
    </>}
    <button disabled={busy} onClick={()=>void load()}>{busy ? "Refreshing…" : "Refresh activity"}</button>
  </section>;
}
