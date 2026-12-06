import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Download,
  FolderOpen,
  Link2,
  Search,
  Share2,
  Upload,
} from "lucide-react";
import { request } from "./api";
import {
  EmptyState,
  ErrorNotice,
  FileTypeIcon,
  SkeletonRows,
} from "./components";
import { formatBytes, formatShortDate } from "./format";
import type { WorkspaceSection } from "./App";
import { downloadFileUrl, type FilePage } from "./vault/api";

type AnalyticsSummary = {
  clicks: number;
  downloads: number;
  pendingEvents: number;
  files: number;
  usedBytes: number;
  shortLinks: number;
  shares: number;
};

export function Overview({
  health,
  onRetryHealth,
  onNavigate,
  searchFilter = "",
}: {
  health: "loading" | "UP" | "error";
  onRetryHealth: () => void;
  onNavigate: (section: WorkspaceSection) => void;
  searchFilter?: string;
}) {
  const [summary, setSummary] = useState<AnalyticsSummary>();
  const [recentFiles, setRecentFiles] = useState<FilePage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [analyticsRes, filesRes] = await Promise.all([
        request<AnalyticsSummary>("/api/analytics"),
        request<FilePage>("/api/files?page=0&size=5"),
      ]);
      setSummary(analyticsRes);
      setRecentFiles(filesRes);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load workspace overview.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const files = recentFiles?.content ?? [];
  const filteredFiles = useMemo(() => {
    const term = searchFilter.trim().toLowerCase();
    if (!term) return files;
    return files.filter(
      (f) =>
        f.originalName.toLowerCase().includes(term) ||
        f.contentType.toLowerCase().includes(term),
    );
  }, [files, searchFilter]);

  return (
    <section aria-labelledby="overview-title">
      <div className="page-header">
        <h1 id="overview-title">Overview</h1>
        <div className="page-header-actions">
          <button
            type="button"
            className="btn"
            onClick={() => onNavigate("Short links")}
          >
            <Link2 size={14} />
            <span>Shorten link</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => onNavigate("Transfers")}
          >
            <Share2 size={14} />
            <span>Create share</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onNavigate("My files")}
          >
            <Upload size={14} />
            <span>Upload file</span>
          </button>
        </div>
      </div>

      {health === "error" && (
        <ErrorNotice
          message="Could not reach the dVault API. Some actions may fail until the connection recovers."
          retry={onRetryHealth}
        />
      )}

      {error && <ErrorNotice message={error} retry={() => void load()} />}

      {loading ? (
        <SkeletonRows count={4} />
      ) : (
        <>
          {summary && (
            <div className="stat-strip" aria-label="Workspace summary">
              <div className="stat-cell">
                <p className="stat-label">Stored files</p>
                <p className="stat-value">{summary.files}</p>
              </div>
              <div className="stat-cell">
                <p className="stat-label">Storage used</p>
                <p className="stat-value">{formatBytes(summary.usedBytes)}</p>
                {recentFiles && recentFiles.quotaBytes > 0 && (
                  <span className="row-subtext">
                    of {formatBytes(recentFiles.quotaBytes)} quota
                  </span>
                )}
              </div>
              <div className="stat-cell">
                <p className="stat-label">Short links</p>
                <p className="stat-value">{summary.shortLinks}</p>
                <span className="row-subtext">
                  {summary.clicks} accepted redirects
                </span>
              </div>
              <div className="stat-cell">
                <p className="stat-label">Shares</p>
                <p className="stat-value">{summary.shares}</p>
                <span className="row-subtext">
                  {summary.downloads} download attempts
                </span>
              </div>
            </div>
          )}

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 10,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
              Recent files
            </h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onNavigate("My files")}
            >
              <span>All files</span>
              <ArrowRight size={13} />
            </button>
          </div>

          {files.length === 0 ? (
            <EmptyState
              icon={<FolderOpen size={18} />}
              title="No files uploaded yet"
              description="Upload your first file to store it privately, organize it into folders, or create a controlled share link."
              action={
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onNavigate("My files")}
                >
                  <Upload size={14} />
                  <span>Go to My files</span>
                </button>
              }
            />
          ) : filteredFiles.length === 0 ? (
            <EmptyState
              icon={<Search size={18} />}
              title="No matching recent files"
              description="Try clearing the search bar or open My files to browse all folders."
            />
          ) : (
            <div className="data-table-wrap">
              <table className="data-table" aria-label="Recent files">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Added</th>
                    <th>Size</th>
                    <th className="table-actions-cell">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFiles.map((file) => (
                    <tr key={file.id}>
                      <td>
                        <div className="row-name-cell">
                          <FileTypeIcon
                            name={file.originalName}
                            contentType={file.contentType}
                          />
                          <div>
                            <span style={{ fontWeight: 500 }}>
                              {file.originalName}
                            </span>
                            <span className="row-subtext">
                              {file.contentType}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>{formatShortDate(file.createdAt)}</td>
                      <td>{formatBytes(file.sizeBytes)}</td>
                      <td className="table-actions-cell">
                        <a
                          href={downloadFileUrl(file.id)}
                          download={file.originalName}
                          className="btn btn-ghost btn-sm"
                        >
                          <Download size={14} />
                          <span>Download</span>
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div
            style={{
              marginTop: 20,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 10,
              fontSize: 12.5,
              color: "var(--text-muted)",
            }}
          >
            <span
              className={`status-dot ${
                health === "UP"
                  ? "active"
                  : health === "error"
                    ? "danger"
                    : ""
              }`}
              role="status"
            >
              {health === "UP"
                ? "Server connected"
                : health === "error"
                  ? "Server unavailable"
                  : "Checking server…"}
            </span>
            {summary && summary.pendingEvents > 0 && (
              <span>
                {summary.pendingEvents} activity events pending recovery
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
