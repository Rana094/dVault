import { useEffect, useMemo, useState } from "react";
import { Search, Shield } from "lucide-react";
import { request } from "./api";
import { Dialog, EmptyState, ErrorNotice, SkeletonRows } from "./components";
import { formatBytes, formatShortDate } from "./format";

type User = {
  id: number;
  email: string;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: string;
};

type Page = { content: User[]; totalPages: number };

type Summary = {
  users: number;
  activeUsers: number;
  files: number;
  usedBytes: number;
};

export function Admin({
  actorId,
  searchFilter = "",
  externalSearch = false,
}: {
  actorId: number;
  searchFilter?: string;
  externalSearch?: boolean;
}) {
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Page>();
  const [summary, setSummary] = useState<Summary>();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "SUSPENDED">("ALL");
  const [pendingChange, setPendingChange] = useState<User>();
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setError("");
    setData(undefined);
    try {
      const [users, stats] = await Promise.all([
        request<Page>(`/api/admin/users?page=${page}&size=10`),
        request<Summary>("/api/admin/summary"),
      ]);
      setData(users);
      setSummary(stats);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not load administration.",
      );
    }
  }

  useEffect(() => {
    void load();
  }, [page]);

  async function confirmStatusChange() {
    if (!pendingChange) return;
    const nextStatus =
      pendingChange.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    setBusy(true);
    setError("");
    setStatusMessage("");
    try {
      await request(`/api/admin/users/${pendingChange.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      setStatusMessage(
        `${pendingChange.email} is now ${nextStatus.toLowerCase()}.`,
      );
      setPendingChange(undefined);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update account.");
    } finally {
      setBusy(false);
    }
  }

  const visibleUsers = useMemo(() => {
    const users = data?.content ?? [];
    const term = (externalSearch ? searchFilter : searchFilter || search)
      .trim()
      .toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== "ALL" && u.status !== statusFilter) return false;
      if (!term) return true;
      return u.email.toLowerCase().includes(term);
    });
  }, [data?.content, search, searchFilter, externalSearch, statusFilter]);

  return (
    <section aria-labelledby="admin-title">
      <div className="page-header">
        <div>
          <h1 id="admin-title">Administration</h1>
          <span className="row-subtext">
            Manage user account status and inspect system-wide storage usage.
          </span>
        </div>
      </div>

      {error && <ErrorNotice message={error} retry={() => void load()} />}
      {statusMessage && (
        <div className="status-banner" role="status">
          {statusMessage}
        </div>
      )}

      {summary && (
        <div className="stat-strip" aria-label="System summary">
          <div className="stat-cell">
            <p className="stat-label">Total users</p>
            <p className="stat-value">{summary.users}</p>
          </div>
          <div className="stat-cell">
            <p className="stat-label">Active users</p>
            <p className="stat-value">{summary.activeUsers}</p>
          </div>
          <div className="stat-cell">
            <p className="stat-label">Stored files</p>
            <p className="stat-value">{summary.files}</p>
          </div>
          <div className="stat-cell">
            <p className="stat-label">Storage stored</p>
            <p className="stat-value">{formatBytes(summary.usedBytes)}</p>
            <span className="row-subtext">
              {summary.usedBytes.toLocaleString()} bytes stored
            </span>
          </div>
        </div>
      )}

      <div className="toolbar">
        <div className="toolbar-group">
          {!externalSearch && (
            <div className="search-input-wrap">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                className="search-input"
                aria-label="Filter users by email"
                placeholder="Filter users by email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          )}
        </div>
        <div className="toolbar-group">
          <select
            aria-label="Filter users by status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as "ALL" | "ACTIVE" | "SUSPENDED",
              )
            }
            style={{ width: "auto", minHeight: 34, padding: "4px 10px" }}
          >
            <option value="ALL">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </div>
      </div>

      {!data ? (
        !error && <SkeletonRows count={4} />
      ) : data.content.length === 0 ? (
        <EmptyState
          icon={<Shield size={18} />}
          title="No users found"
          description="User accounts will appear here once registered."
        />
      ) : visibleUsers.length === 0 ? (
        <EmptyState
          icon={<Search size={18} />}
          title="No matching users"
          description="Adjust your search term or status filter."
        />
      ) : (
        <>
          <div className="data-table-wrap">
            <table className="data-table" aria-label="User accounts">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th className="table-actions-cell">Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleUsers.map((user) => {
                  const isSelf = user.id === actorId;
                  return (
                    <tr key={user.id}>
                      <td>
                        <span style={{ fontWeight: 500 }}>{user.email}</span>
                        {isSelf && (
                          <span className="row-subtext">Current account</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`status-dot ${
                            user.status === "ACTIVE" ? "active" : "revoked"
                          }`}
                        >
                          {user.status}
                        </span>
                      </td>
                      <td>{formatShortDate(user.createdAt)}</td>
                      <td className="table-actions-cell">
                        <button
                          type="button"
                          className={`btn btn-sm${
                            user.status === "ACTIVE" ? " btn-danger" : ""
                          }`}
                          disabled={busy || isSelf}
                          onClick={() => setPendingChange(user)}
                        >
                          {user.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="table-footer">
            <span>
              Page {page + 1} of {Math.max(1, data.totalPages)}
            </span>
            <div className="pager">
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy || page === 0}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy || page + 1 >= data.totalPages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}

      <Dialog
        open={!!pendingChange}
        title={
          pendingChange?.status === "ACTIVE"
            ? "Suspend user account?"
            : "Reactivate user account?"
        }
        onClose={() => setPendingChange(undefined)}
      >
        {pendingChange && (
          <div>
            <p style={{ marginTop: 0 }}>
              {pendingChange.status === "ACTIVE"
                ? `Suspend ${pendingChange.email}? They will be blocked from signing in and accessing private workspace endpoints until reactivated.`
                : `Reactivate ${pendingChange.email}? They will regain access to sign in and manage their workspace.`}
            </p>
            <button
              type="button"
              className={`btn ${
                pendingChange.status === "ACTIVE"
                  ? "btn-danger-solid"
                  : "btn-primary"
              }`}
              disabled={busy}
              onClick={() => void confirmStatusChange()}
            >
              {busy
                ? "Updating…"
                : pendingChange.status === "ACTIVE"
                  ? "Confirm suspend"
                  : "Confirm reactivate"}
            </button>
          </div>
        )}
      </Dialog>
    </section>
  );
}
