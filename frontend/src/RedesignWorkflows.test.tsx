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

  // Shorten link redirects to sign-in instead of calling private APIs
  fireEvent.change(screen.getByLabelText("Destination URL"), {
    target: { value: "https://example.com/long" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Shorten URL" }));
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

it("ActionMenu opens on click and closes on Escape key", () => {
  const onAction = vi.fn();
  render(
    <ActionMenu
      label="Row actions"
      items={[{ label: "Rename", onClick: onAction }]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Row actions" }));
  expect(screen.getByRole("menu")).toBeInTheDocument();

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
