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

export const listFiles = (page: number) =>
  request<FilePage>(`/api/files?page=${page}&size=10`);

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
