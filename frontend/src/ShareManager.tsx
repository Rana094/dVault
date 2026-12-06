import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ExternalLink,
  Link2,
  QrCode,
  Search,
  Share2,
  SlidersHorizontal,
} from "lucide-react";
import type { ShortLinkDraft } from "./App";
import { request } from "./api";
import {
  CopyButton,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  QrCodeModal,
  SkeletonRows,
} from "./components";
import { formatLocalDateTimeInput } from "./format";

type Share = {
  id: number;
  fileId: number;
  fileName?: string | null;
  policy: string;
  expiresAt: string | null;
  maxDownloads: number | null;
  downloadCount: number;
  revokedAt: string | null;
  codeEnabled: boolean;
  shortAlias?: string | null;
  shortUrlId?: number | null;
};

type ShareCredentials = {
  shareId: number;
  token: string | null;
  code: string | null;
  shortAlias: string | null;
  shortUrlId: number | null;
};

type Page = { content: Share[]; totalPages: number };

export function shareState(share: Share) {
  return share.revokedAt
    ? "Revoked"
    : share.expiresAt && Date.parse(share.expiresAt) <= Date.now()
      ? "Expired"
      : share.maxDownloads !== null && share.downloadCount >= share.maxDownloads
        ? "Limit reached"
        : "Active";
}

function statusClass(state: string): string {
  if (state === "Active") return "active";
  if (state === "Revoked") return "revoked";
  return "expired";
}

function policyLabel(policy: string): string {
  if (policy === "PUBLIC") return "Public link";
  if (policy === "PASSWORD") return "Password";
  if (policy === "RESTRICTED") return "Restricted";
  return policy;
}

export function ShareManager({
  revision,
  searchFilter = "",
  onShortenShare,
}: {
  revision?: number;
  searchFilter?: string;
  onShortenShare?: (draft: ShortLinkDraft) => void;
}) {
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<Page>();
  const [selected, setSelected] = useState<Share>();
  const [credentials, setCredentials] = useState<ShareCredentials>();
  const [policy, setPolicy] = useState("PUBLIC");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);

  async function load() {
    setError("");
    try {
      setResult(await request<Page>(`/api/shares?page=${page}&size=10`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load shares.");
    }
  }

  useEffect(() => {
    setSelected(undefined);
    setCredentials(undefined);
    void load();
  }, [page, revision]);

  async function select(id: number) {
    setBusy(true);
    setError("");
    setConfirm(false);
    setCredentials(undefined);
    try {
      const share = await request<Share>(`/api/shares/${id}`);
      setSelected(share);
      setPolicy(share.policy);
      if (!share.revokedAt) {
        try {
          const creds = await request<ShareCredentials>(
            `/api/shares/${id}/credentials`,
          );
          if (creds && typeof creds === "object" && "shareId" in creds) {
            setCredentials(creds);
          }
        } catch {
          /* Credentials stay omitted if unavailable for legacy shares. */
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load share.");
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const expiry = String(data.get("expiry") || "");
      const updated = await request<Share>(`/api/shares/${selected.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileId: selected.fileId,
          policy,
          password:
            policy === "PASSWORD" ? String(data.get("password") || "") : null,
          expiresAt: expiry ? new Date(expiry).toISOString() : null,
          maxDownloads: data.get("limit") ? Number(data.get("limit")) : null,
          codeEnabled: selected.codeEnabled,
          revoked: !!selected.revokedAt,
        }),
      });
      setSelected(updated);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update share.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      setSelected(
        await request<Share>(`/api/shares/${selected.id}/revoke`, {
          method: "POST",
        }),
      );
      setCredentials(undefined);
      setConfirm(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not revoke share.");
    } finally {
      setBusy(false);
    }
  }

  const recipientLink = credentials?.token
    ? `${window.location.origin}/s#${credentials.token}`
    : "";
  const linkedAlias = credentials?.shortAlias ?? selected?.shortAlias ?? null;
  const linkedShortUrl = linkedAlias
    ? `${window.location.origin}/u/${linkedAlias}`
    : "";

  const visibleShares = useMemo(() => {
    const items = result?.content ?? [];
    const term = searchFilter.trim().toLowerCase();
    if (!term) return items;
    return items.filter((share) => {
      const state = shareState(share).toLowerCase();
      const name = (share.fileName ?? `file #${share.fileId}`).toLowerCase();
      const alias = (share.shortAlias ?? "").toLowerCase();
      return (
        `share #${share.id}`.includes(term) ||
        name.includes(term) ||
        alias.includes(term) ||
        policyLabel(share.policy).toLowerCase().includes(term) ||
        state.includes(term)
      );
    });
  }, [result?.content, searchFilter]);

  return (
    <section className="surface" aria-labelledby="your-shares-title">
      <div style={{ marginBottom: 14 }}>
        <h2
          id="your-shares-title"
          style={{ margin: "0 0 4px", fontSize: 16 }}
        >
          Your shares
        </h2>
        <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>
          Manage access policies, copy active share links, or attach a short
          URL.
        </p>
      </div>

      {error && <ErrorNotice message={error} retry={() => void load()} />}

      {!result ? (
        <SkeletonRows count={3} />
      ) : !result.content.length ? (
        <EmptyState
          icon={<Share2 size={18} />}
          title="No shares yet"
          description="Create a share on the left to generate a controlled recipient link or code."
        />
      ) : !visibleShares.length ? (
        <EmptyState
          icon={<Search size={18} />}
          title="No matching shares"
          description="Try clearing the search bar to view all shares on this page."
        />
      ) : (
        <div className="data-table-wrap">
          <table className="data-table" aria-label="Your shares">
            <thead>
              <tr>
                <th>Share</th>
                <th>Policy</th>
                <th>Status</th>
                <th>Downloads</th>
                <th className="table-actions-cell">Manage</th>
              </tr>
            </thead>
            <tbody>
              {visibleShares.map((share) => {
                const state = shareState(share);
                return (
                  <tr key={share.id}>
                    <td>
                      <button
                        type="button"
                        className="row-title-btn"
                        disabled={busy}
                        onClick={() => void select(share.id)}
                      >
                        Share #{share.id}
                      </button>
                      <span className="row-subtext">
                        {share.fileName ?? `File #${share.fileId}`}
                        {share.codeEnabled ? " · Code enabled" : ""}
                      </span>
                      {share.shortAlias && (
                        <a
                          href={`/u/${share.shortAlias}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="row-subtext"
                          style={{ color: "var(--accent)", fontWeight: 500 }}
                        >
                          /u/{share.shortAlias}
                        </a>
                      )}
                    </td>
                    <td>{policyLabel(share.policy)}</td>
                    <td>
                      <span className={`status-dot ${statusClass(state)}`}>
                        {state}
                      </span>
                    </td>
                    <td>
                      {share.downloadCount} / {share.maxDownloads ?? "Unlimited"}
                    </td>
                    <td className="table-actions-cell">
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        aria-label={`Manage Share #${share.id}`}
                        onClick={() => void select(share.id)}
                      >
                        <SlidersHorizontal size={13} />
                        <span>Manage</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {result && result.totalPages > 1 && (
        <div className="table-footer">
          <span>
            Page {page + 1} of {result.totalPages}
          </span>
          <div className="pager">
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy || page === 0}
              onClick={() => setPage(page - 1)}
            >
              Previous shares
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy || page + 1 >= result.totalPages}
              onClick={() => setPage(page + 1)}
            >
              Next shares
            </button>
          </div>
        </div>
      )}

      <Dialog
        open={!!selected}
        title={
          selected
            ? `Share #${selected.id} · ${shareState(selected)}`
            : "Share details"
        }
        onClose={() => {
          setSelected(undefined);
          setCredentials(undefined);
          setConfirm(false);
        }}
      >
        {selected && (
          <section aria-label="Share details">
            <p
              style={{
                marginTop: 0,
                fontSize: 13,
                color: "var(--text-secondary)",
              }}
            >
              {selected.fileName ?? `File #${selected.fileId}`} · Code{" "}
              {selected.codeEnabled ? "enabled" : "disabled"}
            </p>
            <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              Authorized download attempts: {selected.downloadCount}. Failed
              transfers also use a slot.
            </p>

            {!selected.revokedAt && (recipientLink || linkedShortUrl) && (
              <div
                aria-label="Stored share credentials"
                style={{
                  padding: 12,
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-md)",
                  background: "var(--bg-canvas)",
                  display: "grid",
                  gap: 10,
                  marginBottom: 16,
                }}
              >
                {linkedShortUrl && linkedAlias && (
                  <div>
                    <span
                      style={{
                        display: "block",
                        fontSize: 12,
                        fontWeight: 500,
                        marginBottom: 4,
                      }}
                    >
                      Linked short URL
                    </span>
                    <div className="credential-row">
                      <a
                        href={`/u/${linkedAlias}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="credential-code"
                      >
                        {window.location.host}/u/{linkedAlias}
                      </a>
                      <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                        <CopyButton
                          text={linkedShortUrl}
                          label="Copy"
                          ariaLabel={`Copy /u/${linkedAlias}`}
                        />
                        <button
                          type="button"
                          className="btn btn-sm btn-icon"
                          aria-label={`QR code for /u/${linkedAlias}`}
                          onClick={() => setQrUrl(linkedShortUrl)}
                        >
                          <QrCode size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {recipientLink && (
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
                          ariaLabel="Copy stored recipient link"
                        />
                        <button
                          type="button"
                          className="btn btn-sm btn-icon"
                          aria-label="Show QR code for stored recipient link"
                          onClick={() => setQrUrl(recipientLink)}
                        >
                          <QrCode size={14} />
                        </button>
                        <a
                          href={recipientLink}
                          className="btn btn-sm btn-icon"
                          aria-label="Open stored recipient link"
                        >
                          <ExternalLink size={14} />
                        </a>
                      </div>
                    </div>
                  </div>
                )}

                {credentials?.token && (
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
                      <span className="credential-code">
                        {credentials.token}
                      </span>
                      <CopyButton
                        text={credentials.token}
                        label="Copy"
                        ariaLabel="Copy stored token"
                      />
                    </div>
                  </div>
                )}

                {credentials?.code && (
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
                      <span className="credential-code">
                        {credentials.code}
                      </span>
                      <CopyButton
                        text={credentials.code}
                        label="Copy"
                        ariaLabel="Copy stored share code"
                      />
                    </div>
                  </div>
                )}

                {onShortenShare && recipientLink && (
                  <div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        const target = selected;
                        setSelected(undefined);
                        setCredentials(undefined);
                        onShortenShare({
                          targetUrl: recipientLink,
                          shareId: target.id,
                          shareLabel: target.fileName
                            ? `Share #${target.id} (${target.fileName})`
                            : `Share #${target.id}`,
                        });
                      }}
                    >
                      <Link2 size={14} />
                      <span>
                        {linkedShortUrl
                          ? "Create another short link"
                          : "Shorten link"}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {selected.revokedAt ? (
              <div className="notice" role="status">
                <p>This share is permanently revoked.</p>
              </div>
            ) : (
              <>
                <form
                  key={`${selected.id}:${selected.expiresAt ?? ""}`}
                  onSubmit={(e) => void save(e)}
                >
                  <div className="field">
                    <label htmlFor="edit-policy">Share access</label>
                    <select
                      id="edit-policy"
                      value={policy}
                      onChange={(e) => setPolicy(e.target.value)}
                    >
                      <option value="PUBLIC">Anyone with the link</option>
                      <option value="PASSWORD">Password required</option>
                      <option value="RESTRICTED">
                        Named users with file access
                      </option>
                    </select>
                  </div>

                  {policy === "PASSWORD" && (
                    <>
                      <Field
                        id="edit-password"
                        name="password"
                        label="New share password"
                        type="password"
                        passwordToggle
                        autoComplete="new-password"
                        required={selected.policy !== "PASSWORD"}
                        minLength={12}
                      />
                      <p className="field-hint">
                        Leave blank to retain the current password.
                      </p>
                    </>
                  )}

                  {policy === "RESTRICTED" && (
                    <p className="field-hint">
                      Manage named-user read grants in My files. Recipients must
                      sign in.
                    </p>
                  )}

                  <Field
                    id="edit-expiry"
                    name="expiry"
                    label="Share expiry"
                    type="datetime-local"
                    defaultValue={formatLocalDateTimeInput(selected.expiresAt)}
                  />
                  <p className="field-hint">
                    To reactivate an expired share, clear its expiry or choose a
                    future time.
                  </p>

                  <Field
                    id="edit-limit"
                    name="limit"
                    label="Download limit"
                    type="number"
                    min={1}
                    step={1}
                    defaultValue={selected.maxDownloads ?? ""}
                  />

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      flexWrap: "wrap",
                      marginTop: 14,
                    }}
                  >
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={busy}
                    >
                      {busy ? "Saving…" : "Save share"}
                    </button>

                    {!confirm && (
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={busy}
                        onClick={() => setConfirm(true)}
                      >
                        Revoke share
                      </button>
                    )}
                  </div>
                </form>

                {confirm && (
                  <div
                    role="group"
                    aria-label="Confirm revocation"
                    className="notice"
                    style={{ marginTop: 14, flexDirection: "column" }}
                  >
                    <p>
                      Revocation is permanent. Existing links and codes will
                      stop working immediately.
                    </p>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-danger-solid btn-sm"
                        disabled={busy}
                        onClick={() => void revoke()}
                      >
                        Confirm revoke
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => setConfirm(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </Dialog>

      <QrCodeModal
        url={qrUrl}
        title="Share QR code"
        onClose={() => setQrUrl(null)}
      />
    </section>
  );
}
