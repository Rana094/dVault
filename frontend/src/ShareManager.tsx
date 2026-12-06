import { useEffect, useState, type FormEvent } from "react";
import { request } from "./api";
import { ErrorNotice, Field, Loading } from "./components";

type Share = { id: number; fileId: number; policy: string; expiresAt: string | null; maxDownloads: number | null; downloadCount: number; revokedAt: string | null; codeEnabled: boolean };
type Page = { content: Share[]; totalPages: number };
export function shareState(share: Share) {
  return share.revokedAt ? "Revoked" : share.expiresAt && Date.parse(share.expiresAt) <= Date.now() ? "Expired" : share.maxDownloads !== null && share.downloadCount >= share.maxDownloads ? "Limit reached" : "Active";
}
export function ShareManager({ revision }: { revision?: number }) {
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<Page>();
  const [selected, setSelected] = useState<Share>();
  const [policy, setPolicy] = useState("PUBLIC");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  async function load() {
    setError("");
    try { setResult(await request<Page>(`/api/shares?page=${page}&size=10`)); }
    catch(e) { setError(e instanceof Error ? e.message : "Could not load shares."); }
  }
  useEffect(() => { setSelected(undefined); void load(); }, [page, revision]);
  async function select(id: number) {
    setBusy(true); setError(""); setConfirm(false);
    try { const share = await request<Share>(`/api/shares/${id}`); setSelected(share); setPolicy(share.policy); }
    catch(e) { setError(e instanceof Error ? e.message : "Could not load share."); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    const data = new FormData(event.currentTarget); setBusy(true); setError("");
    try {
      const expiry = String(data.get("expiry") || "");
      const updated = await request<Share>(`/api/shares/${selected.id}`, { method: "PUT", headers: {"Content-Type":"application/json"}, body: JSON.stringify({fileId:selected.fileId, policy, password:policy === "PASSWORD" ? String(data.get("password") || "") : null, expiresAt:expiry ? new Date(expiry).toISOString() : null, maxDownloads:data.get("limit") ? Number(data.get("limit")) : null, codeEnabled:selected.codeEnabled, revoked:!!selected.revokedAt}) });
      setSelected(updated); await load();
    } catch(e) { setError(e instanceof Error ? e.message : "Could not update share."); }
    finally { setBusy(false); }
  }
  async function revoke() {
    if (!selected) return; setBusy(true); setError("");
    try { setSelected(await request<Share>(`/api/shares/${selected.id}/revoke`, {method:"POST"})); setConfirm(false); await load(); }
    catch(e) { setError(e instanceof Error ? e.message : "Could not revoke share."); }
    finally { setBusy(false); }
  }
  const localTime = (value: string | null) => value ? new Date(Date.parse(value) - new Date(value).getTimezoneOffset()*60000).toISOString().slice(0,16) : "";
  return <section className="panel share-manager"><h2>Your shares</h2>
    <p>Credentials are revealed only at creation. Create a new share if you have lost the link or code.</p>
    {error && <ErrorNotice message={error} retry={()=>void load()} />}
    {!result ? <Loading /> : !result.content.length ? <p>No shares on this page.</p> : <ul>{result.content.map(share=><li key={share.id}><button disabled={busy} onClick={()=>void select(share.id)}>Share #{share.id}</button> — {shareState(share)} · {share.downloadCount} / {share.maxDownloads ?? "Unlimited"} downloads</li>)}</ul>}
    <button disabled={busy || page===0} onClick={()=>setPage(page-1)}>Previous shares</button><button disabled={busy || !result || page+1>=result.totalPages} onClick={()=>setPage(page+1)}>Next shares</button>
    {selected && <section aria-label="Share details"><h3>Share #{selected.id} · {shareState(selected)}</h3><p>File #{selected.fileId} · Code {selected.codeEnabled ? "enabled" : "disabled"}</p>
      <p>Authorized download attempts: {selected.downloadCount}. Failed transfers also use a slot.</p>
      {selected.revokedAt ? <p>This share is permanently revoked.</p> : <>
        <form key={selected.id + ":" + selected.expiresAt} onSubmit={save}>
          <label htmlFor="edit-policy">Share access</label><select id="edit-policy" value={policy} onChange={e=>setPolicy(e.target.value)}><option value="PUBLIC">Anyone with the link</option><option value="PASSWORD">Password required</option><option value="RESTRICTED">Named users with file access</option></select>
          {policy === "PASSWORD" && <><Field id="edit-password" name="password" label="New share password" type="password" autoComplete="new-password" required={selected.policy!=="PASSWORD"} minLength={12} /><p>Leave blank to retain the current password.</p></>}
          {policy === "RESTRICTED" && <p>Manage named-user read grants in My vault. Recipients must sign in.</p>}
          <Field id="edit-expiry" name="expiry" label="Share expiry" type="datetime-local" defaultValue={localTime(selected.expiresAt)} />
          <p>To reactivate an expired share, clear its expiry or choose a future time.</p>
          <Field id="edit-limit" name="limit" label="Download limit" type="number" min={1} step={1} defaultValue={selected.maxDownloads ?? ""} />
          <button disabled={busy} type="submit">Save share</button>
        </form>
        {confirm ? <div role="group" aria-label="Confirm revocation"><p>Revocation is permanent. Existing links and codes will stop working.</p><button disabled={busy} onClick={()=>void revoke()}>Confirm revoke</button><button disabled={busy} onClick={()=>setConfirm(false)}>Cancel</button></div> : <button disabled={busy} onClick={()=>setConfirm(true)}>Revoke share</button>}
      </>}
      <button disabled={busy} onClick={()=>setSelected(undefined)}>Close details</button>
    </section>}
  </section>;
}
