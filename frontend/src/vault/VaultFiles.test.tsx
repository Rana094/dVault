import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { VaultFiles } from "./VaultFiles";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

afterEach(cleanup);

it("loads quota and files, renames, and deletes a file via contextual menu", async () => {
  const samplePage = {
    content: [
      {
        id: 11,
        folderId: null,
        originalName: "notes.txt",
        contentType: "text/plain",
        sizeBytes: 2048,
        createdAt: "2026-12-03T10:00:00Z",
      },
    ],
    page: 0,
    size: 10,
    totalElements: 1,
    totalPages: 1,
    usedBytes: 2048,
    quotaBytes: 10240,
  };

  const emptyFolders = { current: null, breadcrumbs: [], folders: [] };
  fetchMock
    .mockResolvedValueOnce(new Response(JSON.stringify(emptyFolders)))
    .mockResolvedValueOnce(new Response(JSON.stringify(samplePage)))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "tok" }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ...samplePage.content[0],
          originalName: "updated.txt",
        }),
      ),
    )
    .mockResolvedValueOnce(new Response(JSON.stringify(emptyFolders)))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ...samplePage,
          content: [{ ...samplePage.content[0], originalName: "updated.txt" }],
        }),
      ),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(JSON.stringify(emptyFolders)))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ...samplePage,
          content: [],
          totalElements: 0,
          usedBytes: 0,
        }),
      ),
    );

  render(<VaultFiles />);
  expect(await screen.findByText("notes.txt")).toBeInTheDocument();
  expect(screen.getByText(/2\.0 KB of 10\.0 KB used/)).toBeInTheDocument();

  fireEvent.click(
    screen.getByRole("button", { name: "Actions for notes.txt" }),
  );
  expect(screen.getByRole("menuitem", { name: "Download" })).toHaveAttribute(
    "href",
    "/api/files/11/download",
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Rename / Move" }));

  const input = screen.getByLabelText("File name");
  fireEvent.change(input, { target: { value: "updated.txt" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("updated.txt")).toBeInTheDocument();

  fireEvent.click(
    screen.getByRole("button", { name: "Actions for updated.txt" }),
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
  await waitFor(() =>
    expect(screen.getByText("This folder is empty")).toBeInTheDocument(),
  );
});

it("navigates folders and updates breadcrumbs", async () => {
  const rootFolders = {
    current: null,
    breadcrumbs: [],
    folders: [
      {
        id: 5,
        parentId: null,
        name: "Docs",
        createdAt: "2026-12-03T10:00:00Z",
      },
    ],
  };
  const emptyFiles = {
    content: [],
    page: 0,
    size: 10,
    totalElements: 0,
    totalPages: 0,
    usedBytes: 0,
    quotaBytes: 10240,
  };
  const docsListing = {
    current: rootFolders.folders[0],
    breadcrumbs: [{ id: 5, name: "Docs" }],
    folders: [],
  };

  fetchMock
    .mockResolvedValueOnce(new Response(JSON.stringify(rootFolders)))
    .mockResolvedValueOnce(new Response(JSON.stringify(emptyFiles)))
    .mockResolvedValueOnce(new Response(JSON.stringify(docsListing)))
    .mockResolvedValueOnce(new Response(JSON.stringify(emptyFiles)));

  render(<VaultFiles />);
  fireEvent.doubleClick(await screen.findByRole("button", { name: "Docs" }));
  const nav = await screen.findByRole("navigation", {
    name: "Folder breadcrumbs",
  });
  expect(nav).toHaveTextContent("Root");
  expect(nav).toHaveTextContent("Docs");
});

it("grants/revokes permissions and renders shared-with-me files", async () => {
  const emptyFolders = { current: null, breadcrumbs: [], folders: [] };
  const samplePage = {
    content: [
      {
        id: 11,
        folderId: null,
        originalName: "report.pdf",
        contentType: "application/pdf",
        sizeBytes: 1024,
        createdAt: "2026-12-06T10:00:00Z",
      },
    ],
    page: 0,
    size: 10,
    totalElements: 1,
    totalPages: 1,
    usedBytes: 1024,
    quotaBytes: 10240,
  };
  const granted = {
    id: 50,
    fileId: 11,
    granteeId: 2,
    granteeEmail: "alice@example.com",
    permission: "READ",
    createdAt: "2026-12-06T10:05:00Z",
  };
  const sharedPage = {
    content: [
      {
        id: 99,
        originalName: "team-notes.txt",
        contentType: "text/plain",
        sizeBytes: 512,
        ownerEmail: "bob@example.com",
        permission: "READ",
        sharedAt: "2026-12-06T10:06:00Z",
      },
    ],
    page: 0,
    size: 10,
    totalElements: 1,
    totalPages: 1,
  };

  fetchMock.mockImplementation(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.startsWith("/api/auth/csrf"))
        return Promise.resolve(
          new Response(
            JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "tok" }),
          ),
        );
      if (url.startsWith("/api/folders"))
        return Promise.resolve(new Response(JSON.stringify(emptyFolders)));
      if (url.startsWith("/api/files/11/permissions/2") && method === "DELETE")
        return Promise.resolve(new Response(null, { status: 204 }));
      if (url.startsWith("/api/files/11/permissions") && method === "POST")
        return Promise.resolve(
          new Response(JSON.stringify(granted), { status: 201 }),
        );
      if (url.startsWith("/api/files/11/permissions"))
        return Promise.resolve(new Response(JSON.stringify([])));
      if (url.startsWith("/api/shared-files"))
        return Promise.resolve(new Response(JSON.stringify(sharedPage)));
      return Promise.resolve(new Response(JSON.stringify(samplePage)));
    },
  );

  render(<VaultFiles />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Actions for report.pdf" }),
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Permissions" }));
  await screen.findByText("No users have been granted access to this file.");

  const emailInput = screen.getByLabelText("User email to grant access");
  fireEvent.change(emailInput, { target: { value: "alice@example.com" } });
  fireEvent.submit(emailInput.closest("form")!);
  expect(await screen.findByText("alice@example.com")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
  await waitFor(() =>
    expect(screen.queryByText("alice@example.com")).not.toBeInTheDocument(),
  );

  fireEvent.click(screen.getByRole("tab", { name: "Shared with me" }));
  expect(await screen.findByText("team-notes.txt")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute(
    "href",
    "/api/shared-files/99/download",
  );
});

it("expands and collapses nested folder hierarchy with location paths", async () => {
  const rootFolders = {
    current: null,
    breadcrumbs: [],
    folders: [
      {
        id: 1,
        parentId: null,
        name: "rana",
        createdAt: "2026-12-06T10:00:00Z",
      },
    ],
  };
  const rootFiles = {
    content: [
      {
        id: 10,
        folderId: null,
        originalName: "root-file.pdf",
        contentType: "application/pdf",
        sizeBytes: 1024,
        createdAt: "2026-12-06T10:00:00Z",
      },
    ],
    page: 0,
    size: 10,
    totalElements: 1,
    totalPages: 1,
    usedBytes: 3072,
    quotaBytes: 10240,
  };
  const childFolders = {
    current: rootFolders.folders[0],
    breadcrumbs: [{ id: 1, name: "rana" }],
    folders: [
      {
        id: 2,
        parentId: 1,
        name: "sub",
        createdAt: "2026-12-06T10:05:00Z",
      },
    ],
  };
  const childFiles = {
    content: [
      {
        id: 20,
        folderId: 1,
        originalName: "inside-rana.txt",
        contentType: "text/plain",
        sizeBytes: 2048,
        createdAt: "2026-12-06T10:06:00Z",
      },
    ],
    page: 0,
    size: 10,
    totalElements: 1,
    totalPages: 1,
    usedBytes: 3072,
    quotaBytes: 10240,
  };

  const subFolders = {
    current: childFolders.folders[0],
    breadcrumbs: [
      { id: 1, name: "rana" },
      { id: 2, name: "sub" },
    ],
    folders: [],
  };
  const subFiles = {
    content: [
      {
        id: 30,
        folderId: 2,
        originalName: "deep-doc.pdf",
        contentType: "application/pdf",
        sizeBytes: 512,
        createdAt: "2026-12-06T10:07:00Z",
      },
    ],
    page: 0,
    size: 10,
    totalElements: 1,
    totalPages: 1,
    usedBytes: 3072,
    quotaBytes: 10240,
  };

  fetchMock.mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/folders?parentId=1")
      return Promise.resolve(new Response(JSON.stringify(childFolders)));
    if (url.startsWith("/api/files?page=0&size=10&folderId=1"))
      return Promise.resolve(new Response(JSON.stringify(childFiles)));
    if (url === "/api/folders?parentId=2")
      return Promise.resolve(new Response(JSON.stringify(subFolders)));
    if (url.startsWith("/api/files?page=0&size=10&folderId=2"))
      return Promise.resolve(new Response(JSON.stringify(subFiles)));
    if (url === "/api/folders")
      return Promise.resolve(new Response(JSON.stringify(rootFolders)));
    return Promise.resolve(new Response(JSON.stringify(rootFiles)));
  });

  render(<VaultFiles />);
  expect(await screen.findByText("root-file.pdf")).toBeInTheDocument();
  expect(screen.queryByText("inside-rana.txt")).not.toBeInTheDocument();

  // Clicking the folder name directly expands it inline in the tree
  const folderBtn = screen.getByRole("button", { name: "rana" });
  expect(folderBtn).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(folderBtn);

  expect(await screen.findByText("inside-rana.txt")).toBeInTheDocument();
  expect(screen.getByText("sub")).toBeInTheDocument();
  expect(screen.getByText("1 folder · 1 file")).toBeInTheDocument();
  expect(screen.getByText(/Root \/ rana · text\/plain/)).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Collapse folder rana" }),
  ).toHaveAttribute("aria-expanded", "true");

  // Clicking a nested subfolder expands the next level in the tree
  fireEvent.click(screen.getByRole("button", { name: "sub" }));
  expect(await screen.findByText("deep-doc.pdf")).toBeInTheDocument();
  expect(
    screen.getByText(/Root \/ rana \/ sub · application\/pdf/),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
  expect(screen.queryByText("inside-rana.txt")).not.toBeInTheDocument();
  expect(screen.queryByText("deep-doc.pdf")).not.toBeInTheDocument();
});
