import { ApiError, getCsrfHeader, request, type ApiErrorBody } from "./api";

export const GUEST_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const GUEST_TTL_MINUTES = 10;

export type GuestTransferCreated = {
  token: string;
  filename: string;
  sizeBytes: number;
  contentType: string;
  expiresAt: string;
  ttlSeconds: number;
};

export async function uploadGuestFile(file: File): Promise<GuestTransferCreated> {
  if (file.size <= 0) {
    throw new Error("Select a non-empty file to send.");
  }
  if (file.size > GUEST_MAX_FILE_BYTES) {
    throw new Error(
      "Instant transfers are limited to 10 MB. Sign in to send larger files.",
    );
  }
  const csrf = await getCsrfHeader();
  const body = new FormData();
  body.append("file", file);

  const response = await fetch("/api/public/guest-transfers", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { [csrf.headerName]: csrf.token },
    body,
  });

  if (!response.ok) {
    let details: ApiErrorBody | undefined;
    try {
      details = (await response.json()) as ApiErrorBody;
    } catch {
      details = undefined;
    }
    throw new ApiError(
      response.status,
      details?.message ?? "Could not upload temporary file.",
      details,
    );
  }

  return (await response.json()) as GuestTransferCreated;
}

export async function revokeGuestTransfer(token: string): Promise<void> {
  await request<void>("/api/public/guest-transfers/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
}

export function formatRemainingCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
