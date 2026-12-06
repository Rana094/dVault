import { useState, type FormEvent } from "react";
import { AccountGate } from "./Account";
import { ApiError, getCsrfHeader, request } from "./api";
import { ErrorNotice, Field } from "./components";

type Preview = { filename: string; sizeBytes: number; policy: string; expiresAt: string | null };
export function recipientCredential(value: string) {
  const trimmed = value.trim();
  if (/^[0-9a-f]{64}$/.test(trimmed)) return {token:trimmed};
  if (/^[0-9a-f]{20}$/i.test(trimmed)) return {code:trimmed.toUpperCase()};
  try {
    const url = new URL(trimmed);
    if (url.origin === window.location.origin && url.pathname === "/s" && /^[0-9a-f]{64}$/.test(url.hash.slice(1))) return {token:url.hash.slice(1)};
  } catch { /* Show the same validation message for malformed input. */ }
  throw new Error("Enter a valid share link, token or 20-character code.");
}
function failure(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Access denied. Check the password, or sign in to an account with a read grant for this file.";
    if (error.status === 410) return error.details?.code === "SHARE_EXPIRED" ? "This share has expired. Ask the owner for a new link." : "This share was revoked or its download limit has been reached.";
    if (error.status === 429) return "Too many attempts. Wait one minute before trying again.";
    if (error.status === 404) return "Share not found. Check the link or code.";
    if (error.status === 503) return "The file is temporarily unavailable. Ask the owner before retrying: a failed transfer can still use a download slot.";
  }
  return error instanceof Error ? error.message : "Could not open the share.";
}
export function RecipientShare() {
  const [value, setValue] = useState(() => window.location.hash.slice(1));
  const [password, setPassword] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [message, setMessage] = useState("");
  async function redeem(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setPreview(undefined); setMessage("");
    try { setPreview(await request<Preview>("/api/public/shares/redeem", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...recipientCredential(value),password:password || null})})); }
    catch(e) { setError(failure(e)); }
    finally { setBusy(false); }
  }
  async function download() {
    if (!preview) return; setBusy(true); setError(""); setMessage("");
    try {
      const csrf = await getCsrfHeader();
      const response = await fetch("/api/public/shares/download", {method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json",[csrf.headerName]:csrf.token},body:JSON.stringify({...recipientCredential(value),password:password || null})});
      if (!response.ok) { const detail = await response.json().catch(()=>undefined); throw new ApiError(response.status,detail?.message ?? "Download failed.",detail); }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob); const anchor = document.createElement("a");
      anchor.href=url; anchor.download=preview.filename; document.body.append(anchor); anchor.click(); anchor.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      setMessage("Download received. Check your browser downloads."); setPreview(undefined); setPassword("");
    } catch(e) { setPreview(undefined); setError(failure(e)); }
    finally { setBusy(false); }
  }
  return <main className="account-panel"><a href="/">My workspace</a><h1>Open a shared file</h1>
    <p>Public and password shares work without an account. Restricted shares require sign-in and a read grant from the owner.</p>
    {signIn ? <><AccountGate>{()=> <button onClick={()=>setSignIn(false)}>Continue to share</button>}</AccountGate><button onClick={()=>setSignIn(false)}>Back to share</button></> : <>
      {error && <ErrorNotice message={error} />}{message && <p role="status">{message}</p>}
      <form onSubmit={redeem}>
        <Field id="recipient-code" label="Share link or code" value={value} onChange={e=>{setValue(e.target.value);setPreview(undefined);}} required autoComplete="off" />
        <Field id="recipient-password" label="Share password (if required)" type="password" value={password} onChange={e=>{setPassword(e.target.value);setPreview(undefined);}} autoComplete="off" />
        <button disabled={busy} type="submit">{busy ? "Please wait…" : "Open share"}</button>
      </form>
      <button disabled={busy} onClick={()=>{setPreview(undefined);setSignIn(true);}}>Sign in for restricted access</button>
      {preview && <section aria-label="Shared file"><h2>{preview.filename}</h2><p>{preview.sizeBytes} bytes · {preview.policy}</p><p>{preview.expiresAt ? `Expires ${new Date(preview.expiresAt).toLocaleString()}` : "No expiry set"}</p><p>Access is checked again at download. Failed transfers also consume a download slot.</p><button disabled={busy} onClick={()=>void download()}>Download file</button></section>}
    </>}
  </main>;
}
