import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { ActionMenu, CopyButton, Field, QrCodeModal } from "./components";
import { LandingPage } from "./LandingPage";
import { Overview } from "./Overview";
import { ShareManager } from "./ShareManager";
import { Shares } from "./Shares";
import { ShortLinks } from "./shortener/ShortLinks";
import { VaultFiles } from "./vault/VaultFiles";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("landing page switches quick-action tabs honestly without exposing private operations", () => {
  const onSignIn = vi.fn();
  const onGetStarted = vi.fn();
  render(<LandingPage onSignIn={onSignIn} onGetStarted={onGetStarted} />);

  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
    /Your files\. Your links\.\s*One place\./,
  );

  // Shorten link offers sign-in CTA for permanent links without calling private APIs
  fireEvent.click(
    screen.getByRole("button", { name: "Sign in to manage links" }),
  );
  expect(onSignIn).toHaveBeenCalledTimes(1);
  expect(fetchMock).not.toHaveBeenCalled();

  // Send file tab requires sign-in or registration
  fireEvent.click(screen.getByRole("tab", { name: "Send file" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Sign in to send a file" }),
  );
  expect(onGetStarted).toHaveBeenCalledTimes(1);

  // Receive file validates malformed credentials locally
  fireEvent.click(screen.getByRole("tab", { name: "Receive file" }));
  fireEvent.change(
    screen.getByLabelText("Share link, token, or 20-character code"),
    { target: { value: "invalid-token" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Open shared file" }));
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Enter a valid dVault share link, 64-character token, or 20-character code.",
  );
});

it("Overview displays real backend data, recent files, and quick navigation", async () => {
  const onNavigate = vi.fn();
  fetchMock.mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/analytics") {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            clicks: 8,
            downloads: 4,
            pendingEvents: 0,
            files: 2,
            usedBytes: 4096,
            shortLinks: 3,
            shares: 1,
          }),
        ),
      );
    }
    return Promise.resolve(
      new Response(
        JSON.stringify({
          content: [
            {
              id: 10,
              folderId: null,
              originalName: "proposal.pdf",
              contentType: "application/pdf",
              sizeBytes: 4096,
              createdAt: "2026-12-06T12:00:00Z",
            },
          ],
          page: 0,
          size: 5,
          totalElements: 1,
          totalPages: 1,
          usedBytes: 4096,
          quotaBytes: 1048576,
        }),
      ),
    );
  });

  render(
    <Overview
      health="UP"
      onRetryHealth={vi.fn()}
      onNavigate={onNavigate}
    />,
  );

  expect(await screen.findByText("proposal.pdf")).toBeInTheDocument();
  expect(screen.getAllByText("4.0 KB").length).toBeGreaterThan(0);
  expect(screen.getByText("Server connected")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Create share" }));
  expect(onNavigate).toHaveBeenCalledWith("Transfers");
});

it("Field toggles password visibility with accessible labels", () => {
  render(
    <Field
      id="pw"
      label="Password"
      type="password"
      passwordToggle
      defaultValue="secret-value-123"
    />,
  );
  const input = screen.getByLabelText("Password");
  expect(input).toHaveAttribute("type", "password");

  fireEvent.click(screen.getByRole("button", { name: "Show password" }));
  expect(input).toHaveAttribute("type", "text");

  fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
  expect(input).toHaveAttribute("type", "password");
});

it("ActionMenu portals popover outside overflow-hidden containers and closes on Escape", () => {
  const onAction = vi.fn();
  const { container } = render(
    <div style={{ overflow: "hidden" }}>
      <ActionMenu
        label="Row actions"
        items={[{ label: "Rename", onClick: onAction }]}
      />
    </div>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Row actions" }));
  const menu = screen.getByRole("menu");
  expect(menu).toBeInTheDocument();
  expect(container.contains(menu)).toBe(false);
  expect(menu.style.position).toBe("fixed");

  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
});

it("CopyButton copies to clipboard and updates button label", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });

  render(<CopyButton text="https://dvault.example/u/demo" label="Copy" />);
  fireEvent.click(screen.getByRole("button", { name: "Copy" }));
  expect(await screen.findByText("Copied")).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledWith("https://dvault.example/u/demo");
});

it("QrCodeModal renders a real QR code image for a valid link", async () => {
  render(
    <QrCodeModal
      url="https://dvault.example/u/sepm"
      title="QR code"
      onClose={vi.fn()}
    />,
  );
  const img = await screen.findByRole("img", {
    name: "QR code for https://dvault.example/u/sepm",
  });
  expect(img).toHaveAttribute("src", expect.stringMatching(/^data:image\/png/));
});

it("VaultFiles supports switching between list/grid views, filtering, and creating folders via dialog", async () => {
  const folders = {
    current: null,
    breadcrumbs: [],
    folders: [
      {
        id: 2,
        parentId: null,
        name: "University",
        createdAt: "2026-12-06T10:00:00Z",
      },
    ],
  };
  const files = {
    content: [
      {
        id: 5,
        folderId: null,
        originalName: "slides.pdf",
        contentType: "application/pdf",
        sizeBytes: 8192,
        createdAt: "2026-12-06T11:00:00Z",
      },
    ],
    page: 0,
    size: 10,
    totalElements: 1,
    totalPages: 1,
    usedBytes: 8192,
    quotaBytes: 1048576,
  };

  fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.startsWith("/api/auth/csrf"))
      return Promise.resolve(
        new Response(
          JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "tok" }),
        ),
      );
    if (url === "/api/folders" && method === "POST")
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: 3,
            parentId: null,
            name: "Archive",
            createdAt: "2026-12-06T12:00:00Z",
          }),
          { status: 201 },
        ),
      );
    if (url.startsWith("/api/folders"))
      return Promise.resolve(new Response(JSON.stringify(folders)));
    return Promise.resolve(new Response(JSON.stringify(files)));
  });

  render(<VaultFiles />);
  expect(await screen.findByText("slides.pdf")).toBeInTheDocument();

  // Switch to Grid view
  fireEvent.click(screen.getByRole("button", { name: "Grid view" }));
  expect(screen.getByRole("button", { name: "Grid view" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByText("University")).toBeInTheDocument();

  // Filter items
  fireEvent.change(screen.getByLabelText("Filter files and folders"), {
    target: { value: "slides" },
  });
  expect(screen.getByText("slides.pdf")).toBeInTheDocument();
  expect(screen.queryByText("University")).not.toBeInTheDocument();

  // Create folder via dialog
  fireEvent.click(screen.getByRole("button", { name: "New folder" }));
  const dialog = screen.getByRole("dialog", { name: "New folder" });
  fireEvent.change(within(dialog).getByLabelText("Folder name"), {
    target: { value: "Archive" },
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create folder" }),
  );
  expect(await screen.findByText("Created folder Archive")).toBeInTheDocument();
});

it("Shares and ShareManager support recalling credentials and shortening share links", async () => {
  const onShortenShare = vi.fn();
  const tok = "b".repeat(64);
  fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.startsWith("/api/auth/csrf"))
      return Promise.resolve(
        new Response(JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "csrf" })),
      );
    if (url.startsWith("/api/files"))
      return Promise.resolve(
        new Response(
          JSON.stringify({
            content: [{ id: 4, originalName: "deck.pdf", sizeBytes: 2048 }],
            totalPages: 1,
          }),
        ),
      );
    if (url === "/api/shares" && method === "POST")
      return Promise.resolve(
        new Response(
          JSON.stringify({
            share: { id: 12, fileId: 4, fileName: "deck.pdf", policy: "PUBLIC" },
            token: tok,
            code: null,
          }),
          { status: 201 },
        ),
      );
    if (url.startsWith("/api/shares/12/credentials"))
      return Promise.resolve(
        new Response(
          JSON.stringify({
            shareId: 12,
            token: tok,
            code: null,
            shortAlias: "deck-share",
            shortUrlId: 88,
          }),
        ),
      );
    if (url === "/api/shares/12")
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: 12,
            fileId: 4,
            fileName: "deck.pdf",
            policy: "PUBLIC",
            expiresAt: null,
            maxDownloads: null,
            downloadCount: 0,
            revokedAt: null,
            codeEnabled: false,
            shortAlias: "deck-share",
            shortUrlId: 88,
          }),
        ),
      );
    return Promise.resolve(
      new Response(
        JSON.stringify({
          content: [
            {
              id: 12,
              fileId: 4,
              fileName: "deck.pdf",
              policy: "PUBLIC",
              expiresAt: null,
              maxDownloads: null,
              downloadCount: 0,
              revokedAt: null,
              codeEnabled: false,
              shortAlias: "deck-share",
              shortUrlId: 88,
            },
          ],
          totalPages: 1,
        }),
      ),
    );
  });

  render(<Shares onShortenShare={onShortenShare} />);
  await screen.findByLabelText("File");
  fireEvent.click(screen.getByRole("button", { name: "Create share" }));
  await screen.findByText(tok);

  fireEvent.click(screen.getByRole("button", { name: "Shorten link" }));
  expect(onShortenShare).toHaveBeenCalledWith(
    expect.objectContaining({
      targetUrl: `${window.location.origin}/s#${tok}`,
      shareId: 12,
    }),
  );

  // Also test ShareManager Manage dialog displays recalled link and linked short URL
  cleanup();
  render(<ShareManager onShortenShare={onShortenShare} />);
  expect(await screen.findByText("deck.pdf")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "/u/deck-share" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Manage Share #12" }));
  const stored = await screen.findByLabelText("Stored share credentials");
  expect(within(stored).getByText(tok)).toBeInTheDocument();
  expect(within(stored).getByRole("link", { name: /\/u\/deck-share/ })).toBeInTheDocument();
});

it("ShortLinks pre-fills destination URL from share draft and submits linked shareId", async () => {
  const onDraftConsumed = vi.fn();
  const targetUrl = "http://localhost:8088/s#" + "c".repeat(64);
  fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.startsWith("/api/auth/csrf"))
      return Promise.resolve(
        new Response(JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "csrf" })),
      );
    if (url === "/api/urls" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}"));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: 55,
            alias: body.alias || "auto123",
            targetUrl: body.targetUrl,
            expiresAt: null,
            active: true,
            shareId: body.shareId,
          }),
          { status: 201 },
        ),
      );
    }
    return Promise.resolve(
      new Response(
        JSON.stringify({
          content: [],
          page: 0,
          size: 10,
          totalElements: 0,
          totalPages: 0,
        }),
      ),
    );
  });

  render(
    <ShortLinks
      initialDraft={{ targetUrl, shareId: 12, shareLabel: "Share #12 (deck.pdf)" }}
      onDraftConsumed={onDraftConsumed}
    />,
  );
  expect(screen.getByLabelText("Destination URL")).toHaveValue(targetUrl);
  fireEvent.change(screen.getByLabelText("Alias (optional)"), {
    target: { value: "deck-short" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create link" }));
  expect(await screen.findByText("Saved /u/deck-short")).toBeInTheDocument();
  expect(onDraftConsumed).toHaveBeenCalled();

  const postCall = fetchMock.mock.calls.find(
    ([u, init]) => String(u) === "/api/urls" && init?.method === "POST",
  );
  expect(JSON.parse(String(postCall?.[1]?.body))).toEqual(
    expect.objectContaining({ targetUrl, alias: "deck-short", shareId: 12 }),
  );
});

it("landing page Send file tab uploads <=10MB without an account, rejects >10MB, and supports instant revoke", async () => {
  const token = "f".repeat(64);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url === "/api/auth/csrf") {
      return Promise.resolve(
        new Response(
          JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "csrf-guest" }),
        ),
      );
    }
    if (url === "/api/public/guest-transfers" && method === "POST") {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            token,
            filename: "emergency.pdf",
            sizeBytes: 2048,
            contentType: "application/pdf",
            expiresAt,
            ttlSeconds: 600,
          }),
          { status: 201 },
        ),
      );
    }
    if (url === "/api/public/guest-transfers/revoke" && method === "POST") {
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    return Promise.resolve(new Response("{}", { status: 404 }));
  });

  render(<LandingPage onSignIn={vi.fn()} onGetStarted={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "Send file" }));

  const input = screen.getByLabelText("Choose file for instant transfer");

  // Rejects file larger than 10 MB locally before calling backend
  const hugeFile = new File(["x"], "huge.zip", { type: "application/zip" });
  Object.defineProperty(hugeFile, "size", { value: 10 * 1024 * 1024 + 1 });
  fireEvent.change(input, { target: { files: [hugeFile] } });
  expect(screen.getByRole("alert")).toHaveTextContent(
    /Instant transfers are limited to 10 MB/,
  );
  expect(fetchMock).not.toHaveBeenCalled();

  // Accepts <= 10 MB file and generates temporary 10-minute link
  const validFile = new File(["pdf-bytes"], "emergency.pdf", {
    type: "application/pdf",
  });
  fireEvent.change(input, { target: { files: [validFile] } });
  fireEvent.click(
    screen.getByRole("button", { name: "Upload & create 10-min link" }),
  );

  expect(
    await screen.findByLabelText("Temporary share link"),
  ).toHaveTextContent(`/s#${token}`);
  expect(screen.getByText("emergency.pdf")).toBeInTheDocument();
  expect(screen.getByText(/Auto-deletes in /)).toBeInTheDocument();

  // Revoke immediately deletes from storage and DB
  fireEvent.click(screen.getByRole("button", { name: "Delete now" }));
  expect(
    await screen.findByText(/permanently deleted from storage and database/i),
  ).toBeInTheDocument();
});

it("landing page Shorten link tab creates a 10-minute short link without an account and rejects unsafe URLs", async () => {
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url === "/api/auth/csrf") {
      return Promise.resolve(
        new Response(
          JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "csrf-url" }),
        ),
      );
    }
    if (url === "/api/public/guest-urls" && method === "POST") {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            alias: "quick9ab",
            targetUrl: "https://example.com/emergency-doc",
            expiresAt,
            ttlSeconds: 600,
          }),
          { status: 201 },
        ),
      );
    }
    return Promise.resolve(new Response("{}", { status: 404 }));
  });

  render(<LandingPage onSignIn={vi.fn()} onGetStarted={vi.fn()} />);

  const input = screen.getByLabelText("Destination URL");

  // Rejects unsafe scheme locally without calling backend
  fireEvent.change(input, { target: { value: "javascript:alert(1)" } });
  fireEvent.click(screen.getByRole("button", { name: "Shorten URL" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /valid http:\/\/ or https:\/\//i,
  );
  expect(fetchMock).not.toHaveBeenCalled();

  // Shortens valid HTTPS URL without sign-in
  fireEvent.change(input, {
    target: { value: "https://example.com/emergency-doc" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Shorten URL" }));

  expect(
    await screen.findByLabelText("Temporary short link"),
  ).toHaveTextContent("/u/quick9ab");
  expect(screen.getByText(/Auto-deletes in /)).toBeInTheDocument();
});
