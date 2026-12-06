import { useEffect, useState, type FormEvent } from "react";
import { request } from "./api";
import { ShareManager } from "./ShareManager";
import { ErrorNotice, Field, Loading } from "./components";
type File = { id: number; originalName: string };
type Created = { share: { id: number; policy: string }; token: string; code: string | null };
export function Shares() {
  const [files, setFiles] = useState<File[]>([]);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [policy, setPolicy] = useState("PUBLIC");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created>();
  async function load() {
    setLoading(true); setError("");
    try { const result=await request<{content:File[];totalPages:number}>(`/api/files?page=${page}&size=50`); setFiles(result.content); setPages(result.totalPages); }
    catch(e) { setError(e instanceof Error ? e.message : "Could not load files."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [page]);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form=event.currentTarget; const data=new FormData(form);
    setBusy(true); setError(""); setCreated(undefined);
    try {
      const expiry=String(data.get("expiresAt") || "");
      setCreated(await request<Created>("/api/shares", {method:"POST", headers:{"Content-Type":"application/json"},body:JSON.stringify({fileId:Number(data.get("fileId")),policy,password:policy==="PASSWORD"?String(data.get("password")):null,expiresAt:expiry?new Date(expiry).toISOString():null,maxDownloads:data.get("maxDownloads")?Number(data.get("maxDownloads")):null,codeEnabled:data.get("codeEnabled")==="on",revoked:false})}));
      form.reset(); setPolicy("PUBLIC");
    } catch(e) { setError(e instanceof Error ? e.message : "Could not create share."); }
    finally { setBusy(false); }
  }
  return <><section className="panel"><h2>Create a share</h2>
    {error && <ErrorNotice message={error} />}
    {loading ? <Loading /> : !files.length ? <p>Upload a file in My vault to create a share.</p> : <form onSubmit={submit}>
      <label htmlFor="share-file">File</label><select name="fileId" id="share-file" required>{files.map(file=><option key={file.id} value={file.id}>{file.originalName}</option>)}</select>
      <label htmlFor="share-policy">Access</label><select id="share-policy" value={policy} onChange={event=>setPolicy(event.target.value)}><option value="PUBLIC">Anyone with the link</option><option value="PASSWORD">Password required</option><option value="RESTRICTED">Named users with file access</option></select>
      {policy==="PASSWORD" && <Field id="share-password" label="Share password" name="password" type="password" required minLength={12} autoComplete="new-password" />}
      {policy==="RESTRICTED" && <p>Recipients must sign in and have a read grant for this file.</p>}
      <Field id="share-expiry" label="Expires at (optional)" name="expiresAt" type="datetime-local" />
      <Field id="share-limit" label="Maximum downloads (optional)" name="maxDownloads" type="number" min={1} step={1} />
      <label><input name="codeEnabled" type="checkbox" />Also generate a share code</label>
      <button disabled={busy} type="submit">{busy?"Creating…":"Create share"}</button>
    </form>}
    {error && !files.length && <button onClick={()=>void load()}>Retry loading files</button>}
    <div><button disabled={busy || page===0} onClick={()=>setPage(page-1)}>Previous files</button><button disabled={busy || page+1>=pages} onClick={()=>setPage(page+1)}>Next files</button></div>
    {created && <section aria-label="Share credentials"><h3>Share created</h3><p>Save these now. They are shown only once.</p><dl><dt>Token</dt><dd style={{overflowWrap:"anywhere"}}>{created.token}</dd>{created.code && <><dt>Code</dt><dd>{created.code}</dd></>}</dl><p><a href={`${window.location.origin}/s#${created.token}`}>Open recipient link</a></p><p style={{overflowWrap:"anywhere"}}>{`${window.location.origin}/s#${created.token}`}</p><button onClick={()=>setCreated(undefined)}>Hide credentials</button></section>}
  </section><ShareManager revision={created?.share.id} /></>;
}
