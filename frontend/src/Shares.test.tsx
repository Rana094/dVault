import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { request } from "./api";
import { Shares } from "./Shares";

vi.mock("./ShareManager", () => ({ ShareManager: () => null }));
vi.mock("./api", () => ({ request: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("creates password share and hides one-time credentials", async () => {
  vi.mocked(request).mockImplementation(
    async (_path, options) =>
      (options?.method
        ? {
            share: { id: 1, policy: "PASSWORD" },
            token: "one-time-token",
            code: null,
          }
        : {
            content: [{ id: 7, originalName: "report.pdf", sizeBytes: 1024 }],
            totalPages: 1,
          }) as never,
  );
  render(<Shares />);
  await screen.findByLabelText("File");
  fireEvent.click(screen.getByLabelText(/Anyone with the password/i));
  fireEvent.change(screen.getByLabelText("Share password"), {
    target: { value: "long-test-password" },
  });
  fireEvent.submit(
    screen.getByRole("button", { name: "Create share" }).closest("form")!,
  );
  await screen.findByText("one-time-token");
  expect(request).toHaveBeenCalledWith(
    "/api/shares",
    expect.objectContaining({ method: "POST" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Hide credentials" }));
  expect(screen.queryByText("one-time-token")).not.toBeInTheDocument();
});

it("shows upload guidance when no files exist", async () => {
  vi.mocked(request).mockResolvedValue({ content: [], totalPages: 0 });
  render(<Shares />);
  expect(await screen.findByText(/Upload a file/)).toBeInTheDocument();
});

it("displays creation errors without exposing credentials", async () => {
  vi.mocked(request)
    .mockResolvedValueOnce({
      content: [{ id: 7, originalName: "report.pdf" }],
      totalPages: 1,
    })
    .mockRejectedValueOnce(new Error("Share codes are unavailable"));
  render(<Shares />);
  await screen.findByLabelText("File");
  fireEvent.submit(
    screen.getByRole("button", { name: "Create share" }).closest("form")!,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Share codes are unavailable",
  );
  expect(screen.queryByLabelText("Share credentials")).not.toBeInTheDocument();
});
