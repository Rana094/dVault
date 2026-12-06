import { useEffect, useState } from "react";
import { request } from "./api";
import { ErrorNotice, Loading } from "./components";
type User = { id: number; email: string; status: "ACTIVE" | "SUSPENDED"; createdAt: string };
type Page = { content: User[]; totalPages: number };
type Summary = { users: number; activeUsers: number; files: number; usedBytes: number };
export function Admin({ actorId }: { actorId: number }) {
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Page>();
  const [summary, setSummary] = useState<Summary>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setError(""); setData(undefined);
    try { const [users, stats] = await Promise.all([request<Page>(`/api/admin/users?page=${page}&size=10`), request<Summary>("/api/admin/summary")]); setData(users); setSummary(stats); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load administration."); }
  }
  useEffect(() => { void load(); }, [page]);
  async function change(user: User) {
    if (!window.confirm(`${user.status === "ACTIVE" ? "Suspend" : "Reactivate"} ${user.email}?`)) return;
    setBusy(true); setError("");
    try { await request(`/api/admin/users/${user.id}/status`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" }) }); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not update account."); }
    finally { setBusy(false); }
  }
  return <section className="panel"><h2>Administration</h2>
    {error && <ErrorNotice message={error} retry={() => void load()} />}
    {summary && <p>{summary.users} users · {summary.activeUsers} active · {summary.files} files · {summary.usedBytes.toLocaleString()} bytes stored</p>}
    {!data ? !error && <Loading /> : <><ul>{data.content.map(user => <li key={user.id}><strong>{user.email}</strong> — {user.status} <button disabled={busy || user.id === actorId} onClick={() => void change(user)}>{user.status === "ACTIVE" ? "Suspend" : "Reactivate"}</button></li>)}</ul>
    {!data.content.length && <p>No users found.</p>}
    <button disabled={busy || page === 0} onClick={() => setPage(page - 1)}>Previous</button><span> Page {page + 1} </span><button disabled={busy || page + 1 >= data.totalPages} onClick={() => setPage(page + 1)}>Next</button></>}
  </section>;
}
