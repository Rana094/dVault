import { ApiError, getCsrfHeader, request, type ApiErrorBody } from "../api";

export type VaultFile = {
  id: number;
  folderId: number | null;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
};

export type FilePage = {
  content: VaultFile[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  usedBytes: number;
  quotaBytes: number;
};

export type VaultFolder = {
  id: number;
  parentId: number | null;
  name: string;
  createdAt: string;
};

export type BreadcrumbItem = {
  id: number;
  name: string;
};

export type FolderListing = {
  current: VaultFolder | null;
  breadcrumbs: BreadcrumbItem[];
  folders: VaultFolder[];
};

export const listFolders = (parentId: number | null = null) =>
  request<FolderListing>(
    parentId !== null ? `/api/folders?parentId=${parentId}` : "/api/folders",
  );

export const createFolder = (name: string, parentId: number | null = null) =>
  request<VaultFolder>("/api/folders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, parentId, moveToRoot: false }),
  });

export const updateFolder = (
  id: number,
  input: { name?: string; parentId?: number | null; moveToRoot?: boolean },
) =>
  request<VaultFolder>(`/api/folders/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

export const deleteFolder = (id: number) =>
  request<void>(`/api/folders/${id}`, { method: "DELETE" });

export const listFiles = (page: number, folderId: number | null = null) =>
  request<FilePage>(
    folderId !== null
      ? `/api/files?page=${page}&size=10&folderId=${folderId}`
      : `/api/files?page=${page}&size=10&rootOnly=true`,
  );

export const updateFile = (
  id: number,
  input: { originalName?: string; folderId?: number | null; clearFolder?: boolean },
) =>
  request<VaultFile>(`/api/files/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

export const deleteFile = (id: number) =>
  request<void>(`/api/files/${id}`, { method: "DELETE" });

export type FilePermission = {
  id: number;
  fileId: number;
  granteeId: number;
  granteeEmail: string;
  permission: string;
  createdAt: string;
};

export type SharedFile = {
  id: number;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  ownerEmail: string;
  permission: string;
  sharedAt: string;
};

export type SharedFilePage = {
  content: SharedFile[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
};

export const listPermissions = (fileId: number) =>
  request<FilePermission[]>(`/api/files/${fileId}/permissions`);

export const grantPermission = (fileId: number, email: string) =>
  request<FilePermission>(`/api/files/${fileId}/permissions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });

export const revokePermission = (fileId: number, granteeId: number) =>
  request<void>(`/api/files/${fileId}/permissions/${granteeId}`, {
    method: "DELETE",
  });

export const listSharedFiles = (page: number) =>
  request<SharedFilePage>(`/api/shared-files?page=${page}&size=10`);

export const downloadSharedFileUrl = (id: number) =>
  `/api/shared-files/${id}/download`;

export const downloadFileUrl = (id: number) => `/api/files/${id}/download`;

export async function uploadFile(
  file: File,
  onProgress: (percent: number) => void,
  folderId?: number | null,
): Promise<VaultFile> {
  const csrf = await getCsrfHeader();
  const formData = new FormData();
  formData.append("file", file);
  const query = folderId ? `?folderId=${folderId}` : "";

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/files${query}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader(csrf.headerName, csrf.token);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(JSON.parse(xhr.responseText) as VaultFile);
        return;
      }
      if (xhr.status === 401) {
        window.dispatchEvent(new Event("dvault:session-ended"));
      }
      let details: ApiErrorBody | undefined;
      try {
        details = JSON.parse(xhr.responseText) as ApiErrorBody;
      } catch {
        details = undefined;
      }
      reject(
        new ApiError(
          xhr.status,
          details?.message ?? "Could not upload file.",
          details,
        ),
      );
    };

    xhr.onerror = () => reject(new Error("Network error while uploading file."));
    xhr.send(formData);
  });
}
