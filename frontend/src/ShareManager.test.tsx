import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { request } from "./api";
import { ShareManager } from "./ShareManager";
vi.mock("./api",()=>({request:vi.fn()}));
afterEach(()=>{cleanup();vi.resetAllMocks();});
const share={id:9,fileId:7,policy:"PUBLIC",expiresAt:null,maxDownloads:2,downloadCount:1,revokedAt:null,codeEnabled:true};
it("loads owner details, saves immutable code setting, and confirms irreversible revocation",async()=>{
  vi.mocked(request).mockImplementation(async(path,opts)=> path.includes("/revoke") ? {...share,revokedAt:"2026-12-06T00:00:00Z"} : path.includes("?") ? {content:[share],totalPages:1} : opts?.method ? {...share,maxDownloads:3} : share);
  render(<ShareManager />);
  fireEvent.click(await screen.findByRole("button",{name:"Share #9"}));
  await screen.findByLabelText("Download limit");
  fireEvent.change(screen.getByLabelText("Download limit"),{target:{value:"3"}});
  fireEvent.submit(screen.getByRole("button",{name:"Save share"}).closest("form")!);
  await waitFor(()=>expect(request).toHaveBeenCalledWith("/api/shares/9",expect.objectContaining({method:"PUT",body:expect.stringContaining('"codeEnabled":true')})));
  fireEvent.click(screen.getByRole("button",{name:"Revoke share"}));
  expect(request).not.toHaveBeenCalledWith("/api/shares/9/revoke",expect.anything());
  fireEvent.click(screen.getByRole("button",{name:"Confirm revoke"}));
  expect(await screen.findByText("This share is permanently revoked.")).toBeInTheDocument();
});
it("paginates and keeps a failed update visible for retry",async()=>{
  vi.mocked(request).mockImplementation(async(path,opts)=> {if(opts) throw new Error("Expiry must be in the future"); return path.includes("?") ? {content:[share],totalPages:2} : share;});
  render(<ShareManager />); fireEvent.click(await screen.findByRole("button",{name:"Next shares"}));
  await waitFor(()=>expect(request).toHaveBeenCalledWith("/api/shares?page=1&size=10"));
  fireEvent.click(await screen.findByRole("button",{name:"Share #9"}));
  fireEvent.submit((await screen.findByRole("button",{name:"Save share"})).closest("form")!);
  expect(await screen.findByRole("alert")).toHaveTextContent("Expiry must be in the future");
  expect(screen.getByLabelText("Download limit")).toBeInTheDocument();
});
