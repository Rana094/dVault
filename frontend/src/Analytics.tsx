import { useEffect, useState } from "react";
import { BarChart3, RefreshCw } from "lucide-react";
import { request } from "./api";
import { EmptyState, ErrorNotice, SkeletonRows } from "./components";
import { formatBytes } from "./format";

type Summary = {
  clicks: number;
  downloads: number;
  pendingEvents: number;
  files: number;
  usedBytes: number;
  shortLinks: number;
  shares: number;
};

function BarRow({
  label,
  value,
  max,
  muted = false,
}: {
  label: string;
  value: number;
  max: number;
  muted?: boolean;
}) {
  const pct = max > 0 ? Math.max(value > 0 ? 4 : 0, Math.round((value / max) * 100)) : 0;
  return (
    <div className="bar-row">
      <span>{label}</span>
      <div className="bar-track" aria-hidden="true">
        <div
          className={`bar-fill${muted ? " muted" : ""}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="bar-val">{value.toLocaleString()}</span>
    </div>
  );
}

export function Analytics() {
  const [summary, setSummary] = useState<Summary>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    setError("");
    try {
      setSummary(await request<Summary>("/api/analytics"));
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not load your activity.",
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const activityMax = summary
    ? Math.max(summary.clicks, summary.downloads)
    : 0;
  const resourceMax = summary
    ? Math.max(summary.files, summary.shares, summary.shortLinks)
    : 0;

  return (
    <section aria-label="Your activity">
      <div className="page-header">
        <h1>Analytics</h1>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => void load()}
        >
          <RefreshCw size={14} />
          <span>{busy ? "Refreshing…" : "Refresh activity"}</span>
        </button>
      </div>

      {error ? (
        <ErrorNotice message={error} retry={() => void load()} />
      ) : !summary ? (
        <SkeletonRows count={4} />
      ) : (
        <>
          <dl className="stat-strip" aria-label="Activity summary">
            <div className="stat-cell">
              <dt className="stat-label">Stored files</dt>
              <dd className="stat-value">{summary.files}</dd>
            </div>
            <div className="stat-cell">
              <dt className="stat-label">Storage used</dt>
              <dd className="stat-value">{formatBytes(summary.usedBytes)}</dd>
              <span className="row-subtext">
                {summary.usedBytes.toLocaleString()} bytes
              </span>
            </div>
            <div className="stat-cell">
              <dt className="stat-label">Short links</dt>
              <dd className="stat-value">{summary.shortLinks}</dd>
            </div>
            <div className="stat-cell">
              <dt className="stat-label">Shares</dt>
              <dd className="stat-value">{summary.shares}</dd>
            </div>
            <div className="stat-cell">
              <dt className="stat-label">Accepted redirects</dt>
              <dd className="stat-value">{summary.clicks}</dd>
            </div>
            <div className="stat-cell">
              <dt className="stat-label">Share download attempts</dt>
              <dd className="stat-value">{summary.downloads}</dd>
            </div>
          </dl>

          {summary.pendingEvents > 0 && (
            <div className="status-banner" role="status">
              {summary.pendingEvents} activity events are waiting to be
              recorded. Counts will update after recovery.
            </div>
          )}

          {summary.clicks === 0 && summary.downloads === 0 ? (
            <div style={{ marginBottom: 18 }}>
              <EmptyState
                icon={<BarChart3 size={18} />}
                title="No recorded activity yet"
                description="Share a file or open an active short link to start recording real redirects and download attempts."
              />
            </div>
          ) : (
            <div className="chart-section" aria-label="Activity breakdown">
              <h3>Recorded traffic</h3>
              <div className="bar-chart">
                <BarRow
                  label="Accepted redirects"
                  value={summary.clicks}
                  max={activityMax}
                />
                <BarRow
                  label="Share download attempts"
                  value={summary.downloads}
                  max={activityMax}
                  muted
                />
              </div>
            </div>
          )}

          {resourceMax > 0 && (
            <div className="chart-section" aria-label="Workspace resources">
              <h3>Workspace items</h3>
              <div className="bar-chart">
                <BarRow
                  label="Stored files"
                  value={summary.files}
                  max={resourceMax}
                />
                <BarRow
                  label="Shares"
                  value={summary.shares}
                  max={resourceMax}
                  muted
                />
                <BarRow
                  label="Short links"
                  value={summary.shortLinks}
                  max={resourceMax}
                  muted
                />
              </div>
            </div>
          )}

          <p
            style={{
              margin: 0,
              fontSize: 12.5,
              color: "var(--text-muted)",
            }}
          >
            All-time counts for your account. Download attempts include
            authorized reservations whose transfer failed. Direct vault
            downloads are excluded.
          </p>
        </>
      )}
    </section>
  );
}
