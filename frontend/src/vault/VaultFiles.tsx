import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import { ApiError } from "../api";
import { Dialog, ErrorNotice, Field, Loading } from "../components";
import {
  deleteFile,
  downloadFileUrl,
  listFiles,
  updateFile,
  uploadFile,
  type FilePage,
  type VaultFile,
} from "./api";
import "./vault.css";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function VaultFiles() {
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<FilePage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [editing, setEditing] = useState<VaultFile>();
  const [deleting, setDeleting] = useState<VaultFile>();
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setSignedOut(false);
    try {
      setResult(await listFiles(page));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setSignedOut(true);
      else setError(err instanceof Error ? err.message : "Could not load files.");
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleFiles(fileList: FileList | null) {
    const file = fileList?.[0];
    if (!file) return;
    setUploading(true);
    setProgress(0);
    setUploadError("");
    setStatusMessage("");
    try {
      const saved = await uploadFile(file, setProgress);
      setStatusMessage(`Uploaded ${saved.originalName}`);
      await load();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Could not upload file.");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void handleFiles(event.dataTransfer.files);
  }

  async function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const data = new FormData(event.currentTarget);
    const name = (data.get("originalName") as string) ?? "";
    const folderRaw = ((data.get("folderId") as string) ?? "").trim();
    setBusy(true);
    setUploadError("");
    try {
      const updated = await updateFile(editing.id, {
        originalName: name,
        folderId: folderRaw ? Number(folderRaw) : undefined,
        clearFolder: !folderRaw && editing.folderId !== null,
      });
      setEditing(undefined);
      setStatusMessage(`Updated ${updated.originalName}`);
      await load();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Could not update file.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setUploadError("");
    try {
      await deleteFile(deleting.id);
      setStatusMessage(`Deleted ${deleting.originalName}`);
      setDeleting(undefined);
      await load();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Could not delete file.");
    } finally {
      setBusy(false);
    }
  }

  if (signedOut) {
    return (
      <section className="panel">
        <h2>My vault</h2>
        <p>Sign in to upload and manage your private files.</p>
      </section>
    );
  }

  const quotaPct = result && result.quotaBytes > 0
    ? Math.min(100, Math.round((result.usedBytes / result.quotaBytes) * 100))
    : 0;

  return (
    <section className="panel vault-panel" aria-labelledby="vault-title">
      <div className="vault-header">
        <h2 id="vault-title">My vault</h2>
        {result && (
          <div className="quota-box" aria-label="Storage quota">
            <span>
              {formatBytes(result.usedBytes)} of {formatBytes(result.quotaBytes)} used ({quotaPct}%)
            </span>
            <progress max={100} value={quotaPct} />
          </div>
        )}
      </div>

      <div
        className={`dropzone${dragging ? " dragging" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <p>Drag and drop a file here, or choose one from your device.</p>
        <input
          ref={fileInput}
          type="file"
          aria-label="Choose file to upload"
          disabled={uploading}
          onChange={(e) => void handleFiles(e.target.files)}
        />
        {uploading && (
          <div className="upload-progress" role="status" aria-live="polite">
            <progress max={100} value={progress} />
            <span>Uploading… {progress}%</span>
          </div>
        )}
      </div>

      {statusMessage && <p className="connected" role="status">{statusMessage}</p>}
      {uploadError && <ErrorNotice message={uploadError} />}

      {loading ? (
        <Loading>Loading your files…</Loading>
      ) : error ? (
        <ErrorNotice message={error} retry={() => void load()} />
      ) : !result || result.content.length === 0 ? (
        <p>No files in your vault yet. Upload your first file above.</p>
      ) : (
        <>
          <ul className="file-list">
            {result.content.map((file) => (
              <li key={file.id} className="file-row">
                <div>
                  <strong>{file.originalName}</strong>
                  <span className="file-meta">
                    {formatBytes(file.sizeBytes)} · {file.contentType}
                    {file.folderId !== null ? ` · Folder #${file.folderId}` : ""}
                  </span>
                </div>
                <div className="file-actions">
                  <a href={downloadFileUrl(file.id)} download={file.originalName}>
                    Download
                  </a>
                  <button type="button" onClick={() => setEditing(file)}>
                    Rename / Move
                  </button>
                  <button type="button" onClick={() => setDeleting(file)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {result.totalPages > 1 && (
            <div className="pager">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </button>
              <span>
                Page {page + 1} of {result.totalPages}
              </span>
              <button
                type="button"
                disabled={page + 1 >= result.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}

      <Dialog open={!!editing} title="Rename or move file" onClose={() => setEditing(undefined)}>
        {editing && (
          <form onSubmit={(e) => void submitRename(e)} className="vault-form">
            <Field
              id="edit-file-name"
              name="originalName"
              label="File name"
              defaultValue={editing.originalName}
              required
            />
            <Field
              id="edit-folder-id"
              name="folderId"
              label="Folder ID (leave blank for root)"
              type="number"
              min={1}
              defaultValue={editing.folderId ?? ""}
            />
            <button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </form>
        )}
      </Dialog>

      <Dialog open={!!deleting} title="Delete file" onClose={() => setDeleting(undefined)}>
        {deleting && (
          <div>
            <p>Delete "{deleting.originalName}" permanently from your vault?</p>
            <button type="button" disabled={busy} onClick={() => void confirmDelete()}>
              {busy ? "Deleting…" : "Confirm delete"}
            </button>
          </div>
        )}
      </Dialog>
    </section>
  );
}
