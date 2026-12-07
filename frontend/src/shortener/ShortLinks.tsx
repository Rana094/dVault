import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ExternalLink,
  Link2,
  Pencil,
  Plus,
  QrCode,
  Search,
  Trash2,
} from "lucide-react";
import type { ShortLinkDraft } from "../App";
import { ApiError } from "../api";
import {
  ActionMenu,
  CopyButton,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  QrCodeModal,
  SkeletonRows,
} from "../components";
import { formatLocalDateTimeInput } from "../format";
import {
  deleteUrl,
  getUrl,
  listUrls,
  saveUrl,
  type ShortUrl,
  type UrlInput,
  type UrlPage,
} from "./api";

type LinkStatus = "Active" | "Inactive" | "Expired";

function getLinkStatus(url: ShortUrl): LinkStatus {
  if (!url.active) return "Inactive";
  if (url.expiresAt && new Date(url.expiresAt) <= new Date()) return "Expired";
  return "Active";
}

export function ShortLinks({
  searchFilter = "",
  externalSearch = false,
  initialDraft,
  onDraftConsumed,
}: {
  searchFilter?: string;
  externalSearch?: boolean;
  initialDraft?: ShortLinkDraft;
  onDraftConsumed?: () => void;
} = {}) {
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<UrlPage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [editing, setEditing] = useState<ShortUrl>();
  const [draft, setDraft] = useState<ShortLinkDraft | undefined>(initialDraft);
  const [deleting, setDeleting] = useState<ShortUrl>();
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [localSearch, setLocalSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | LinkStatus>("ALL");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const target = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialDraft) {
      setEditing(undefined);
      setDraft(initialDraft);
    }
  }, [initialDraft]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setSignedOut(false);
    try {
      setResult(await listUrls(page));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setSignedOut(true);
      else
        setError(
          err instanceof Error
            ? err.message
            : "Could not load short links.",
        );
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (editing) target.current?.focus();
    else if (draft) {
      const aliasEl = document.getElementById("url-alias");
      if (aliasEl instanceof HTMLInputElement) aliasEl.focus();
    }
  }, [editing, draft]);

  function reset() {
    setEditing(undefined);
    setDraft(undefined);
    onDraftConsumed?.();
    form.current?.reset();
    setFormError("");
    setFieldErrors({});
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const expires = data.get("expiresAt") as string;
    setBusy(true);
    setFormError("");
    setFieldErrors({});
    setMessage("");
    try {
      const payload: UrlInput = {
        targetUrl: data.get("targetUrl") as string,
        alias: data.get("alias") as string,
        expiresAt: expires ? new Date(expires).toISOString() : null,
        active: data.get("active") === "on",
      };
      if (!editing && draft?.shareId) {
        payload.shareId = draft.shareId;
      }
      const saved = await saveUrl(payload, editing?.id);
      reset();
      setMessage(`Saved /u/${saved.alias}`);
      await load();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Could not save this link.",
      );
      if (err instanceof ApiError)
        setFieldErrors(err.details?.fieldErrors ?? {});
    } finally {
      setBusy(false);
    }
  }

  async function details(id: number) {
    setBusy(true);
    setFormError("");
    setFieldErrors({});
    try {
      setDraft(undefined);
      onDraftConsumed?.();
      setEditing(await getUrl(id));
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Could not open this link.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setFormError("");
    setMessage("");
    try {
      await deleteUrl(deleting.id);
      setDeleting(undefined);
      reset();
      setMessage("Short link deleted.");
      if (result?.content.length === 1 && page > 0) setPage(page - 1);
      else await load();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Could not delete this link.",
      );
    } finally {
      setBusy(false);
    }
  }

  const effectiveSearch = (externalSearch ? searchFilter : searchFilter || localSearch)
    .trim()
    .toLowerCase();

  const visibleUrls = useMemo(() => {
    const items = result?.content ?? [];
    return items.filter((url) => {
      const status = getLinkStatus(url);
      if (statusFilter !== "ALL" && status !== statusFilter) return false;
      if (!effectiveSearch) return true;
      return (
        url.alias.toLowerCase().includes(effectiveSearch) ||
        url.targetUrl.toLowerCase().includes(effectiveSearch)
      );
    });
  }, [result?.content, effectiveSearch, statusFilter]);

  if (signedOut) {
    return (
      <section className="surface" aria-labelledby="short-links-signed-out">
        <h1 id="short-links-signed-out" style={{ marginTop: 0, fontSize: 20 }}>
          Sign in to manage your short links
        </h1>
        <p style={{ color: "var(--text-secondary)" }}>
          Your links are private to your account.
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void load()}
        >
          Check session again
        </button>
      </section>
    );
  }

  const formKey = editing
    ? `edit:${editing.id}`
    : draft
      ? `draft:${draft.shareId ?? ""}:${draft.targetUrl}`
      : "new";

  return (
    <section aria-labelledby="short-links-title">
      <div className="page-header">
        <h1 id="short-links-title">Short links</h1>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            reset();
            target.current?.focus();
          }}
        >
          <Plus size={15} />
          <span>New link</span>
        </button>
      </div>

      <section
        className="surface"
        aria-labelledby="url-form-title"
        style={{ marginBottom: 20 }}
      >
        <h2
          id="url-form-title"
          style={{ margin: "0 0 4px", fontSize: 15.5, fontWeight: 600 }}
        >
          {editing ? `Edit /u/${editing.alias}` : "Create short link"}
        </h2>
        <p
          style={{
            margin: "0 0 16px",
            fontSize: 13,
            color: "var(--text-secondary)",
          }}
        >
          Choose an alias or leave it blank to generate one. Active links
          redirect publicly until they expire.
        </p>

        {!editing && draft && (
          <div
            className="status-banner"
            role="status"
            style={{ justifyContent: "space-between" }}
          >
            <span>
              Shortening{" "}
              <strong>{draft.shareLabel ?? "share link"}</strong> — destination
              pre-filled. Pick an alias or leave blank to auto-generate.
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={reset}
            >
              Clear
            </button>
          </div>
        )}

        {formError && <ErrorNotice message={formError} />}

        <form
          ref={form}
          key={formKey}
          onSubmit={(event) => void submit(event)}
        >
          <div className="field">
            <label htmlFor="url-target">Destination URL</label>
            <input
              ref={target}
              id="url-target"
              name="targetUrl"
              type="url"
              required
              maxLength={2048}
              defaultValue={editing?.targetUrl ?? draft?.targetUrl ?? ""}
              placeholder="https://example.com/your-long-link"
              aria-invalid={!!fieldErrors.targetUrl}
              aria-describedby={
                fieldErrors.targetUrl ? "url-target-error" : undefined
              }
            />
            {fieldErrors.targetUrl && (
              <span id="url-target-error" className="field-error">
                {fieldErrors.targetUrl}
              </span>
            )}
          </div>

          <div className="advanced-grid">
            <Field
              id="url-alias"
              name="alias"
              label="Alias (optional)"
              placeholder="custom-alias"
              maxLength={32}
              defaultValue={editing?.alias ?? ""}
              error={fieldErrors.alias}
            />
            <Field
              id="url-expiry"
              name="expiresAt"
              label="Expires at (optional, local time)"
              type="datetime-local"
              defaultValue={formatLocalDateTimeInput(editing?.expiresAt)}
              error={fieldErrors.expiresAt}
            />
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                fontSize: 13.5,
                cursor: "pointer",
              }}
            >
              <input
                name="active"
                type="checkbox"
                defaultChecked={editing?.active ?? true}
              />
              <span>Active</span>
            </label>

            <div style={{ display: "flex", gap: 8 }}>
              {editing && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={reset}
                >
                  Cancel edit
                </button>
              )}
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy}
              >
                {busy
                  ? "Saving…"
                  : editing
                    ? "Save changes"
                    : "Create link"}
              </button>
            </div>
          </div>
        </form>
      </section>

      {message && (
        <div className="status-banner" role="status">
          {message}
        </div>
      )}

      <div className="toolbar">
        <div className="toolbar-group">
          {!externalSearch && (
            <div className="search-input-wrap">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                className="search-input"
                aria-label="Search links"
                placeholder="Search links…"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
              />
            </div>
          )}
        </div>
        <div className="toolbar-group">
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "ALL" | LinkStatus)
            }
            style={{ width: "auto", minHeight: 34, padding: "4px 10px" }}
          >
            <option value="ALL">All statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="Expired">Expired</option>
          </select>
        </div>
      </div>

      {loading ? (
        <SkeletonRows count={4} />
      ) : error ? (
        <ErrorNotice message={error} retry={() => void load()} />
      ) : !result || result.content.length === 0 ? (
        <EmptyState
          icon={<Link2 size={18} />}
          title="No short links yet"
          description="Create your first short link above to generate a compact public redirect URL."
        />
      ) : visibleUrls.length === 0 ? (
        <EmptyState
          icon={<Search size={18} />}
          title="No matching short links"
          description="Try clearing your search term or status filter."
        />
      ) : (
        <>
          <div className="surface-flush" aria-label="Your short links">
            {visibleUrls.map((url) => {
              const status = getLinkStatus(url);
              const fullShortUrl = `${window.location.origin}/u/${url.alias}`;
              const displayShort = `${window.location.host}/u/${url.alias}`;
              return (
                <div key={url.id} className="short-link-row">
                  <div className="short-link-main">
                    <span className="row-icon" aria-hidden="true">
                      <Link2 size={15} />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <a
                        href={`/u/${url.alias}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="short-link-alias"
                      >
                        {displayShort}
                      </a>
                      <a
                        href={url.targetUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="short-link-target"
                      >
                        {url.targetUrl}
                      </a>
                      <span className="row-subtext">
                        {url.expiresAt
                          ? `Expires ${new Date(url.expiresAt).toLocaleString()}`
                          : "No expiry"}
                        {url.shareId ? ` · Share #${url.shareId}` : ""}
                      </span>
                    </div>
                  </div>

                  <div className="short-link-right">
                    <span
                      className={`status-dot ${
                        status === "Active"
                          ? "active"
                          : status === "Expired"
                            ? "expired"
                            : ""
                      }`}
                    >
                      {status}
                    </span>

                    <CopyButton
                      text={fullShortUrl}
                      label=""
                      ariaLabel={`Copy ${fullShortUrl}`}
                      className="btn btn-ghost btn-icon"
                    />

                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label={`QR code for ${url.alias}`}
                      onClick={() => setQrUrl(fullShortUrl)}
                    >
                      <QrCode size={15} />
                    </button>

                    <ActionMenu
                      label={`Actions for ${url.alias}`}
                      items={[
                        {
                          label: "Open redirect",
                          icon: <ExternalLink size={14} />,
                          href: `/u/${url.alias}`,
                        },
                        {
                          label: "Edit link",
                          icon: <Pencil size={14} />,
                          disabled: busy,
                          onClick: () => void details(url.id),
                        },
                        {
                          label: "Delete",
                          icon: <Trash2 size={14} />,
                          danger: true,
                          disabled: busy,
                          onClick: () => setDeleting(url),
                        },
                      ]}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="table-footer">
            <span>
              {visibleUrls.length}{" "}
              {visibleUrls.length === 1 ? "link" : "links"}
            </span>
            <div className="pager">
              <button
                type="button"
                className="btn btn-sm"
                disabled={page === 0 || busy}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>
              <span>
                Page {page + 1} of {result.totalPages}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                disabled={page + 1 >= result.totalPages || busy}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}

      <Dialog
        open={!!deleting}
        title="Delete short link?"
        onClose={() => setDeleting(undefined)}
      >
        <p style={{ marginTop: 0 }}>
          Delete <code>/u/{deleting?.alias}</code>? This cannot be undone and
          the short URL will stop redirecting immediately.
        </p>
        <button
          type="button"
          className="btn btn-danger-solid"
          disabled={busy}
          onClick={() => void remove()}
        >
          {busy ? "Deleting…" : "Confirm delete"}
        </button>
      </Dialog>

      <QrCodeModal
        url={qrUrl}
        title="Short link QR code"
        onClose={() => setQrUrl(null)}
      />
    </section>
  );
}
