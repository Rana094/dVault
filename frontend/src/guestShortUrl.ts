import { request } from "./api";

export const GUEST_SHORT_URL_TTL_MINUTES = 10;

export type GuestShortUrlCreated = {
  alias: string;
  targetUrl: string;
  expiresAt: string;
  ttlSeconds: number;
};

export function validateHttpTargetUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Enter a valid http:// or https:// URL to shorten.");
  }
  if (trimmed.length > 2048) {
    throw new Error("URL must be 2048 characters or fewer.");
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password
    ) {
      throw new Error();
    }
  } catch {
    throw new Error(
      "Enter a valid http:// or https:// URL without embedded credentials.",
    );
  }
  return trimmed;
}

export async function createGuestShortUrl(
  targetUrl: string,
): Promise<GuestShortUrlCreated> {
  const validated = validateHttpTargetUrl(targetUrl);
  return request<GuestShortUrlCreated>("/api/public/guest-urls", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetUrl: validated }),
  });
}
