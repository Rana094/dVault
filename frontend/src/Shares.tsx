import { useEffect, useState, type FormEvent } from "react";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FolderOpen,
  Link2,
  QrCode,
  Share2,
} from "lucide-react";
import type { ShortLinkDraft } from "./App";
import { request } from "./api";
import {
  CopyButton,
  EmptyState,
  ErrorNotice,
  Field,
  FileTypeIcon,
  QrCodeModal,
  SkeletonRows,
} from "./components";
import { formatBytes } from "./format";
import { ShareManager } from "./ShareManager";

type ShareFile = {
  id: number;
  originalName: string;
  sizeBytes?: number;
  contentType?: string;
};

type Created = {
  share: { id: number; policy: string; fileName?: string | null };
  token: string;
  code: string | null;
};

type ExpiryPreset = "never" | "1d" | "7d" | "30d" | "custom";
type LimitPreset = "unlimited" | "1" | "5" | "10" | "custom";

function computeExpiryIso(
  preset: ExpiryPreset,
  customValue: string,
): string | null {
  if (preset === "never") return null;
  if (preset === "custom") {
    return customValue ? new Date(customValue).toISOString() : null;
  }
  const days = preset === "1d" ? 1 : preset === "7d" ? 7 : 30;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function computeLimit(
  preset: LimitPreset,
  customValue: string,
): number | null {
  if (preset === "unlimited") return null;
  if (preset === "custom") {
    return customValue ? Number(customValue) : null;
  }
  return Number(preset);
}

export function Shares({
  initialFileId,
  searchFilter = "",
  onShortenShare,
}: {
  initialFileId?: number;
  searchFilter?: string;
  onShortenShare?: (draft: ShortLinkDraft) => void;
} = {}) {
  const [files, setFiles] = useState<ShareFile[]>([]);
  const [selectedFileId, setSelectedFileId] = useState<string>(
    initialFileId ? String(initialFileId) : "",
  );
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [policy, setPolicy] = useState<"PUBLIC" | "PASSWORD" | "RESTRICTED">(
    "PUBLIC",
  );
  const [advancedOpen, setAdvancedOpen] = useState(true);
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>("never");
  const [customExpiry, setCustomExpiry] = useState("");
  const [limitPreset, setLimitPreset] = useState<LimitPreset>("unlimited");
  const [customLimit, setCustomLimit] = useState("");
  const [codeEnabled, setCodeEnabled] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created>();
  const [qrUrl, setQrUrl] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const result = await request<{ content: ShareFile[]; totalPages: number }>(
        `/api/files?page=${page}&size=50`,
      );
      setFiles(result.content);
      setPages(result.totalPages);
      setSelectedFileId((prev) => {
        if (
          initialFileId &&
          result.content.some((f) => f.id === initialFileId)
        ) {
          return String(initialFileId);
        }
        if (prev && result.content.some((f) => String(f.id) === prev)) {
          return prev;
        }
        return result.content[0] ? String(result.content[0].id) : "";
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load files.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [page, initialFileId]);

  const selectedFile = files.find((f) => String(f.id) === selectedFileId);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFileId) return;
    setBusy(true);
    setError("");
    setCreated(undefined);
    try {
      const expiresAt = computeExpiryIso(expiryPreset, customExpiry);
      const maxDownloads = computeLimit(limitPreset, customLimit);
      const res = await request<Created>("/api/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileId: Number(selectedFileId),
          policy,
          password: policy === "PASSWORD" ? password : null,
          expiresAt,
          maxDownloads,
          codeEnabled,
          revoked: false,
        }),
      });
      setCreated(res);
      setPolicy("PUBLIC");
      setPassword("");
      setExpiryPreset("never");
      setCustomExpiry("");
      setLimitPreset("unlimited");
      setCustomLimit("");
      setCodeEnabled(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create share.");
    } finally {
      setBusy(false);
    }
  }

  const recipientLink = created
    ? `${window.location.origin}/s#${created.token}`
    : "";

  return (
    <section aria-labelledby="transfers-title">
      <div className="page-header">
        <h1 id="transfers-title">Transfers</h1>
      </div>

      <div className="share-layout">
        <section className="surface" aria-labelledby="create-share-title">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 14,
            }}
          >
            <h2 id="create-share-title" style={{ margin: 0, fontSize: 16 }}>
              Share file
            </h2>
            <Share2
              size={16}
              style={{ color: "var(--text-muted)" }}
              aria-hidden="true"
            />
          </div>

          {error && (
            <ErrorNotice
              message={error}
              retry={!files.length ? () => void load() : undefined}
            />
          )}

          {loading ? (
            <SkeletonRows count={3} />
          ) : !files.length ? (
            <EmptyState
              icon={<FolderOpen size={18} />}
              title="No files available to share"
              description="Upload a file in My files before creating a controlled share link or transfer code."
            />
          ) : (
            <form onSubmit={(e) => void submit(e)}>
              <div className="field">
                <label htmlFor="share-file">File</label>
                <select
                  id="share-file"
                  name="fileId"
                  required
                  value={selectedFileId}
                  onChange={(e) => setSelectedFileId(e.target.value)}
                >
                  {files.map((file) => (
                    <option key={file.id} value={file.id}>
                      {file.originalName}
                    </option>
                  ))}
                </select>
              </div>

              {selectedFile && (
                <div
                  className="row-name-cell"
                  style={{
                    padding: "10px 12px",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-md)",
                    background: "var(--bg-canvas)",
                    marginBottom: 16,
                  }}
                >
                  <FileTypeIcon
                    name={selectedFile.originalName}
                    contentType={selectedFile.contentType}
                  />
                  <div>
                    <span style={{ fontWeight: 500, fontSize: 13.5 }}>
                      {selectedFile.originalName}
                    </span>
                    {(typeof selectedFile.sizeBytes === "number" ||
                      selectedFile.contentType) && (
                      <span className="row-subtext">
                        {typeof selectedFile.sizeBytes === "number"
                          ? formatBytes(selectedFile.sizeBytes)
                          : ""}
                        {typeof selectedFile.sizeBytes === "number" &&
                        selectedFile.contentType
                          ? " · "
                          : ""}
                        {selectedFile.contentType ?? ""}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <fieldset
                style={{ border: "none", padding: 0, margin: "0 0 14px" }}
              >
                <legend
                  style={{
                    fontSize: 13,
                    fontWeight: 500,
                    marginBottom: 4,
                    padding: 0,
                  }}
                >
                  Who can access this file?
                </legend>
                <div className="radio-stack">
                  <label
                    className={`radio-option${policy === "PUBLIC" ? " selected" : ""}`}
                  >
                    <input
                      type="radio"
                      name="policy"
                      value="PUBLIC"
                      checked={policy === "PUBLIC"}
                      onChange={() => setPolicy("PUBLIC")}
                    />
                    <div>
                      <strong>Anyone with the link</strong>
                      <small>No account required to preview or download.</small>
                    </div>
                  </label>
                  <label
                    className={`radio-option${policy === "PASSWORD" ? " selected" : ""}`}
                  >
                    <input
                      type="radio"
                      name="policy"
                      value="PASSWORD"
                      checked={policy === "PASSWORD"}
                      onChange={() => setPolicy("PASSWORD")}
                    />
                    <div>
                      <strong>Anyone with the password</strong>
                      <small>Protected by a 12+ character password.</small>
                    </div>
                  </label>
                  <label
                    className={`radio-option${policy === "RESTRICTED" ? " selected" : ""}`}
                  >
                    <input
                      type="radio"
                      name="policy"
                      value="RESTRICTED"
                      checked={policy === "RESTRICTED"}
                      onChange={() => setPolicy("RESTRICTED")}
                    />
                    <div>
                      <strong>Specific people</strong>
                      <small>
                        Signed-in recipients with a read grant on this file.
                      </small>
                    </div>
                  </label>
                </div>
              </fieldset>

              {policy === "PASSWORD" && (
                <Field
                  id="share-password"
                  label="Share password"
                  name="password"
                  type="password"
                  passwordToggle
                  required
                  minLength={12}
                  placeholder="Enter a share password (min 12 chars)"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}

              {policy === "RESTRICTED" && (
                <p className="field-hint">
                  Recipients must sign in and have a read grant configured in My
                  files.
                </p>
              )}

              <button
                type="button"
                className="advanced-toggle"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((v) => !v)}
              >
                <span>Advanced settings</span>
                {advancedOpen ? (
                  <ChevronUp size={15} />
                ) : (
                  <ChevronDown size={15} />
                )}
              </button>

              {advancedOpen && (
                <div style={{ paddingTop: 10 }}>
                  <div className="advanced-grid">
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label htmlFor="share-expiry-preset">Expires after</label>
                      <select
                        id="share-expiry-preset"
                        value={expiryPreset}
                        onChange={(e) =>
                          setExpiryPreset(e.target.value as ExpiryPreset)
                        }
                      >
                        <option value="never">No expiry</option>
                        <option value="1d">1 day</option>
                        <option value="7d">7 days</option>
                        <option value="30d">30 days</option>
                        <option value="custom">Custom date…</option>
                      </select>
                    </div>

                    <div className="field" style={{ marginBottom: 0 }}>
                      <label htmlFor="share-limit-preset">Download limit</label>
                      <select
                        id="share-limit-preset"
                        value={limitPreset}
                        onChange={(e) =>
                          setLimitPreset(e.target.value as LimitPreset)
                        }
                      >
                        <option value="unlimited">Unlimited</option>
                        <option value="1">1 download</option>
                        <option value="5">5 downloads</option>
                        <option value="10">10 downloads</option>
                        <option value="custom">Custom limit…</option>
                      </select>
                    </div>
                  </div>

                  {expiryPreset === "custom" && (
                    <Field
                      id="share-expiry"
                      label="Expires at"
                      name="expiresAt"
                      type="datetime-local"
                      value={customExpiry}
                      onChange={(e) => setCustomExpiry(e.target.value)}
                    />
                  )}

                  {limitPreset === "custom" && (
                    <Field
                      id="share-limit"
                      label="Maximum downloads"
                      name="maxDownloads"
                      type="number"
                      min={1}
                      step={1}
                      value={customLimit}
                      onChange={(e) => setCustomLimit(e.target.value)}
                    />
                  )}
                </div>
              )}

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  margin: "12px 0 16px",
                  fontSize: 13.5,
                  cursor: "pointer",
                }}
              >
                <input
                  name="codeEnabled"
                  type="checkbox"
                  checked={codeEnabled}
                  onChange={(e) => setCodeEnabled(e.target.checked)}
                />
                <span>Generate a share code</span>
              </label>

              <button
                type="submit"
                className="btn btn-primary btn-full"
                disabled={busy}
              >
                {busy ? "Creating…" : "Create share"}
              </button>
            </form>
          )}

          {pages > 1 && (
            <div className="table-footer" style={{ marginTop: 12 }}>
              <span>
                Files page {page + 1} of {pages}
              </span>
              <div className="pager">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy || page === 0}
                  onClick={() => setPage(page - 1)}
                >
                  Previous files
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy || page + 1 >= pages}
                  onClick={() => setPage(page + 1)}
                >
                  Next files
                </button>
              </div>
            </div>
          )}

          {created && (
            <section
              className="credential-reveal"
              aria-label="Share credentials"
            >
              <div>
                <h3 style={{ margin: "0 0 4px", fontSize: 14.5 }}>
                  Share created
                </h3>
                <p style={{ margin: 0, fontSize: 12.5, color: "#145a3a" }}>
                  Your link is ready. You can also copy, generate a QR code, or
                  shorten it later from Your shares → Manage.
                </p>
              </div>

              <div>
                <span
                  style={{
                    display: "block",
                    fontSize: 12,
                    fontWeight: 500,
                    marginBottom: 4,
                  }}
                >
                  Recipient link
                </span>
                <div className="credential-row">
                  <span className="credential-code">{recipientLink}</span>
                  <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                    <CopyButton
                      text={recipientLink}
                      label="Copy"
                      ariaLabel="Copy recipient link"
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-icon"
                      aria-label="Show QR code for recipient link"
                      onClick={() => setQrUrl(recipientLink)}
                    >
                      <QrCode size={14} />
                    </button>
                    <a
                      href={recipientLink}
                      className="btn btn-sm btn-icon"
                      aria-label="Open recipient link"
                    >
                      <ExternalLink size={14} />
                    </a>
                  </div>
                </div>
              </div>

              <div>
                <span
                  style={{
                    display: "block",
                    fontSize: 12,
                    fontWeight: 500,
                    marginBottom: 4,
                  }}
                >
                  Token
                </span>
                <div className="credential-row">
                  <span className="credential-code">{created.token}</span>
                  <CopyButton
                    text={created.token}
                    label="Copy"
                    ariaLabel="Copy token"
                  />
                </div>
              </div>

              {created.code && (
                <div>
                  <span
                    style={{
                      display: "block",
                      fontSize: 12,
                      fontWeight: 500,
                      marginBottom: 4,
                    }}
                  >
                    Share code
                  </span>
                  <div className="credential-row">
                    <span className="credential-code">{created.code}</span>
                    <CopyButton
                      text={created.code}
                      label="Copy"
                      ariaLabel="Copy share code"
                    />
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {onShortenShare && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() =>
                      onShortenShare({
                        targetUrl: recipientLink,
                        shareId: created.share.id,
                        shareLabel: created.share.fileName
                          ? `Share #${created.share.id} (${created.share.fileName})`
                          : `Share #${created.share.id}`,
                      })
                    }
                  >
                    <Link2 size={14} />
                    <span>Shorten link</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setCreated(undefined)}
                >
                  Hide credentials
                </button>
              </div>
            </section>
          )}
        </section>

        <ShareManager
          revision={created?.share.id}
          searchFilter={searchFilter}
          onShortenShare={onShortenShare}
        />
      </div>

      <QrCodeModal
        url={qrUrl}
        title="Share link QR code"
        onClose={() => setQrUrl(null)}
      />
    </section>
  );
}
