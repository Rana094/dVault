import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  List,
  Pencil,
  Search,
  Share2,
  Trash2,
  Upload,
  UploadCloud,
  Users,
} from "lucide-react";
import { ApiError } from "../api";
import {
  ActionMenu,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FileTypeIcon,
  SkeletonRows,
  type MenuItem,
} from "../components";
import { formatBytes, formatShortDate } from "../format";
import {
  createFolder,
  deleteFile,
  deleteFolder,
  downloadFileUrl,
  downloadSharedFileUrl,
  grantPermission,
  listFiles,
  listFolders,
  listPermissions,
  listSharedFiles,
  revokePermission,
  updateFile,
  updateFolder,
  uploadFile,
  type FilePage,
  type FilePermission,
  type FolderListing,
  type SharedFilePage,
  type VaultFile,
  type VaultFolder,
} from "./api";

type SortKey = "name" | "date" | "size";

type FolderChildrenState = {
  loading: boolean;
  error?: string;
  folders: VaultFolder[];
  files: VaultFile[];
  totalFiles: number;
};

function sortFolders(list: VaultFolder[], sortKey: SortKey): VaultFolder[] {
  return [...list].sort((a, b) =>
    sortKey === "date"
      ? Date.parse(b.createdAt) - Date.parse(a.createdAt)
      : a.name.localeCompare(b.name),
  );
}

function sortFiles(list: VaultFile[], sortKey: SortKey): VaultFile[] {
  return [...list].sort((a, b) => {
    if (sortKey === "size") return b.sizeBytes - a.sizeBytes;
    if (sortKey === "date")
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    return a.originalName.localeCompare(b.originalName);
  });
}

function TreeGuides({ depth }: { depth: number }) {
  if (depth <= 0) return null;
  return (
    <span className="tree-indent" aria-hidden="true">
      {Array.from({ length: depth }, (_, i) => (
        <span
          key={i}
          className={`tree-guide${i === depth - 1 ? " last" : ""}`}
        />
      ))}
    </span>
  );
}

function DisclosureTriangle({ expanded }: { expanded: boolean }) {
  return (
    <svg
      width="9"
      height="9"
      viewBox="0 0 10 10"
      aria-hidden="true"
      className={`tree-triangle${expanded ? " expanded" : ""}`}
    >
      <path d="M2.5 1.2L8.5 5L2.5 8.8Z" fill="currentColor" />
    </svg>
  );
}

function formatFolderSummary(state?: FolderChildrenState): string {
  if (!state || state.loading || state.error) return "";
  const parts: string[] = [];
  if (state.folders.length > 0) {
    parts.push(
      `${state.folders.length} ${state.folders.length === 1 ? "folder" : "folders"}`,
    );
  }
  if (state.totalFiles > 0) {
    parts.push(
      `${state.totalFiles} ${state.totalFiles === 1 ? "file" : "files"}`,
    );
  }
  return parts.length > 0 ? parts.join(" · ") : "Empty";
}

export function VaultFiles({
  initialView = "mine",
  searchFilter = "",
  externalSearch = false,
  onShareFile,
  onStorageChanged,
}: {
  initialView?: "mine" | "shared";
  searchFilter?: string;
  externalSearch?: boolean;
  onShareFile?: (fileId: number) => void;
  onStorageChanged?: () => void;
} = {}) {
  const [view, setView] = useState<"mine" | "shared">(initialView);
  const [tabFilter, setTabFilter] = useState<"all" | "folders">("all");
  const [displayMode, setDisplayMode] = useState<"list" | "grid">("list");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [localSearch, setLocalSearch] = useState("");
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  const [folderListing, setFolderListing] = useState<FolderListing>();
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<FilePage>();
  const [sharedPage, setSharedPage] = useState(0);
  const [sharedResult, setSharedResult] = useState<SharedFilePage>();
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [childrenByFolder, setChildrenByFolder] = useState<
    Record<number, FolderChildrenState>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderParent, setNewFolderParent] = useState<{
    id: number | null;
    path: string;
  } | null>(null);
  const [editing, setEditing] = useState<VaultFile>();
  const [deleting, setDeleting] = useState<VaultFile>();
  const [editingFolder, setEditingFolder] = useState<VaultFolder>();
  const [deletingFolder, setDeletingFolder] = useState<VaultFolder>();
  const [sharingFile, setSharingFile] = useState<VaultFile>();
  const [permissions, setPermissions] = useState<FilePermission[]>([]);
  const [grantEmail, setGrantEmail] = useState("");
  const [permissionError, setPermissionError] = useState("");
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadTargetFolderIdRef = useRef<number | null>(null);
  const expandedIdsRef = useRef<Set<number>>(expandedIds);
  expandedIdsRef.current = expandedIds;

  const loadFolderChildren = useCallback(
    async (folderId: number): Promise<VaultFolder[]> => {
      setChildrenByFolder((prev) => ({
        ...prev,
        [folderId]: {
          loading: true,
          folders: prev[folderId]?.folders ?? [],
          files: prev[folderId]?.files ?? [],
          totalFiles: prev[folderId]?.totalFiles ?? 0,
        },
      }));
      try {
        const [subFolders, firstFilesPage] = await Promise.all([
          listFolders(folderId),
          listFiles(0, folderId),
        ]);
        let allFiles = firstFilesPage.content;
        const maxExtraPages = Math.min(firstFilesPage.totalPages - 1, 9);
        if (maxExtraPages > 0) {
          const restPages = await Promise.all(
            Array.from({ length: maxExtraPages }, (_, idx) =>
              listFiles(idx + 1, folderId),
            ),
          );
          allFiles = [
            ...allFiles,
            ...restPages.flatMap((pageRes) => pageRes.content),
          ];
        }
        setChildrenByFolder((prev) => ({
          ...prev,
          [folderId]: {
            loading: false,
            folders: subFolders.folders,
            files: allFiles,
            totalFiles: firstFilesPage.totalElements,
          },
        }));
        return subFolders.folders;
      } catch (err) {
        setChildrenByFolder((prev) => ({
          ...prev,
          [folderId]: {
            loading: false,
            error:
              err instanceof Error
                ? err.message
                : "Could not load folder contents.",
            folders: [],
            files: [],
            totalFiles: 0,
          },
        }));
        return [];
      }
    },
    [],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setSignedOut(false);
    try {
      if (view === "shared") {
        setSharedResult(await listSharedFiles(sharedPage));
      } else {
        const [foldersRes, filesRes] = await Promise.all([
          listFolders(currentFolderId),
          listFiles(page, currentFolderId),
        ]);
        setFolderListing(foldersRes);
        setResult(filesRes);
        const openIds = Array.from(expandedIdsRef.current);
        if (openIds.length > 0) {
          void Promise.all(openIds.map((id) => loadFolderChildren(id)));
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setSignedOut(true);
      else
        setError(err instanceof Error ? err.message : "Could not load vault.");
    } finally {
      setLoading(false);
    }
  }, [currentFolderId, page, sharedPage, view, loadFolderChildren]);

  useEffect(() => {
    void load();
  }, [load]);

  function openFolder(folderId: number | null) {
    setCurrentFolderId(folderId);
    setPage(0);
    setExpandedIds(new Set());
    setChildrenByFolder({});
    setActionError("");
    setStatusMessage("");
  }

  function toggleExpand(folderId: number) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
        void loadFolderChildren(folderId);
      }
      return next;
    });
  }

  async function expandRecursive(
    folders: VaultFolder[],
    depth: number,
  ): Promise<void> {
    if (folders.length === 0 || depth > 5) return;
    setExpandedIds((prev) => {
      const next = new Set(prev);
      for (const folder of folders) next.add(folder.id);
      return next;
    });
    const childLists = await Promise.all(
      folders.map((folder) => loadFolderChildren(folder.id)),
    );
    const nextLevel = childLists.flat();
    if (nextLevel.length > 0) {
      await expandRecursive(nextLevel, depth + 1);
    }
  }

  function toggleExpandAll(topFolders: VaultFolder[]) {
    if (topFolders.length === 0) return;
    const allExpanded = topFolders.every((f) => expandedIds.has(f.id));
    if (allExpanded) {
      setExpandedIds(new Set());
    } else {
      void expandRecursive(topFolders, 0);
    }
  }

  function openNewFolderDialog(target?: { id: number | null; path: string }) {
    setNewFolderName("");
    setNewFolderParent(target ?? null);
    setNewFolderOpen(true);
  }

  async function handleCreateFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    const targetParentId = newFolderParent
      ? newFolderParent.id
      : currentFolderId;
    setBusy(true);
    setActionError("");
    setStatusMessage("");
    try {
      const created = await createFolder(trimmed, targetParentId);
      setNewFolderName("");
      setNewFolderParent(null);
      setNewFolderOpen(false);
      setStatusMessage(`Created folder ${created.name}`);
      if (targetParentId !== null && targetParentId !== currentFolderId) {
        setExpandedIds((prev) => {
          const next = new Set(prev);
          next.add(targetParentId);
          return next;
        });
        await loadFolderChildren(targetParentId);
      } else {
        await load();
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not create folder.",
      );
    } finally {
      setBusy(false);
    }
  }

  function triggerUpload(targetFolderId: number | null = currentFolderId) {
    uploadTargetFolderIdRef.current = targetFolderId;
    fileInput.current?.click();
  }

  async function handleFiles(
    fileList: FileList | null,
    explicitFolderId?: number | null,
  ) {
    const file = fileList?.[0];
    if (!file) return;
    const targetFolderId =
      explicitFolderId !== undefined
        ? explicitFolderId
        : uploadTargetFolderIdRef.current !== null
          ? uploadTargetFolderIdRef.current
          : currentFolderId;
    uploadTargetFolderIdRef.current = null;
    setUploading(true);
    setProgress(0);
    setActionError("");
    setStatusMessage("");
    try {
      const saved = await uploadFile(file, setProgress, targetFolderId);
      setStatusMessage(`Uploaded ${saved.originalName}`);
      if (targetFolderId !== null && targetFolderId !== currentFolderId) {
        setExpandedIds((prev) => {
          const next = new Set(prev);
          next.add(targetFolderId);
          return next;
        });
      }
      await load();
      onStorageChanged?.();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not upload file.",
      );
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void handleFiles(event.dataTransfer.files, currentFolderId);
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
      setActionError(
        err instanceof Error ? err.message : "Could not update file.",
      );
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
      onStorageChanged?.();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not delete file.",
      );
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
      setActionError(
        err instanceof Error ? err.message : "Could not update folder.",
      );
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
      setExpandedIds((prev) => {
        const next = new Set(prev);
        next.delete(deletingFolder.id);
        return next;
      });
      setStatusMessage(`Deleted folder ${deletingFolder.name}`);
      setDeletingFolder(undefined);
      await load();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not delete folder.",
      );
      setDeletingFolder(undefined);
    } finally {
      setBusy(false);
    }
  }

  async function openPermissions(file: VaultFile) {
    setSharingFile(file);
    setPermissionError("");
    setGrantEmail("");
    setBusy(true);
    try {
      setPermissions(await listPermissions(file.id));
    } catch (err) {
      setPermissions([]);
      setPermissionError(
        err instanceof Error ? err.message : "Could not load permissions.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleGrant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sharingFile || !grantEmail.trim()) return;
    setBusy(true);
    setPermissionError("");
    try {
      const created = await grantPermission(sharingFile.id, grantEmail.trim());
      setPermissions((prev) => [...prev, created]);
      setGrantEmail("");
    } catch (err) {
      setPermissionError(
        err instanceof Error ? err.message : "Could not grant permission.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(granteeId: number) {
    if (!sharingFile) return;
    setBusy(true);
    setPermissionError("");
    try {
      await revokePermission(sharingFile.id, granteeId);
      setPermissions((prev) => prev.filter((p) => p.granteeId !== granteeId));
    } catch (err) {
      setPermissionError(
        err instanceof Error ? err.message : "Could not revoke permission.",
      );
    } finally {
      setBusy(false);
    }
  }

  const effectiveSearch = (
    externalSearch ? searchFilter : searchFilter || localSearch
  )
    .trim()
    .toLowerCase();
  const breadcrumbs = folderListing?.breadcrumbs ?? [];
  const currentPathLabel = useMemo(() => {
    if (breadcrumbs.length === 0) return "Root";
    return `Root / ${breadcrumbs.map((b) => b.name).join(" / ")}`;
  }, [breadcrumbs]);

  const visibleFolders = useMemo(() => {
    const list = folderListing?.folders ?? [];
    const filtered = effectiveSearch
      ? list.filter((f) => {
          if (f.name.toLowerCase().includes(effectiveSearch)) return true;
          const loaded = childrenByFolder[f.id];
          if (!loaded) return false;
          return (
            loaded.folders.some((sf) =>
              sf.name.toLowerCase().includes(effectiveSearch),
            ) ||
            loaded.files.some(
              (file) =>
                file.originalName.toLowerCase().includes(effectiveSearch) ||
                file.contentType.toLowerCase().includes(effectiveSearch),
            )
          );
        })
      : list;
    return sortFolders(filtered, sortKey);
  }, [folderListing?.folders, childrenByFolder, effectiveSearch, sortKey]);

  const visibleFiles = useMemo(() => {
    if (tabFilter === "folders") return [];
    const list = result?.content ?? [];
    const filtered = effectiveSearch
      ? list.filter(
          (f) =>
            f.originalName.toLowerCase().includes(effectiveSearch) ||
            f.contentType.toLowerCase().includes(effectiveSearch),
        )
      : list;
    return sortFiles(filtered, sortKey);
  }, [result?.content, effectiveSearch, sortKey, tabFilter]);

  const visibleShared = useMemo(() => {
    const list = [...(sharedResult?.content ?? [])];
    const filtered = effectiveSearch
      ? list.filter(
          (f) =>
            f.originalName.toLowerCase().includes(effectiveSearch) ||
            f.ownerEmail.toLowerCase().includes(effectiveSearch),
        )
      : list;
    filtered.sort((a, b) => {
      if (sortKey === "size") return b.sizeBytes - a.sizeBytes;
      if (sortKey === "date")
        return Date.parse(b.sharedAt) - Date.parse(a.sharedAt);
      return a.originalName.localeCompare(b.originalName);
    });
    return filtered;
  }, [sharedResult?.content, effectiveSearch, sortKey]);

  const knownFolderOptions = useMemo(() => {
    const entries: { id: number; path: string }[] = [];
    const seen = new Set<number>();

    function collect(folders: VaultFolder[], parentPath: string) {
      for (const folder of sortFolders(folders, "name")) {
        if (seen.has(folder.id)) continue;
        seen.add(folder.id);
        const path = `${parentPath} / ${folder.name}`;
        entries.push({ id: folder.id, path });
        const children = childrenByFolder[folder.id];
        if (children && children.folders.length > 0) {
          collect(children.folders, path);
        }
      }
    }

    collect(folderListing?.folders ?? [], currentPathLabel);
    return entries;
  }, [folderListing?.folders, childrenByFolder, currentPathLabel]);

  function folderMenuItems(folder: VaultFolder, folderPath: string): MenuItem[] {
    return [
      {
        label: "Open folder",
        icon: <FolderOpen size={14} />,
        onClick: () => openFolder(folder.id),
      },
      {
        label: "New subfolder",
        icon: <FolderPlus size={14} />,
        onClick: () => openNewFolderDialog({ id: folder.id, path: folderPath }),
      },
      {
        label: "Upload file here",
        icon: <Upload size={14} />,
        onClick: () => triggerUpload(folder.id),
      },
      {
        label: "Rename / Move folder",
        icon: <Pencil size={14} />,
        onClick: () => setEditingFolder(folder),
      },
      {
        label: "Delete folder",
        icon: <Trash2 size={14} />,
        danger: true,
        onClick: () => setDeletingFolder(folder),
      },
    ];
  }

  function fileMenuItems(file: VaultFile): MenuItem[] {
    const items: MenuItem[] = [
      {
        label: "Download",
        icon: <Download size={14} />,
        href: downloadFileUrl(file.id),
        download: file.originalName,
      },
    ];
    if (onShareFile) {
      items.push({
        label: "Create share link",
        icon: <Share2 size={14} />,
        onClick: () => onShareFile(file.id),
      });
    }
    items.push(
      {
        label: "Permissions",
        icon: <Users size={14} />,
        onClick: () => void openPermissions(file),
      },
      {
        label: "Rename / Move",
        icon: <Pencil size={14} />,
        onClick: () => setEditing(file),
      },
      {
        label: "Delete",
        icon: <Trash2 size={14} />,
        danger: true,
        onClick: () => setDeleting(file),
      },
    );
    return items;
  }

  function renderFileRow(file: VaultFile, depth: number, locationPath: string) {
    return (
      <tr key={`file-${depth}-${file.id}`}>
        <td>
          <div className="tree-row-cell">
            <TreeGuides depth={depth} />
            <span className="tree-spacer" aria-hidden="true" />
            <FileTypeIcon
              name={file.originalName}
              contentType={file.contentType}
            />
            <div className="tree-node-text">
              <span style={{ fontWeight: 500, overflowWrap: "anywhere" }}>
                {file.originalName}
              </span>
              <span className="row-subtext">
                {depth > 0 || effectiveSearch
                  ? `${locationPath} · ${file.contentType}`
                  : file.contentType}
              </span>
            </div>
          </div>
        </td>
        <td>{formatShortDate(file.createdAt)}</td>
        <td>{formatBytes(file.sizeBytes)}</td>
        <td className="table-actions-cell">
          <ActionMenu
            label={`Actions for ${file.originalName}`}
            items={fileMenuItems(file)}
          />
        </td>
      </tr>
    );
  }

  function renderFolderTree(
    folder: VaultFolder,
    depth: number,
    parentPath: string,
  ): ReactNode {
    const isExpanded = expandedIds.has(folder.id);
    const childState = childrenByFolder[folder.id];
    const folderPath = `${parentPath} / ${folder.name}`;
    const summaryText = formatFolderSummary(childState);

    const nestedFolders = childState
      ? sortFolders(
          effectiveSearch
            ? childState.folders.filter((sf) =>
                sf.name.toLowerCase().includes(effectiveSearch),
              )
            : childState.folders,
          sortKey,
        )
      : [];
    const nestedFiles =
      childState && tabFilter !== "folders"
        ? sortFiles(
            effectiveSearch
              ? childState.files.filter(
                  (file) =>
                    file.originalName.toLowerCase().includes(effectiveSearch) ||
                    file.contentType.toLowerCase().includes(effectiveSearch),
                )
              : childState.files,
            sortKey,
          )
        : [];

    return (
      <Fragment key={`folder-${depth}-${folder.id}`}>
        <tr
          className="tree-folder-row"
          onClick={() => toggleExpand(folder.id)}
          onDoubleClick={() => openFolder(folder.id)}
        >
          <td>
            <div className="tree-row-cell">
              <TreeGuides depth={depth} />
              <button
                type="button"
                className="tree-toggle"
                aria-expanded={isExpanded}
                aria-label={
                  isExpanded
                    ? `Collapse folder ${folder.name}`
                    : `Expand folder ${folder.name}`
                }
                onClick={(event) => {
                  event.stopPropagation();
                  toggleExpand(folder.id);
                }}
              >
                <DisclosureTriangle expanded={isExpanded} />
              </button>
              <FileTypeIcon name={folder.name} isFolder isOpen={isExpanded} />
              <div className="tree-node-text">
                <div className="tree-node-head">
                  <button
                    type="button"
                    className="row-title-btn"
                    aria-expanded={isExpanded}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleExpand(folder.id);
                    }}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      openFolder(folder.id);
                    }}
                  >
                    {folder.name}
                  </button>
                  {summaryText && (
                    <span className="tree-count">{summaryText}</span>
                  )}
                </div>
                {(depth > 0 || effectiveSearch) && (
                  <span className="row-subtext">{folderPath}</span>
                )}
              </div>
            </div>
          </td>
          <td>{formatShortDate(folder.createdAt)}</td>
          <td>—</td>
          <td
            className="table-actions-cell"
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <ActionMenu
              label={`Actions for folder ${folder.name}`}
              items={folderMenuItems(folder, folderPath)}
            />
          </td>
        </tr>

        {isExpanded && (
          <>
            {childState?.loading ? (
              <tr className="tree-meta-row">
                <td colSpan={4}>
                  <div className="tree-row-cell">
                    <TreeGuides depth={depth + 1} />
                    <span className="tree-spacer" aria-hidden="true" />
                    <span>Loading {folder.name}…</span>
                  </div>
                </td>
              </tr>
            ) : childState?.error ? (
              <tr className="tree-meta-row">
                <td colSpan={4}>
                  <div className="tree-row-cell">
                    <TreeGuides depth={depth + 1} />
                    <span className="tree-spacer" aria-hidden="true" />
                    <span>{childState.error}</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void loadFolderChildren(folder.id)}
                    >
                      Retry
                    </button>
                  </div>
                </td>
              </tr>
            ) : nestedFolders.length === 0 && nestedFiles.length === 0 ? (
              <tr className="tree-meta-row">
                <td colSpan={4}>
                  <div className="tree-row-cell">
                    <TreeGuides depth={depth + 1} />
                    <span className="tree-spacer" aria-hidden="true" />
                    <span>
                      {effectiveSearch
                        ? "No matching items in this folder."
                        : "Empty folder"}
                    </span>
                  </div>
                </td>
              </tr>
            ) : (
              <>
                {nestedFolders.map((sub) =>
                  renderFolderTree(sub, depth + 1, folderPath),
                )}
                {nestedFiles.map((file) =>
                  renderFileRow(file, depth + 1, folderPath),
                )}
                {childState &&
                  tabFilter !== "folders" &&
                  childState.totalFiles > childState.files.length && (
                    <tr className="tree-meta-row">
                      <td colSpan={4}>
                        <div className="tree-row-cell">
                          <TreeGuides depth={depth + 1} />
                          <span className="tree-spacer" aria-hidden="true" />
                          <button
                            type="button"
                            className="row-title-btn"
                            style={{ fontSize: 12.5, color: "var(--accent)" }}
                            onClick={() => openFolder(folder.id)}
                          >
                            Open {folder.name} to view all{" "}
                            {childState.totalFiles} files…
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
              </>
            )}
          </>
        )}
      </Fragment>
    );
  }

  if (signedOut) {
    return (
      <section className="surface" aria-labelledby="vault-signed-out">
        <h1 id="vault-signed-out" style={{ marginTop: 0, fontSize: 20 }}>
          My files
        </h1>
        <p style={{ color: "var(--text-secondary)", marginBottom: 0 }}>
          Sign in to upload and manage your private files.
        </p>
      </section>
    );
  }

  const quotaPct =
    result && result.quotaBytes > 0
      ? Math.min(100, Math.round((result.usedBytes / result.quotaBytes) * 100))
      : 0;
  const totalShown = visibleFolders.length + visibleFiles.length;
  const allTopExpanded =
    visibleFolders.length > 0 &&
    visibleFolders.every((f) => expandedIds.has(f.id));

  return (
    <section aria-labelledby="vault-title">
      <div className="page-header">
        <div>
          <h1 id="vault-title">
            {view === "shared" ? "Shared with me" : "My files"}
          </h1>
          {view === "mine" && result && (
            <span className="row-subtext" aria-label="Storage quota">
              {formatBytes(result.usedBytes)} of {formatBytes(result.quotaBytes)}{" "}
              used ({quotaPct}%)
            </span>
          )}
        </div>

        {view === "mine" && (
          <div className="page-header-actions">
            <button
              type="button"
              className="btn"
              onClick={() => openNewFolderDialog()}
            >
              <FolderPlus size={15} />
              <span>New folder</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={uploading}
              onClick={() => triggerUpload(currentFolderId)}
            >
              <Upload size={15} />
              <span>{uploading ? `Uploading ${progress}%` : "Upload"}</span>
            </button>
          </div>
        )}
      </div>

      <div className="underline-tabs" role="tablist" aria-label="File views">
        <button
          type="button"
          role="tab"
          aria-selected={view === "mine" && tabFilter === "all"}
          onClick={() => {
            setView("mine");
            setTabFilter("all");
          }}
        >
          All files
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "mine" && tabFilter === "folders"}
          onClick={() => {
            setView("mine");
            setTabFilter("folders");
          }}
        >
          Folders
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "shared"}
          onClick={() => setView("shared")}
        >
          Shared with me
        </button>
      </div>

      {view === "shared" ? (
        <>
          <div className="toolbar">
            <div className="toolbar-group">
              {!externalSearch && (
                <div className="search-input-wrap">
                  <Search size={14} aria-hidden="true" />
                  <input
                    type="search"
                    className="search-input"
                    aria-label="Filter shared files"
                    placeholder="Filter shared files…"
                    value={localSearch}
                    onChange={(e) => setLocalSearch(e.target.value)}
                  />
                </div>
              )}
            </div>
            <div className="toolbar-group">
              <select
                aria-label="Sort shared files"
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                style={{ width: "auto", minHeight: 34, padding: "4px 10px" }}
              >
                <option value="name">Sort: Name</option>
                <option value="date">Sort: Date shared</option>
                <option value="size">Sort: Size</option>
              </select>
            </div>
          </div>

          {loading ? (
            <SkeletonRows count={4} />
          ) : error ? (
            <ErrorNotice message={error} retry={() => void load()} />
          ) : !sharedResult || sharedResult.content.length === 0 ? (
            <EmptyState
              icon={<Users size={18} />}
              title="No files shared with you"
              description="When another user grants your account read access to a file, it will appear here."
            />
          ) : visibleShared.length === 0 ? (
            <EmptyState
              icon={<Search size={18} />}
              title="No matching shared files"
              description="Try clearing your search filter to view all files shared with you."
            />
          ) : (
            <>
              <div className="data-table-wrap">
                <table className="data-table" aria-label="Shared files">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Shared by</th>
                      <th>Shared</th>
                      <th>Size</th>
                      <th className="table-actions-cell">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleShared.map((file) => (
                      <tr key={file.id}>
                        <td>
                          <div className="row-name-cell">
                            <FileTypeIcon
                              name={file.originalName}
                              contentType={file.contentType}
                            />
                            <div>
                              <span style={{ fontWeight: 500 }}>
                                {file.originalName}
                              </span>
                              <span className="row-subtext">
                                {file.permission}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td>{file.ownerEmail}</td>
                        <td>{formatShortDate(file.sharedAt)}</td>
                        <td>{formatBytes(file.sizeBytes)}</td>
                        <td className="table-actions-cell">
                          <a
                            href={downloadSharedFileUrl(file.id)}
                            download={file.originalName}
                            className="btn btn-sm"
                          >
                            <Download size={14} />
                            <span>Download</span>
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {sharedResult.totalPages > 1 && (
                <div className="table-footer">
                  <span>{visibleShared.length} items</span>
                  <div className="pager">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={sharedPage === 0}
                      onClick={() => setSharedPage((p) => Math.max(0, p - 1))}
                    >
                      Previous
                    </button>
                    <span>
                      Page {sharedPage + 1} of {sharedResult.totalPages}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={sharedPage + 1 >= sharedResult.totalPages}
                      onClick={() => setSharedPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <nav className="breadcrumbs" aria-label="Folder breadcrumbs">
            <button type="button" onClick={() => openFolder(null)}>
              Root
            </button>
            {breadcrumbs.map((crumb) => (
              <span key={crumb.id} className="crumb-sep">
                <ChevronRight size={13} aria-hidden="true" />
                <button type="button" onClick={() => openFolder(crumb.id)}>
                  {crumb.name}
                </button>
              </span>
            ))}
          </nav>

          <div
            className={`dropzone${dragging ? " dragging" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <div className="dropzone-copy">
              <UploadCloud size={17} aria-hidden="true" />
              <span>
                Drag and drop a file here to upload into{" "}
                <strong>{currentPathLabel}</strong>, or choose one from your
                device.
              </span>
            </div>
            <div>
              <input
                ref={fileInput}
                type="file"
                className="sr-only"
                aria-label="Choose file to upload"
                disabled={uploading}
                onChange={(e) => void handleFiles(e.target.files)}
              />
              <button
                type="button"
                className="btn btn-sm"
                disabled={uploading}
                onClick={() => triggerUpload(currentFolderId)}
              >
                Choose file
              </button>
            </div>
            {uploading && (
              <div className="upload-progress" role="status" aria-live="polite">
                <progress max={100} value={progress} />
                <span>Uploading… {progress}%</span>
              </div>
            )}
          </div>

          <div className="toolbar">
            <div className="toolbar-group">
              {!externalSearch && (
                <div className="search-input-wrap">
                  <Search size={14} aria-hidden="true" />
                  <input
                    type="search"
                    className="search-input"
                    aria-label="Filter files and folders"
                    placeholder="Filter this folder…"
                    value={localSearch}
                    onChange={(e) => setLocalSearch(e.target.value)}
                  />
                </div>
              )}
            </div>
            <div className="toolbar-group">
              {displayMode === "list" && visibleFolders.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => toggleExpandAll(visibleFolders)}
                >
                  {allTopExpanded ? (
                    <>
                      <ChevronsDownUp size={14} />
                      <span>Collapse all</span>
                    </>
                  ) : (
                    <>
                      <ChevronsUpDown size={14} />
                      <span>Expand all</span>
                    </>
                  )}
                </button>
              )}
              <select
                aria-label="Sort items"
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                style={{ width: "auto", minHeight: 34, padding: "4px 10px" }}
              >
                <option value="name">Sort: Name</option>
                <option value="date">Sort: Modified</option>
                <option value="size">Sort: Size</option>
              </select>
              <button
                type="button"
                className={`btn btn-icon${displayMode === "list" ? " btn-primary" : ""}`}
                aria-label="List view"
                aria-pressed={displayMode === "list"}
                onClick={() => setDisplayMode("list")}
              >
                <List size={15} />
              </button>
              <button
                type="button"
                className={`btn btn-icon${displayMode === "grid" ? " btn-primary" : ""}`}
                aria-label="Grid view"
                aria-pressed={displayMode === "grid"}
                onClick={() => setDisplayMode("grid")}
              >
                <LayoutGrid size={15} />
              </button>
            </div>
          </div>

          {statusMessage && (
            <div className="status-banner" role="status">
              {statusMessage}
            </div>
          )}
          {actionError && <ErrorNotice message={actionError} />}

          {loading ? (
            <SkeletonRows count={5} />
          ) : error ? (
            <ErrorNotice message={error} retry={() => void load()} />
          ) : (folderListing?.folders.length ?? 0) === 0 &&
            (!result || result.content.length === 0) ? (
            <EmptyState
              icon={<FolderOpen size={18} />}
              title="This folder is empty"
              description="Upload a file or create a subfolder to organize your vault."
              action={
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => openNewFolderDialog()}
                  >
                    <FolderPlus size={14} />
                    <span>New folder</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => triggerUpload(currentFolderId)}
                  >
                    <Upload size={14} />
                    <span>Upload file</span>
                  </button>
                </div>
              }
            />
          ) : totalShown === 0 ? (
            <EmptyState
              icon={<Search size={18} />}
              title="No matching items"
              description="Adjust your search filter or switch back to All files."
            />
          ) : displayMode === "grid" ? (
            <div className="file-grid" aria-label="Files and folders">
              {visibleFolders.map((folder) => (
                <div key={`folder-${folder.id}`} className="file-grid-card">
                  <div className="file-grid-top">
                    <FileTypeIcon name={folder.name} isFolder />
                    <ActionMenu
                      label={`Actions for folder ${folder.name}`}
                      items={folderMenuItems(
                        folder,
                        `${currentPathLabel} / ${folder.name}`,
                      )}
                    />
                  </div>
                  <button
                    type="button"
                    className="row-title-btn"
                    onClick={() => openFolder(folder.id)}
                  >
                    {folder.name}
                  </button>
                  <span className="row-subtext">
                    {currentPathLabel} / {folder.name} ·{" "}
                    {formatShortDate(folder.createdAt)}
                  </span>
                </div>
              ))}
              {visibleFiles.map((file) => (
                <div key={`file-${file.id}`} className="file-grid-card">
                  <div className="file-grid-top">
                    <FileTypeIcon
                      name={file.originalName}
                      contentType={file.contentType}
                    />
                    <ActionMenu
                      label={`Actions for ${file.originalName}`}
                      items={fileMenuItems(file)}
                    />
                  </div>
                  <span style={{ fontWeight: 500, overflowWrap: "anywhere" }}>
                    {file.originalName}
                  </span>
                  <span className="row-subtext">
                    {currentPathLabel} · {formatBytes(file.sizeBytes)} ·{" "}
                    {formatShortDate(file.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="data-table-wrap">
              <table
                className="data-table tree-table"
                aria-label="Files and folders"
              >
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Modified</th>
                    <th>Size</th>
                    <th className="table-actions-cell">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleFolders.map((folder) =>
                    renderFolderTree(folder, 0, currentPathLabel),
                  )}
                  {visibleFiles.map((file) =>
                    renderFileRow(file, 0, currentPathLabel),
                  )}
                </tbody>
              </table>
            </div>
          )}

          {result && (
            <div className="table-footer">
              <span>
                {totalShown} {totalShown === 1 ? "item" : "items"}
              </span>
              {result.totalPages > 1 && (
                <div className="pager">
                  <button
                    type="button"
                    className="btn btn-sm"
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
                    className="btn btn-sm"
                    disabled={page + 1 >= result.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          )}

          <Dialog
            open={newFolderOpen}
            title="New folder"
            onClose={() => {
              setNewFolderOpen(false);
              setNewFolderParent(null);
            }}
          >
            <form onSubmit={(e) => void handleCreateFolder(e)}>
              <p
                style={{
                  marginTop: 0,
                  fontSize: 12.5,
                  color: "var(--text-secondary)",
                }}
              >
                Location:{" "}
                <strong>
                  {newFolderParent ? newFolderParent.path : currentPathLabel}
                </strong>
              </p>
              <Field
                id="new-folder-name"
                label="Folder name"
                placeholder="e.g. Project documents"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                required
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || !newFolderName.trim()}
              >
                {busy ? "Creating…" : "Create folder"}
              </button>
            </form>
          </Dialog>

          <Dialog
            open={!!editing}
            title="Rename or move file"
            onClose={() => setEditing(undefined)}
          >
            {editing && (
              <form onSubmit={(e) => void submitRename(e)}>
                <Field
                  id="edit-file-name"
                  name="originalName"
                  label="File name"
                  defaultValue={editing.originalName}
                  required
                />
                <div className="field">
                  <label htmlFor="edit-folder-id">Destination folder</label>
                  <select
                    id="edit-folder-id"
                    name="folderId"
                    defaultValue={editing.folderId ?? ""}
                  >
                    <option value="">Root</option>
                    {editing.folderId !== null &&
                      !knownFolderOptions.some(
                        (opt) => opt.id === editing.folderId,
                      ) && (
                        <option value={editing.folderId}>
                          Current folder (#{editing.folderId})
                        </option>
                      )}
                    {knownFolderOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.path} (#{opt.id})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy}
                >
                  {busy ? "Saving…" : "Save changes"}
                </button>
              </form>
            )}
          </Dialog>

          <Dialog
            open={!!deleting}
            title="Delete file"
            onClose={() => setDeleting(undefined)}
          >
            {deleting && (
              <div>
                <p style={{ marginTop: 0 }}>
                  Delete &ldquo;{deleting.originalName}&rdquo; permanently from
                  your vault? This action cannot be undone.
                </p>
                <button
                  type="button"
                  className="btn btn-danger-solid"
                  disabled={busy}
                  onClick={() => void confirmDelete()}
                >
                  {busy ? "Deleting…" : "Confirm delete"}
                </button>
              </div>
            )}
          </Dialog>

          <Dialog
            open={!!editingFolder}
            title="Rename or move folder"
            onClose={() => setEditingFolder(undefined)}
          >
            {editingFolder && (
              <form onSubmit={(e) => void submitFolderEdit(e)}>
                <Field
                  id="edit-folder-name"
                  name="folderName"
                  label="Folder name"
                  defaultValue={editingFolder.name}
                  required
                />
                <div className="field">
                  <label htmlFor="edit-parent-id">Parent folder</label>
                  <select
                    id="edit-parent-id"
                    name="parentId"
                    defaultValue={editingFolder.parentId ?? ""}
                  >
                    <option value="">Root</option>
                    {editingFolder.parentId !== null &&
                      !knownFolderOptions.some(
                        (opt) => opt.id === editingFolder.parentId,
                      ) && (
                        <option value={editingFolder.parentId}>
                          Current parent (#{editingFolder.parentId})
                        </option>
                      )}
                    {knownFolderOptions
                      .filter((opt) => opt.id !== editingFolder.id)
                      .map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.path} (#{opt.id})
                        </option>
                      ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy}
                >
                  {busy ? "Saving…" : "Save folder"}
                </button>
              </form>
            )}
          </Dialog>

          <Dialog
            open={!!deletingFolder}
            title="Delete folder"
            onClose={() => setDeletingFolder(undefined)}
          >
            {deletingFolder && (
              <div>
                <p style={{ marginTop: 0 }}>
                  Delete empty folder &ldquo;{deletingFolder.name}&rdquo;?
                </p>
                <button
                  type="button"
                  className="btn btn-danger-solid"
                  disabled={busy}
                  onClick={() => void confirmFolderDelete()}
                >
                  {busy ? "Deleting…" : "Confirm folder delete"}
                </button>
              </div>
            )}
          </Dialog>

          <Dialog
            open={!!sharingFile}
            title="File permissions"
            onClose={() => setSharingFile(undefined)}
          >
            {sharingFile && (
              <div>
                <p
                  style={{
                    marginTop: 0,
                    fontSize: 13.5,
                    color: "var(--text-secondary)",
                  }}
                >
                  Manage read-only access for &ldquo;{sharingFile.originalName}
                  &rdquo;.
                </p>
                <form
                  onSubmit={(e) => void handleGrant(e)}
                  style={{ display: "flex", gap: 8, marginBottom: 14 }}
                >
                  <input
                    type="email"
                    className="input"
                    aria-label="User email to grant access"
                    placeholder="colleague@example.com"
                    value={grantEmail}
                    onChange={(e) => setGrantEmail(e.target.value)}
                    required
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={busy || !grantEmail.trim()}
                    style={{ whiteSpace: "nowrap" }}
                  >
                    Grant access
                  </button>
                </form>
                {permissionError && <ErrorNotice message={permissionError} />}
                {permissions.length === 0 ? (
                  <p style={{ fontSize: 13, color: "var(--text-muted)" }}>
                    No users have been granted access to this file.
                  </p>
                ) : (
                  <div className="data-table-wrap">
                    <table className="data-table" aria-label="Granted users">
                      <tbody>
                        {permissions.map((perm) => (
                          <tr key={perm.id}>
                            <td>
                              <span>{perm.granteeEmail}</span>
                              <span className="row-subtext">
                                {perm.permission}
                              </span>
                            </td>
                            <td className="table-actions-cell">
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                disabled={busy}
                                onClick={() => void handleRevoke(perm.granteeId)}
                              >
                                Revoke
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </Dialog>
        </>
      )}
    </section>
  );
}
