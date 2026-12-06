import { useState, type FormEvent } from "react";
import { ArrowRight, FolderLock, Link2, Share2, Upload } from "lucide-react";
import { BrandMark, ErrorNotice } from "./components";

type QuickTab = "shorten" | "send" | "receive";

export function LandingPage({
  onSignIn,
  onGetStarted,
}: {
  onSignIn: (notice?: string) => void;
  onGetStarted: (notice?: string) => void;
}) {
  const [tab, setTab] = useState<QuickTab>("shorten");
  const [urlInput, setUrlInput] = useState("");
  const [receiveInput, setReceiveInput] = useState("");
  const [receiveError, setReceiveError] = useState("");

  function handleShorten(event: FormEvent) {
    event.preventDefault();
    onSignIn("Sign in or create an account to shorten and manage your links.");
  }

  function handleReceive(event: FormEvent) {
    event.preventDefault();
    const trimmed = receiveInput.trim();
    if (!trimmed) {
      setReceiveError("Enter a share link, token, or 20-character code.");
      return;
    }
    setReceiveError("");
    if (/^[0-9a-f]{64}$/.test(trimmed)) {
      window.location.assign(`/s#${trimmed}`);
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.origin === window.location.origin && parsed.pathname === "/s" && parsed.hash.length > 1) {
        window.location.assign(`/s${parsed.hash}`);
        return;
      }
    } catch {
      /* Handled below for 20-char share codes. */
    }
    if (/^[0-9a-f]{20}$/i.test(trimmed)) {
      window.location.assign(`/s#${trimmed.toUpperCase()}`);
      return;
    }
    setReceiveError("Enter a valid dVault share link, 64-character token, or 20-character code.");
  }

  return (
    <div className="landing-shell">
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <a href="/" className="brand-mark">
            <BrandMark />
          </a>
          <nav className="landing-nav-links" aria-label="Public navigation">
            <a href="#features">Features</a>
            <a href="/s">Receive files</a>
          </nav>
          <div className="landing-nav-actions">
            <button type="button" className="btn btn-ghost" onClick={() => onSignIn()}>
              Sign in
            </button>
            <button type="button" className="btn btn-primary" onClick={() => onGetStarted()}>
              Get started
            </button>
          </div>
        </div>
      </header>

      <main>
        <section className="landing-hero">
          <h1>
            Your files. Your links.
            <br />
            One place.
          </h1>
          <p>Store files, share securely and shorten links without the clutter.</p>

          <div className="quick-box">
            <div className="segmented" role="tablist" aria-label="Quick actions">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "shorten"}
                onClick={() => setTab("shorten")}
              >
                Shorten link
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "send"}
                onClick={() => setTab("send")}
              >
                Send file
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "receive"}
                onClick={() => setTab("receive")}
              >
                Receive file
              </button>
            </div>

            {tab === "shorten" && (
              <form onSubmit={handleShorten}>
                <div className="field">
                  <label htmlFor="landing-url">Destination URL</label>
                  <input
                    id="landing-url"
                    type="url"
                    placeholder="https://example.com/your-long-link"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                  />
                </div>
                <p className="field-hint">
                  Short links are private to your account. Sign in to save aliases, set expiry and track redirects.
                </p>
                <button type="submit" className="btn btn-primary btn-full">
                  <span>Shorten URL</span>
                  <ArrowRight size={15} />
                </button>
              </form>
            )}

            {tab === "send" && (
              <div>
                <div className="dropzone" style={{ marginBottom: 12 }}>
                  <div className="dropzone-copy">
                    <Upload size={16} />
                    <span>Upload files to your vault, then share via link, password, or read grant.</span>
                  </div>
                </div>
                <p className="field-hint">
                  Uploading requires an authenticated session so your storage quota and share permissions stay private.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-full"
                  onClick={() => onGetStarted("Sign in or create an account to upload and share files.")}
                >
                  <span>Sign in to send a file</span>
                  <ArrowRight size={15} />
                </button>
              </div>
            )}

            {tab === "receive" && (
              <form onSubmit={handleReceive}>
                {receiveError && <ErrorNotice message={receiveError} />}
                <div className="field">
                  <label htmlFor="landing-receive">Share link, token, or 20-character code</label>
                  <input
                    id="landing-receive"
                    type="text"
                    placeholder="Paste a link or share code"
                    value={receiveInput}
                    onChange={(e) => setReceiveInput(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <p className="field-hint">
                  Public and password-protected shares work without an account. Restricted shares allow sign-in on the next screen.
                </p>
                <button type="submit" className="btn btn-primary btn-full">
                  <span>Open shared file</span>
                  <ArrowRight size={15} />
                </button>
              </form>
            )}
          </div>
        </section>

        <section id="features" className="landing-features" aria-label="Core capabilities">
          <div className="feature-col">
            <div className="feature-col-icon" aria-hidden="true">
              <FolderLock size={20} />
            </div>
            <h2>Private file vault</h2>
            <p>
              Organize files in nested folders with enforced storage quotas, streaming downloads and owner-controlled read permissions.
            </p>
          </div>
          <div className="feature-col">
            <div className="feature-col-icon" aria-hidden="true">
              <Share2 size={20} />
            </div>
            <h2>Controlled sharing</h2>
            <p>
              Create public, password-protected or named-user links with optional share codes, expiration dates, download limits and instant revocation.
            </p>
          </div>
          <div className="feature-col">
            <div className="feature-col-icon" aria-hidden="true">
              <Link2 size={20} />
            </div>
            <h2>Short links &amp; activity</h2>
            <p>
              Shorten validated HTTP(S) destinations with custom or generated aliases, QR codes and transactional owner analytics.
            </p>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        dVault — Server-session authenticated workspace. No browser token storage.
      </footer>
    </div>
  );
}
