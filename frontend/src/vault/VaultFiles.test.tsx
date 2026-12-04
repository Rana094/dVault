import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { VaultFiles } from "./VaultFiles";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

afterEach(cleanup);

it("loads quota and files, renames, and deletes a file", async () => {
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
    .mockResolvedValueOnce(new Response(JSON.stringify({ headerName: "X-CSRF-TOKEN", token: "tok" })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ...samplePage.content[0], originalName: "updated.txt" })))
    .mockResolvedValueOnce(new Response(JSON.stringify(emptyFolders)))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ...samplePage, content: [{ ...samplePage.content[0], originalName: "updated.txt" }] })))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(JSON.stringify(emptyFolders)))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ...samplePage, content: [], totalElements: 0, usedBytes: 0 })));

  render(<VaultFiles />);
  expect(await screen.findByText("notes.txt")).toBeInTheDocument();
  expect(screen.getByText(/2\.0 KB of 10\.0 KB used/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute("href", "/api/files/11/download");

  fireEvent.click(screen.getByRole("button", { name: "Rename / Move" }));
  const input = screen.getByLabelText("File name");
  fireEvent.change(input, { target: { value: "updated.txt" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("updated.txt")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
  await waitFor(() =>
    expect(screen.getByText("This folder is empty. Create a subfolder or upload a file above.")).toBeInTheDocument(),
  );
});

it("creates folders and navigates breadcrumbs", async () => {
  const rootFolders = {
    current: null,
    breadcrumbs: [],
    folders: [{ id: 5, parentId: null, name: "Docs", createdAt: "2026-12-03T10:00:00Z" }],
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
  fireEvent.click(await screen.findByRole("button", { name: /Docs/ }));
  expect(await screen.findByRole("navigation", { name: "Folder breadcrumbs" })).toHaveTextContent("Root/ Docs");
});
