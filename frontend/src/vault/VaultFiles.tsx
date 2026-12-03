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
  createFolder,
  deleteFile,
  deleteFolder,
  downloadFileUrl,
  listFiles,
  listFolders,
  updateFile,
  updateFolder,
  uploadFile,
  type FilePage,
  type FolderListing,
  type VaultFile,
  type VaultFolder,
} from "./api";
import "./vault.css";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function VaultFiles() {
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  const [folderListing, setFolderListing] = useState<FolderListing>();
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<FilePage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [editing, setEditing] = useState<VaultFile>();
  const [deleting, setDeleting] = useState<VaultFile>();
  const [editingFolder, setEditingFolder] = useState<VaultFolder>();
  const [deletingFolder, setDeletingFolder] = useState<VaultFolder>();
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setSignedOut(false);
    try {
      const [foldersRes, filesRes] = await Promise.all([
        listFolders(currentFolderId),
        listFiles(page, currentFolderId),
      ]);
      setFolderListing(foldersRes);
      setResult(filesRes);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setSignedOut(true);
      else setError(err instanceof Error ? err.message : "Could not load vault.");
    } finally {
      setLoading(false);
    }
  }, [currentFolderId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  function openFolder(folderId: number | null) {
    setCurrentFolderId(folderId);
    setPage(0);
    setActionError("");
    setStatusMessage("");
  }

  async function handleCreateFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setBusy(true);
    setActionError("");
    setStatusMessage("");
    try {
      const created = await createFolder(trimmed, currentFolderId);
      setNewFolderName("");
      setStatusMessage(`Created folder ${created.name}`);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not create folder.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFiles(fileList: FileList | null) {
    const file = fileList?.[0];
    if (!file) return;
    setUploading(true);
    setProgress(0);
    setActionError("");
    setStatusMessage("");
    try {
      const saved = await uploadFile(file, setProgress, currentFolderId);
      setStatusMessage(`Uploaded ${saved.originalName}`);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not upload file.");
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
    setActionError("");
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
      setActionError(err instanceof Error ? err.message : "Could not update file.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setActionError("");
    try {
      await deleteFile(deleting.id);
      setStatusMessage(`Deleted ${deleting.originalName}`);
      setDeleting(undefined);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete file.");
    } finally {
      setBusy(false);
    }
  }

  async function submitFolderEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingFolder) return;
    const data = new FormData(event.currentTarget);
    const name = (data.get("folderName") as string) ?? "";
    const parentRaw = ((data.get("parentId") as string) ?? "").trim();
    setBusy(true);
    setActionError("");
    try {
      const updated = await updateFolder(editingFolder.id, {
        name,
        parentId: parentRaw ? Number(parentRaw) : undefined,
        moveToRoot: !parentRaw && editingFolder.parentId !== null,
      });
      setEditingFolder(undefined);
      setStatusMessage(`Updated folder ${updated.name}`);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not update folder.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmFolderDelete() {
    if (!deletingFolder) return;
    setBusy(true);
    setActionError("");
    try {
      await deleteFolder(deletingFolder.id);
      setStatusMessage(`Deleted folder ${deletingFolder.name}`);
      setDeletingFolder(undefined);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete folder.");
      setDeletingFolder(undefined);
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
  const folders = folderListing?.folders ?? [];
  const breadcrumbs = folderListing?.breadcrumbs ?? [];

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

      <nav className="breadcrumbs" aria-label="Folder breadcrumbs">
        <button type="button" onClick={() => openFolder(null)}>
          Root
        </button>
        {breadcrumbs.map((crumb) => (
          <span key={crumb.id} className="crumb-sep">
            /{" "}
            <button type="button" onClick={() => openFolder(crumb.id)}>
              {crumb.name}
            </button>
          </span>
        ))}
      </nav>

      <form className="folder-create" onSubmit={(e) => void handleCreateFolder(e)}>
        <input
          type="text"
          aria-label="New folder name"
          placeholder="New folder name"
          value={newFolderName}
          onChange={(e) => setNewFolderName(e.target.value)}
        />
        <button type="submit" disabled={busy || !newFolderName.trim()}>
          Create folder
        </button>
      </form>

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
      {actionError && <ErrorNotice message={actionError} />}

      {loading ? (
        <Loading>Loading your vault…</Loading>
      ) : error ? (
        <ErrorNotice message={error} retry={() => void load()} />
      ) : folders.length === 0 && (!result || result.content.length === 0) ? (
        <p>This folder is empty. Create a subfolder or upload a file above.</p>
      ) : (
        <>
          {folders.length > 0 && (
            <ul className="file-list" aria-label="Folders">
              {folders.map((folder) => (
                <li key={folder.id} className="file-row folder-row">
                  <div>
                    <button
                      type="button"
                      className="folder-link"
                      onClick={() => openFolder(folder.id)}
                    >
                      📁 {folder.name}
                    </button>
                    <span className="file-meta">Folder #{folder.id}</span>
                  </div>
                  <div className="file-actions">
                    <button type="button" onClick={() => setEditingFolder(folder)}>
                      Rename / Move folder
                    </button>
                    <button type="button" onClick={() => setDeletingFolder(folder)}>
                      Delete folder
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {result && result.content.length > 0 && (
            <>
              <ul className="file-list" aria-label="Files">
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

      <Dialog open={!!editingFolder} title="Rename or move folder" onClose={() => setEditingFolder(undefined)}>
        {editingFolder && (
          <form onSubmit={(e) => void submitFolderEdit(e)} className="vault-form">
            <Field
              id="edit-folder-name"
              name="folderName"
              label="Folder name"
              defaultValue={editingFolder.name}
              required
            />
            <Field
              id="edit-parent-id"
              name="parentId"
              label="Parent folder ID (leave blank for root)"
              type="number"
              min={1}
              defaultValue={editingFolder.parentId ?? ""}
            />
            <button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save folder"}
            </button>
          </form>
        )}
      </Dialog>

      <Dialog open={!!deletingFolder} title="Delete folder" onClose={() => setDeletingFolder(undefined)}>
        {deletingFolder && (
          <div>
            <p>Delete empty folder "{deletingFolder.name}"?</p>
            <button type="button" disabled={busy} onClick={() => void confirmFolderDelete()}>
              {busy ? "Deleting…" : "Confirm folder delete"}
            </button>
          </div>
        )}
      </Dialog>
    </section>
  );
}
