import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App } from "./App";
import { Field } from "./components";

vi.mock("./Analytics", () => ({ Analytics: () => null }));
vi.mock("./Account", () => ({
  AccountGate: ({
    children,
  }: {
    children: (user: object, signOut?: () => Promise<void>) => unknown;
  }) => children({ id: 1, email: "rana@example.com", roles: ["USER"] }),
  Profile: () => <h1>Settings</h1>,
}));

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});

afterEach(cleanup);

function mockWorkspaceResponses(healthOk: boolean) {
  fetchMock.mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/health") {
      return healthOk
        ? Promise.resolve(new Response('{"status":"UP"}'))
        : Promise.reject(new Error("offline"));
    }
    if (url === "/api/analytics") {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            clicks: 0,
            downloads: 0,
            pendingEvents: 0,
            files: 0,
            usedBytes: 0,
            shortLinks: 0,
            shares: 0,
          }),
        ),
      );
    }
    if (url.startsWith("/api/folders")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({ current: null, breadcrumbs: [], folders: [] }),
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
          usedBytes: 0,
          quotaBytes: 1048576,
        }),
      ),
    );
  });
}

it("renders the responsive shell and real health response", async () => {
  mockWorkspaceResponses(true);
  render(<App />);
  expect(
    screen.getByRole("navigation", { name: "Main navigation" }),
  ).toBeInTheDocument();
  expect(await screen.findByText("Server connected")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Admin" })).not.toBeInTheDocument();
  expect(screen.getByPlaceholderText("Search recent files…")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "My files" }));
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
    "My files",
  );
  expect(screen.getByPlaceholderText("Search files and folders…")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
});

it("shows a retryable error and recovers", async () => {
  let healthCalls = 0;
  fetchMock.mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/health") {
      healthCalls += 1;
      return healthCalls === 1
        ? Promise.reject(new Error("offline"))
        : Promise.resolve(new Response('{"status":"UP"}'));
    }
    if (url === "/api/analytics") {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            clicks: 0,
            downloads: 0,
            pendingEvents: 0,
            files: 0,
            usedBytes: 0,
            shortLinks: 0,
            shares: 0,
          }),
        ),
      );
    }
    return Promise.resolve(
      new Response(
        JSON.stringify({
          content: [],
          page: 0,
          size: 5,
          totalElements: 0,
          totalPages: 0,
          usedBytes: 0,
          quotaBytes: 1048576,
        }),
      ),
    );
  });

  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not reach the dVault API.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Server connected")).toBeInTheDocument();
});

it("associates field labels and validation messages", () => {
  render(<Field id="email" label="Email" error="Enter a valid email" />);
  expect(screen.getByLabelText("Email")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(
    "Enter a valid email",
  );
});
