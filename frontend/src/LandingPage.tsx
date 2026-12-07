import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  ArrowRight,
  Clock,
  ExternalLink,
  FolderLock,
  Link2,
  QrCode,
  Share2,
  Trash2,
  Upload,
} from "lucide-react";
import {
  BrandMark,
  CopyButton,
  ErrorNotice,
  FileTypeIcon,
  QrCodeModal,
} from "./components";
import { formatBytes } from "./format";
import {
  GUEST_MAX_FILE_BYTES,
  GUEST_TTL_MINUTES,
  formatRemainingCountdown,
  revokeGuestTransfer,
  uploadGuestFile,
  type GuestTransferCreated,
} from "./guestTransfer";
import {
  GUEST_SHORT_URL_TTL_MINUTES,
  createGuestShortUrl,
  type GuestShortUrlCreated,
} from "./guestShortUrl";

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
  const [shortening, setShortening] = useState(false);
  const [shortenError, setShortenError] = useState("");
  const [guestShortUrl, setGuestShortUrl] =
    useState<GuestShortUrlCreated | null>(null);
  const [shortRemainingMs, setShortRemainingMs] = useState(0);
  const [shortQrOpen, setShortQrOpen] = useState(false);
  const [receiveInput, setReceiveInput] = useState("");
  const [receiveError, setReceiveError] = useState("");

  // Instant no-account transfer state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [sendNotice, setSendNotice] = useState("");
  const [guestTransfer, setGuestTransfer] =
    useState<GuestTransferCreated | null>(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [revoking, setRevoking] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const guestFileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!guestTransfer) {
      setRemainingMs(0);
      return;
    }
    const targetMs = Date.parse(guestTransfer.expiresAt);
    const updateRemaining = () => {
      setRemainingMs(Math.max(0, targetMs - Date.now()));
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [guestTransfer]);

  useEffect(() => {
    if (!guestShortUrl) {
      setShortRemainingMs(0);
      return;
    }
    const targetMs = Date.parse(guestShortUrl.expiresAt);
    const updateRemaining = () => {
      setShortRemainingMs(Math.max(0, targetMs - Date.now()));
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [guestShortUrl]);

  async function handleShorten(event: FormEvent) {
    event.preventDefault();
    setShortening(true);
    setShortenError("");
    try {
      const created = await createGuestShortUrl(urlInput);
      setGuestShortUrl(created);
      setUrlInput("");
    } catch (err) {
      setShortenError(
        err instanceof Error ? err.message : "Could not shorten link.",
      );
    } finally {
      setShortening(false);
    }
  }

  function resetGuestShorten() {
    setGuestShortUrl(null);
    setShortenError("");
    setShortQrOpen(false);
    setUrlInput("");
  }

  function handleSelectGuestFile(file: File | null | undefined) {
    setSendError("");
    setSendNotice("");
    if (!file) return;
    if (file.size <= 0) {
      setSelectedFile(null);
      setSendError("Select a non-empty file to send.");
      return;
    }
    if (file.size > GUEST_MAX_FILE_BYTES) {
      setSelectedFile(null);
      setSendError(
        `This file is ${formatBytes(file.size)}. Instant transfers are limited to 10 MB — sign in for larger files.`,
      );
      return;
    }
    setSelectedFile(file);
  }

  function handleGuestDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    handleSelectGuestFile(event.dataTransfer.files?.[0]);
  }

  async function handleGuestUpload(event: FormEvent) {
    event.preventDefault();
    if (!selectedFile) {
      setSendError("Choose a file up to 10 MB to send instantly.");
      return;
    }
    setSending(true);
    setSendError("");
    setSendNotice("");
    try {
      const created = await uploadGuestFile(selectedFile);
      setGuestTransfer(created);
      setSelectedFile(null);
      if (guestFileInput.current) guestFileInput.current.value = "";
    } catch (err) {
      setSendError(
        err instanceof Error
          ? err.message
          : "Could not upload temporary file.",
      );
    } finally {
      setSending(false);
    }
  }

  async function handleGuestRevoke() {
    if (!guestTransfer) return;
    setRevoking(true);
    setSendError("");
    try {
      await revokeGuestTransfer(guestTransfer.token);
      setGuestTransfer(null);
      setQrOpen(false);
      setSendNotice(
        "Temporary link revoked and file permanently deleted from storage and database.",
      );
    } catch (err) {
      setSendError(
        err instanceof Error
          ? err.message
          : "Could not delete temporary transfer.",
      );
    } finally {
      setRevoking(false);
    }
  }

  function resetGuestSend() {
    setGuestTransfer(null);
    setSelectedFile(null);
    setSendError("");
    setSendNotice("");
    setQrOpen(false);
    if (guestFileInput.current) guestFileInput.current.value = "";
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
      if (
        parsed.origin === window.location.origin &&
        parsed.pathname === "/s" &&
        parsed.hash.length > 1
      ) {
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
    setReceiveError(
      "Enter a valid dVault share link, 64-character token, or 20-character code.",
    );
  }

  const guestShareUrl = guestTransfer
    ? `${window.location.origin}/s#${guestTransfer.token}`
    : "";
  const guestExpired = guestTransfer !== null && remainingMs <= 0;
  const guestShortFullUrl = guestShortUrl
    ? `${window.location.origin}/u/${guestShortUrl.alias}`
    : "";
  const guestShortExpired = guestShortUrl !== null && shortRemainingMs <= 0;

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
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => onSignIn()}
            >
              Sign in
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onGetStarted()}
            >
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
          <p>
            Store files, share securely and shorten links without the clutter.
          </p>

          <div className="quick-box">
            <div
              className="segmented"
              role="tablist"
              aria-label="Quick actions"
            >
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
              <div>
                {shortenError && <ErrorNotice message={shortenError} />}

                {guestShortUrl ? (
                  <div className="guest-result-card">
                    <div className="guest-result-head">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontWeight: 500,
                            fontSize: 13.5,
                            overflowWrap: "anywhere",
                          }}
                        >
                          /u/{guestShortUrl.alias}
                        </div>
                        <span
                          className="row-subtext"
                          style={{ overflowWrap: "anywhere" }}
                        >
                          {guestShortUrl.targetUrl}
                        </span>
                      </div>
                      <span
                        className={`guest-ttl-badge${guestShortExpired ? " expired" : ""}`}
                        role="status"
                        aria-live="polite"
                      >
                        <Clock size={12} aria-hidden="true" />
                        <span>
                          {guestShortExpired
                            ? "Expired & deleted"
                            : `Auto-deletes in ${formatRemainingCountdown(shortRemainingMs)}`}
                        </span>
                      </span>
                    </div>

                    {guestShortExpired ? (
                      <p className="field-hint" style={{ marginBottom: 12 }}>
                        This 10-minute short link has expired and been removed
                        from the database.
                      </p>
                    ) : (
                      <>
                        <div
                          className="credential-code"
                          aria-label="Temporary short link"
                        >
                          {guestShortFullUrl}
                        </div>
                        <div className="guest-result-actions">
                          <CopyButton
                            text={guestShortFullUrl}
                            label="Copy link"
                          />
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setShortQrOpen(true)}
                          >
                            <QrCode size={14} />
                            <span>QR</span>
                          </button>
                          <a
                            href={`/u/${guestShortUrl.alias}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-sm"
                          >
                            <ExternalLink size={14} />
                            <span>Open</span>
                          </a>
                        </div>
                      </>
                    )}

                    <div className="guest-result-footer">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={resetGuestShorten}
                      >
                        Shorten another URL
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          onSignIn(
                            "Sign in or create an account to save permanent links, custom aliases, and click analytics.",
                          )
                        }
                      >
                        Sign in for permanent links
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleShorten(e)} noValidate>
                    <div className="field">
                      <label htmlFor="landing-url">Destination URL</label>
                      <input
                        id="landing-url"
                        type="url"
                        placeholder="https://example.com/your-long-link"
                        value={urlInput}
                        onChange={(e) => {
                          setUrlInput(e.target.value);
                          if (shortenError) setShortenError("");
                        }}
                      />
                    </div>
                    <div
                      className="guest-limits-row"
                      aria-label="Guest short link limits"
                    >
                      <span>No account needed</span>
                      <span>HTTP(S) links</span>
                      <span>Auto-deletes in {GUEST_SHORT_URL_TTL_MINUTES}m</span>
                    </div>
                    <button
                      type="submit"
                      className="btn btn-primary btn-full"
                      disabled={shortening}
                    >
                      <span>
                        {shortening ? "Creating short link…" : "Shorten URL"}
                      </span>
                      <ArrowRight size={15} />
                    </button>
                    <div className="guest-signin-alt">
                      <span>Want custom aliases, permanent links, or analytics?</span>
                      <button
                        type="button"
                        className="row-title-btn"
                        style={{ fontSize: 12.5, color: "var(--accent)" }}
                        onClick={() =>
                          onSignIn(
                            "Sign in or create an account to shorten and manage your links.",
                          )
                        }
                      >
                        Sign in to manage links
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {tab === "send" && (
              <div>
                {sendError && <ErrorNotice message={sendError} />}
                {sendNotice && (
                  <div className="status-banner" role="status">
                    {sendNotice}
                  </div>
                )}

                {guestTransfer ? (
                  <div className="guest-result-card">
                    <div className="guest-result-head">
                      <div className="row-name-cell">
                        <FileTypeIcon
                          name={guestTransfer.filename}
                          contentType={guestTransfer.contentType}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontWeight: 500,
                              fontSize: 13.5,
                              overflowWrap: "anywhere",
                            }}
                          >
                            {guestTransfer.filename}
                          </div>
                          <span className="row-subtext">
                            {formatBytes(guestTransfer.sizeBytes)}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`guest-ttl-badge${guestExpired ? " expired" : ""}`}
                        role="status"
                        aria-live="polite"
                      >
                        <Clock size={12} aria-hidden="true" />
                        <span>
                          {guestExpired
                            ? "Expired & deleted"
                            : `Auto-deletes in ${formatRemainingCountdown(remainingMs)}`}
                        </span>
                      </span>
                    </div>

                    {guestExpired ? (
                      <p className="field-hint" style={{ marginBottom: 12 }}>
                        This 10-minute link has expired. Its file is revoked and
                        removed from storage and the database.
                      </p>
                    ) : (
                      <>
                        <div
                          className="credential-code"
                          aria-label="Temporary share link"
                        >
                          {guestShareUrl}
                        </div>
                        <div className="guest-result-actions">
                          <CopyButton text={guestShareUrl} label="Copy link" />
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setQrOpen(true)}
                          >
                            <QrCode size={14} />
                            <span>QR</span>
                          </button>
                          <a
                            href={`/s#${guestTransfer.token}`}
                            className="btn btn-sm"
                          >
                            <ExternalLink size={14} />
                            <span>Open</span>
                          </a>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={revoking}
                            onClick={() => void handleGuestRevoke()}
                          >
                            <Trash2 size={14} />
                            <span>{revoking ? "Deleting…" : "Delete now"}</span>
                          </button>
                        </div>
                      </>
                    )}

                    <div className="guest-result-footer">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={resetGuestSend}
                      >
                        Send another file
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          onGetStarted(
                            "Sign in or create an account for files up to 25 MB, passwords, and permanent storage.",
                          )
                        }
                      >
                        Sign in for larger files
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleGuestUpload(e)}>
                    <div
                      className={`dropzone guest-dropzone${dragging ? " dragging" : ""}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragging(true);
                      }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={handleGuestDrop}
                      onClick={() => guestFileInput.current?.click()}
                    >
                      <input
                        ref={guestFileInput}
                        id="landing-guest-file"
                        type="file"
                        className="sr-only"
                        aria-label="Choose file for instant transfer"
                        disabled={sending}
                        onChange={(e) =>
                          handleSelectGuestFile(e.target.files?.[0])
                        }
                      />
                      {selectedFile ? (
                        <div className="row-name-cell" style={{ width: "100%" }}>
                          <FileTypeIcon
                            name={selectedFile.name}
                            contentType={selectedFile.type}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                fontWeight: 500,
                                fontSize: 13.5,
                                overflowWrap: "anywhere",
                              }}
                            >
                              {selectedFile.name}
                            </div>
                            <span className="row-subtext">
                              {formatBytes(selectedFile.size)} · Click to change
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="dropzone-copy">
                          <Upload size={16} />
                          <span>
                            Drop a file here or click to choose — instant send
                            without an account.
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="guest-limits-row" aria-label="Guest transfer limits">
                      <span>No account needed</span>
                      <span>Max 10 MB</span>
                      <span>Auto-deletes in {GUEST_TTL_MINUTES}m</span>
                    </div>

                    <button
                      type="submit"
                      className="btn btn-primary btn-full"
                      disabled={sending || !selectedFile}
                    >
                      <span>
                        {sending
                          ? "Uploading temporary file…"
                          : "Upload & create 10-min link"}
                      </span>
                      <ArrowRight size={15} />
                    </button>

                    <div className="guest-signin-alt">
                      <span>Need larger files, passwords, or private vault?</span>
                      <button
                        type="button"
                        className="row-title-btn"
                        style={{ fontSize: 12.5, color: "var(--accent)" }}
                        onClick={() =>
                          onGetStarted(
                            "Sign in or create an account to upload larger files and manage permanent shares.",
                          )
                        }
                      >
                        Sign in to send a file
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {tab === "receive" && (
              <form onSubmit={handleReceive}>
                {receiveError && <ErrorNotice message={receiveError} />}
                <div className="field">
                  <label htmlFor="landing-receive">
                    Share link, token, or 20-character code
                  </label>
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
                  Public, temporary 10-minute, and password-protected shares
                  work without an account. Restricted shares allow sign-in on
                  the next screen.
                </p>
                <button type="submit" className="btn btn-primary btn-full">
                  <span>Open shared file</span>
                  <ArrowRight size={15} />
                </button>
              </form>
            )}
          </div>
        </section>

        <section
          id="features"
          className="landing-features"
          aria-label="Core capabilities"
        >
          <div className="feature-col">
            <div className="feature-col-icon" aria-hidden="true">
              <FolderLock size={20} />
            </div>
            <h2>Private file vault</h2>
            <p>
              Organize files in nested folders with enforced storage quotas,
              streaming downloads and owner-controlled read permissions.
            </p>
          </div>
          <div className="feature-col">
            <div className="feature-col-icon" aria-hidden="true">
              <Share2 size={20} />
            </div>
            <h2>Controlled &amp; instant sharing</h2>
            <p>
              Send emergency files up to 10 MB without signing in (auto-deleted
              in 10 minutes), or sign in for password-protected and named-user
              links.
            </p>
          </div>
          <div className="feature-col">
            <div className="feature-col-icon" aria-hidden="true">
              <Link2 size={20} />
            </div>
            <h2>Short links &amp; activity</h2>
            <p>
              Shorten validated HTTP(S) destinations with custom or generated
              aliases, QR codes and transactional owner analytics.
            </p>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        dVault — Server-session authenticated workspace. No browser token
        storage.
      </footer>

      <QrCodeModal
        url={qrOpen && guestTransfer && !guestExpired ? guestShareUrl : null}
        title="Temporary share QR code"
        onClose={() => setQrOpen(false)}
      />
      <QrCodeModal
        url={
          shortQrOpen && guestShortUrl && !guestShortExpired
            ? guestShortFullUrl
            : null
        }
        title="Temporary short link QR code"
        onClose={() => setShortQrOpen(false)}
      />
    </div>
  );
}
