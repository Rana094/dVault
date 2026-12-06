import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Check, LogOut, ShieldCheck } from "lucide-react";
import { ApiError, request } from "./api";
import { currentSession, login, logout, register, type SessionUser } from "./auth";
import { BrandMark, ErrorNotice, Field, Loading } from "./components";
import { LandingPage } from "./LandingPage";

export function AccountGate({
  children,
  showLanding = false,
}: {
  children: (user: SessionUser, signOut: () => Promise<void>) => ReactNode;
  showLanding?: boolean;
}) {
  const [user, setUser] = useState<SessionUser | null>();
  const [error, setError] = useState("");
  const [view, setView] = useState<"landing" | "auth">(showLanding ? "landing" : "auth");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [passwordValue, setPasswordValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function restore() {
    setError("");
    setUser(undefined);
    try {
      setUser(await currentSession());
    } catch (e) {
      setUser(null);
      if (!(e instanceof ApiError && e.status === 401)) {
        setError("Could not restore your session. Please retry.");
        setView("auth");
      }
    }
  }

  useEffect(() => {
    void restore();
    function expired() {
      setUser(null);
      setView("auth");
      setMode("login");
      setMessage("Your session ended. Please sign in again.");
    }
    window.addEventListener("dvault:session-ended", expired);
    return () => window.removeEventListener("dvault:session-ended", expired);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    setMessage("");
    const data = new FormData(form);
    const credentials = {
      email: String(data.get("email")),
      password: String(data.get("password")),
    };
    try {
      if (mode === "register") {
        await register(credentials);
        setMode("login");
        setPasswordValue("");
        setMessage("Account created. Sign in to continue.");
        form.reset();
      } else {
        setUser(await login(credentials));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not complete your request.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await logout();
      setUser(null);
      setView(showLanding ? "landing" : "auth");
      setMode("login");
      setMessage("You have signed out.");
    } catch {
      setError("Could not finish signing out. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  if (user === undefined) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <BrandMark />
          <Loading>Checking your session…</Loading>
        </div>
      </div>
    );
  }

  if (!user) {
    if (showLanding && view === "landing") {
      return (
        <LandingPage
          onSignIn={(notice) => {
            setMode("login");
            setError("");
            setMessage(notice ?? "");
            setView("auth");
          }}
          onGetStarted={(notice) => {
            setMode("register");
            setError("");
            setMessage(notice ?? "");
            setView("auth");
          }}
        />
      );
    }

    return (
      <div className="auth-page">
        <section className="auth-card">
          <div className="auth-card-top">
            <BrandMark />
            {showLanding ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setView("landing");
                  setPasswordValue("");
                  setError("");
                }}
              >
                <ArrowLeft size={14} />
                <span>Home</span>
              </button>
            ) : (
              <a href="/s" style={{ fontSize: 13 }}>
                Open a shared file
              </a>
            )}
          </div>

          <h1>{mode === "login" ? "Sign in to dVault" : "Create your account"}</h1>
          <p className="auth-subtitle">
            {mode === "login"
              ? "Enter your email and password to access your private workspace."
              : "Create a private workspace for your files, shares, and short links."}
          </p>

          {message && (
            <p role="status" className="status-banner">
              {message}
            </p>
          )}
          {error && <ErrorNotice message={error} retry={() => void restore()} />}

          <form onSubmit={submit}>
            <Field
              id="account-email"
              name="email"
              label="Email"
              type="email"
              placeholder="you@example.com"
              autoComplete="username"
              required
              maxLength={254}
            />
            <Field
              id="account-password"
              name="password"
              label="Password"
              type="password"
              passwordToggle
              placeholder={
                mode === "register"
                  ? "At least 12 characters"
                  : "Enter your password"
              }
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={passwordValue}
              onChange={(e) => setPasswordValue(e.target.value)}
              required
              minLength={mode === "register" ? 12 : undefined}
            />
            {mode === "register" && (
              <p
                className={`auth-password-hint${passwordValue.length >= 12 ? " valid" : ""}`}
              >
                {passwordValue.length >= 12 && (
                  <Check size={13} aria-hidden="true" />
                )}
                <span>Use at least 12 characters</span>
              </p>
            )}
            <button
              disabled={busy}
              type="submit"
              className="btn btn-primary btn-full"
              style={{ marginTop: 4 }}
            >
              {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>

          <div className="auth-switch">
            <span>{mode === "login" ? "New to dVault?" : "Already have an account?"}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setPasswordValue("");
                setError("");
                setMessage("");
              }}
            >
              {mode === "login" ? "Create an account" : "Back to sign in"}
            </button>
          </div>
          {showLanding && (
            <div style={{ marginTop: 12, textAlign: "center", fontSize: 12.5 }}>
              <a href="/s">Have a share link or code? Open a shared file</a>
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <>
      {!showLanding && (
        <div className="topbar">
          <BrandMark />
          <div className="topbar-right">
            <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>{user.email}</span>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void signOut()}>
              <LogOut size={14} />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}
      {error && <ErrorNotice message={error} />}
      {children(user, signOut)}
    </>
  );
}

export function Profile({ onSignOut }: { onSignOut?: () => Promise<void> }) {
  const [profile, setProfile] = useState<SessionUser>();
  const [error, setError] = useState("");

  async function load() {
    setError("");
    try {
      setProfile(await request<SessionUser>("/api/users/me"));
    } catch {
      setError("Could not load your profile.");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <section>
      <div className="page-header">
        <h1>Settings</h1>
      </div>
      <div className="surface" style={{ maxWidth: 640 }}>
        <h2 style={{ margin: "0 0 14px", fontSize: 16 }}>Account &amp; session</h2>
        {error ? (
          <ErrorNotice message={error} retry={() => void load()} />
        ) : profile ? (
          <>
            <dl style={{ display: "grid", gap: 14, margin: "0 0 20px" }}>
              <div style={{ borderBottom: "1px solid var(--border)", paddingBottom: 12 }}>
                <dt style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>Email</dt>
                <dd style={{ margin: 0, fontWeight: 500 }}>{profile.email}</dd>
              </div>
              <div style={{ borderBottom: "1px solid var(--border)", paddingBottom: 12 }}>
                <dt style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>Roles</dt>
                <dd style={{ margin: 0, fontWeight: 500 }}>{profile.roles.join(", ")}</dd>
              </div>
              <div>
                <dt style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>Session security</dt>
                <dd style={{ margin: 0, display: "flex", alignItems: "center", gap: 6, color: "var(--text-secondary)" }}>
                  <ShieldCheck size={15} color="var(--success)" />
                  <span>HttpOnly server session cookie with CSRF protection. Idle timeout: 30 minutes.</span>
                </dd>
              </div>
            </dl>
            {onSignOut && (
              <button type="button" className="btn btn-danger" onClick={() => void onSignOut()}>
                <LogOut size={14} />
                <span>Sign out</span>
              </button>
            )}
          </>
        ) : (
          <Loading>Loading your profile…</Loading>
        )}
      </div>
    </section>
  );
}
