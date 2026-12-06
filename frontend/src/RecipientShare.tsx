import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Download, Lock } from "lucide-react";
import { AccountGate } from "./Account";
import { ApiError, getCsrfHeader, request } from "./api";
import { BrandMark, ErrorNotice, Field, FileTypeIcon } from "./components";
import { formatBytes } from "./format";

type Preview = {
  filename: string;
  sizeBytes: number;
  policy: string;
  expiresAt: string | null;
};

export function recipientCredential(value: string) {
  const trimmed = value.trim();
  if (/^[0-9a-f]{64}$/.test(trimmed)) return { token: trimmed };
  if (/^[0-9a-f]{20}$/i.test(trimmed)) return { code: trimmed.toUpperCase() };
  try {
    const url = new URL(trimmed);
    if (
      url.origin === window.location.origin &&
      url.pathname === "/s" &&
      /^[0-9a-f]{64}$/.test(url.hash.slice(1))
    ) {
      return { token: url.hash.slice(1) };
    }
  } catch {
    /* Show the same validation message for malformed input. */
  }
  throw new Error("Enter a valid share link, token or 20-character code.");
}

function failure(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 403)
      return "Access denied. Check the password, or sign in to an account with a read grant for this file.";
    if (error.status === 410)
      return error.details?.code === "SHARE_EXPIRED"
        ? "This share has expired. Ask the owner for a new link."
        : "This share was revoked or its download limit has been reached.";
    if (error.status === 429)
      return "Too many attempts. Wait one minute before trying again.";
    if (error.status === 404)
      return "Share not found. Check the link or code.";
    if (error.status === 503)
      return "The file is temporarily unavailable. Ask the owner before retrying: a failed transfer can still use a download slot.";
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
  const [savedBlob, setSavedBlob] = useState<{
    url: string;
    filename: string;
    sizeBytes: number;
  }>();
  const revokeTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (revokeTimer.current) window.clearTimeout(revokeTimer.current);
      if (savedBlob) URL.revokeObjectURL(savedBlob.url);
    };
  }, [savedBlob]);

  async function redeem(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setPreview(undefined);
    setMessage("");
    try {
      setPreview(
        await request<Preview>("/api/public/shares/redeem", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...recipientCredential(value),
            password: password || null,
          }),
        }),
      );
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    if (!preview) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const csrf = await getCsrfHeader();
      const response = await fetch("/api/public/shares/download", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-Dvault-Transfer": "fetch",
          [csrf.headerName]: csrf.token,
        },
        body: JSON.stringify({
          ...recipientCredential(value),
          password: password || null,
        }),
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => undefined);
        throw new ApiError(
          response.status,
          detail?.message ?? "Download failed.",
          detail,
        );
      }
      const buffer = await response.arrayBuffer();
      const blob = new Blob([buffer], { type: "application/octet-stream" });
      if (preview.sizeBytes > 0 && blob.size === 0) {
        throw new Error(
          "The browser received an empty download response. If a browser download manager extension is enabled, pause it for this site and try again.",
        );
      }
      if (revokeTimer.current) window.clearTimeout(revokeTimer.current);
      if (savedBlob) URL.revokeObjectURL(savedBlob.url);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = preview.filename;
      anchor.rel = "noopener";
      document.body.append(anchor);
      anchor.click();
      window.setTimeout(() => anchor.remove(), 0);
      setSavedBlob({ url, filename: preview.filename, sizeBytes: blob.size });
      revokeTimer.current = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        setSavedBlob((current) => (current?.url === url ? undefined : current));
      }, 300_000);
      setMessage(
        `Download received (${formatBytes(blob.size)}). Check your browser downloads.`,
      );
      setPreview(undefined);
      setPassword("");
    } catch (e) {
      setPreview(undefined);
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  }

  if (signIn) {
    return (
      <div className="auth-page">
        <AccountGate>
          {() => (
            <main className="auth-card" style={{ width: "min(92vw, 460px)" }}>
              <BrandMark />
              <h1>Signed in</h1>
              <p className="auth-subtitle">
                You can now return to open the restricted share.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-full"
                onClick={() => setSignIn(false)}
              >
                Continue to share
              </button>
            </main>
          )}
        </AccountGate>
        <div style={{ textAlign: "center", paddingBottom: 32 }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setSignIn(false)}
          >
            <ArrowLeft size={14} />
            <span>Back to share</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <a href="/" className="brand-mark">
            <BrandMark />
          </a>
          <a href="/" className="btn btn-sm">
            My workspace
          </a>
        </div>
      </header>

      <main className="auth-card" style={{ width: "min(92vw, 480px)" }}>
        <h1 style={{ marginTop: 0 }}>Open a shared file</h1>
        <p className="auth-subtitle">
          Public and password shares work without an account. Restricted shares
          require sign-in and a read grant from the owner.
        </p>

        {error && <ErrorNotice message={error} />}
        {message && (
          <div
            className="status-banner"
            role="status"
            style={{ justifyContent: "space-between", flexWrap: "wrap" }}
          >
            <span>{message}</span>
            {savedBlob && (
              <a
                href={savedBlob.url}
                download={savedBlob.filename}
                className="btn btn-sm"
              >
                Save again
              </a>
            )}
          </div>
        )}

        <form onSubmit={(e) => void redeem(e)}>
          <Field
            id="recipient-code"
            label="Share link or code"
            placeholder="Paste share link, token, or 20-character code"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setPreview(undefined);
            }}
            required
            autoComplete="off"
          />
          <Field
            id="recipient-password"
            label="Share password (if required)"
            type="password"
            passwordToggle
            placeholder="Optional unless password-protected"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setPreview(undefined);
            }}
            autoComplete="off"
          />
          <button
            type="submit"
            className="btn btn-primary btn-full"
            disabled={busy}
          >
            {busy ? "Checking access…" : "Open share"}
          </button>
        </form>

        <div className="auth-switch">
          <span>Need restricted access?</span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={() => {
              setPreview(undefined);
              setSignIn(true);
            }}
          >
            <Lock size={13} />
            <span>Sign in for restricted access</span>
          </button>
        </div>

        {preview && (
          <section
            aria-label="Shared file"
            style={{
              marginTop: 20,
              padding: 16,
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              background: "var(--bg-canvas)",
            }}
          >
            <div className="row-name-cell" style={{ marginBottom: 10 }}>
              <FileTypeIcon name={preview.filename} />
              <div>
                <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                  {preview.filename}
                </h2>
                <span className="row-subtext">
                  {formatBytes(preview.sizeBytes)} ({preview.sizeBytes} bytes) ·{" "}
                  {preview.policy}
                </span>
              </div>
            </div>
            <p
              style={{
                margin: "0 0 8px",
                fontSize: 12.5,
                color: "var(--text-secondary)",
              }}
            >
              {preview.expiresAt
                ? `Expires ${new Date(preview.expiresAt).toLocaleString()}`
                : "No expiry set"}
            </p>
            <p
              style={{
                margin: "0 0 14px",
                fontSize: 12,
                color: "var(--text-muted)",
              }}
            >
              Access is verified again at download. Failed transfers also
              consume a download slot.
            </p>
            <button
              type="button"
              className="btn btn-primary btn-full"
              disabled={busy}
              onClick={() => void download()}
            >
              <Download size={15} />
              <span>{busy ? "Downloading…" : "Download file"}</span>
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
