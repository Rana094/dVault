import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Analytics } from "./Analytics";
import { request } from "./api";

vi.mock("./api", () => ({ request: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const summary = {
  files: 2,
  usedBytes: 1024,
  shortLinks: 1,
  shares: 3,
  clicks: 12,
  downloads: 5,
  pendingEvents: 0,
};

it("shows real owner statistics and refreshes from the API", async () => {
  vi.mocked(request)
    .mockResolvedValueOnce(summary)
    .mockResolvedValueOnce({ ...summary, clicks: 13, pendingEvents: 2 });
  render(<Analytics />);
  const stats = await screen.findByLabelText("Activity summary");
  expect(within(stats).getByText("12")).toBeInTheDocument();
  expect(within(stats).getByText("1,024 bytes")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Refresh activity" }));
  expect(await within(stats).findByText("13")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(
    "2 activity events are waiting",
  );
  expect(request).toHaveBeenNthCalledWith(2, "/api/analytics");
});

it("shows a truthful empty state and retries errors without fabricated counts", async () => {
  vi.mocked(request)
    .mockRejectedValueOnce(new Error("Activity unavailable"))
    .mockResolvedValueOnce({ ...summary, clicks: 0, downloads: 0 });
  render(<Analytics />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Activity unavailable",
  );
  expect(screen.queryByText("12")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText(/No recorded activity yet/)).toBeInTheDocument();
});
