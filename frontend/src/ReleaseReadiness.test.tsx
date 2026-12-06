import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, refreshCsrf, request } from "./api";
import { login, logout } from "./auth";

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("release security and proxy resilience", () => {
  it("never stores session or CSRF tokens in browser storage during auth flows", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "csrf-1" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 1, email: "rana@example.com", roles: ["USER"] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "csrf-2" }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "csrf-3" }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await refreshCsrf();
    await login({ email: "rana@example.com", password: "long-release-password" });
    await logout();

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("handles non-JSON reverse-proxy errors cleanly without leaking raw HTML", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("<html><body>502 Bad Gateway</body></html>", { status: 502 })),
    );

    await expect(request("/api/health")).rejects.toMatchObject({
      status: 502,
      message: "The request could not be completed.",
    } satisfies Partial<ApiError>);
  });

  it("blocks cross-origin API paths before issuing any network request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(request("https://evil.example/api/users/me")).rejects.toThrow(/same-origin/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
