import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, request } from "./api";
import { currentSession, login, logout, register, type SessionUser } from "./auth";
import { ErrorNotice, Field, Loading } from "./components";

export function AccountGate({ children }: { children: (user: SessionUser) => ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>();
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function restore() {
    setError(""); setUser(undefined);
    try { setUser(await currentSession()); }
    catch (e) {
      setUser(null);
      if (!(e instanceof ApiError && e.status === 401)) setError("Could not restore your session. Please retry.");
    }
  }
  useEffect(() => {
    void restore();
    function expired() { setUser(null); setMessage("Your session ended. Please sign in again."); }
    window.addEventListener("dvault:session-ended", expired);
    return () => window.removeEventListener("dvault:session-ended", expired);
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; setBusy(true); setError(""); setMessage("");
    const data = new FormData(event.currentTarget);
    const credentials = { email: String(data.get("email")), password: String(data.get("password")) };
    try {
      if (mode === "register") {
        await register(credentials); setMode("login");
        setMessage("Account created. Sign in to continue.");
        form.reset();
      } else setUser(await login(credentials));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not complete your request."); }
    finally { setBusy(false); }
  }
  async function signOut() {
    setBusy(true); setError("");
    try { await logout(); setUser(null); setMessage("You have signed out."); }
    catch { setError("Could not finish signing out. Please retry."); }
    finally { setBusy(false); }
  }
  if (user === undefined) return <Loading>Checking your session…</Loading>;
  if (!user) return <section className="panel account-panel">
    <a href="/s">Open a shared file</a>
    <h1>{mode === "login" ? "Sign in to dVault" : "Create your account"}</h1>
    {message && <p role="status">{message}</p>}
    {error && <ErrorNotice message={error} retry={() => void restore()} />}
    <form onSubmit={submit}>
      <Field id="account-email" name="email" label="Email" type="email" autoComplete="username" required maxLength={254} />
      <Field id="account-password" name="password" label="Password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "register" ? 12 : undefined} />
      {mode === "register" && <p>Use at least 12 characters, up to 72 UTF-8 bytes.</p>}
      <button disabled={busy} type="submit">{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
    </form>
    <button disabled={busy} onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>{mode === "login" ? "Create an account" : "Back to sign in"}</button>
  </section>;
  return <><div className="account-bar"><span>{user.email}</span><button disabled={busy} onClick={() => void signOut()}>Sign out</button></div>
    {error && <ErrorNotice message={error} />}{children(user)}</>;
}

export function Profile() {
  const [profile, setProfile] = useState<SessionUser>();
  const [error, setError] = useState("");
  async function load() {
    setError("");
    try { setProfile(await request<SessionUser>("/api/users/me")); }
    catch { setError("Could not load your profile."); }
  }
  useEffect(() => { void load(); }, []);
  return <section className="panel"><h2>Your profile</h2>{error ? <ErrorNotice message={error} retry={() => void load()} /> : profile ? <dl><dt>Email</dt><dd>{profile.email}</dd><dt>Roles</dt><dd>{profile.roles.join(", ")}</dd></dl> : <Loading />}</section>;
}
