import { useEffect, useState, type FormEvent } from "react";
import { Share2, SlidersHorizontal } from "lucide-react";
import { request } from "./api";
import {
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  SkeletonRows,
} from "./components";
import { formatLocalDateTimeInput } from "./format";

type Share = {
  id: number;
  fileId: number;
  policy: string;
  expiresAt: string | null;
  maxDownloads: number | null;
  downloadCount: number;
  revokedAt: string | null;
  codeEnabled: boolean;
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

export function ShareManager({ revision }: { revision?: number }) {
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<Page>();
  const [selected, setSelected] = useState<Share>();
  const [policy, setPolicy] = useState("PUBLIC");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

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
    void load();
  }, [page, revision]);

  async function select(id: number) {
    setBusy(true);
    setError("");
    setConfirm(false);
    try {
      const share = await request<Share>(`/api/shares/${id}`);
      setSelected(share);
      setPolicy(share.policy);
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
      setConfirm(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not revoke share.");
    } finally {
      setBusy(false);
    }
  }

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
          Credentials are revealed only at creation. Create a new share if a
          link or code is lost.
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
              {result.content.map((share) => {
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
                        File #{share.fileId}
                        {share.codeEnabled ? " · Code enabled" : ""}
                      </span>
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
              File #{selected.fileId} · Code{" "}
              {selected.codeEnabled ? "enabled" : "disabled"}
            </p>
            <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              Authorized download attempts: {selected.downloadCount}. Failed
              transfers also use a slot.
            </p>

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
    </section>
  );
}
