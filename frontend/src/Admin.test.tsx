import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { request } from "./api";
import { Admin } from "./Admin";

vi.mock("./api", () => ({ request: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("loads actual summary and confirms status mutation via accessible dialog", async () => {
  vi.mocked(request).mockImplementation(async (path, options) => {
    if (options?.method) return undefined as never;
    return (
      path.includes("summary")
        ? { users: 2, activeUsers: 2, files: 3, usedBytes: 100 }
        : {
            content: [
              {
                id: 2,
                email: "member@example.com",
                status: "ACTIVE",
                createdAt: "2026-12-01T10:00:00Z",
              },
            ],
            totalPages: 1,
          }
    ) as never;
  });

  render(<Admin actorId={1} />);
  const summaryStrip = await screen.findByLabelText("System summary");
  expect(within(summaryStrip).getByText("100 bytes stored")).toBeInTheDocument();

  fireEvent.click(await screen.findByRole("button", { name: "Suspend" }));
  expect(request).not.toHaveBeenCalledWith(
    "/api/admin/users/2/status",
    expect.anything(),
  );

  const dialog = screen.getByRole("dialog", { name: "Suspend user account?" });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Confirm suspend" }),
  );
  await vi.waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      "/api/admin/users/2/status",
      expect.objectContaining({
        method: "PATCH",
        body: '{"status":"SUSPENDED"}',
      }),
    ),
  );
});

it("renders retryable server error", async () => {
  vi.mocked(request).mockRejectedValue(new Error("Forbidden"));
  render(<Admin actorId={1} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Forbidden");
});
