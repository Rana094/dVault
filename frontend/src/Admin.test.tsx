import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { request } from "./api";
import { Admin } from "./Admin";
vi.mock("./api", () => ({ request: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it("loads actual summary and confirms status mutation", async () => {
  vi.mocked(request).mockImplementation(async (path, options) => {
    if(options?.method) return undefined as never;
    return (path.includes("summary") ? {users:2,activeUsers:2,files:3,usedBytes:100} : {content:[{id:2,email:"member@example.com",status:"ACTIVE"}],totalPages:1}) as never;
  });
  vi.spyOn(window,"confirm").mockReturnValue(true);
  render(<Admin actorId={1} />);
  await screen.findByText(/2 users/);
  fireEvent.click(await screen.findByRole("button",{name:"Suspend"}));
  await vi.waitFor(() => expect(request).toHaveBeenCalledWith("/api/admin/users/2/status",expect.objectContaining({method:"PATCH",body:'{"status":"SUSPENDED"}'})));
});
it("renders retryable server error", async () => {
  vi.mocked(request).mockRejectedValue(new Error("Forbidden")); render(<Admin actorId={1} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Forbidden");
});
