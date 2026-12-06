import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError, getCsrfHeader, request } from "./api";
import { RecipientShare, recipientCredential } from "./RecipientShare";
vi.mock("./api",async(importOriginal)=>({...await importOriginal<object>(),request:vi.fn(),getCsrfHeader:vi.fn()}));
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();});
const token="a".repeat(64);
function open() {render(<RecipientShare />);fireEvent.change(screen.getByLabelText("Share link or code"),{target:{value:token}});fireEvent.click(screen.getByRole("button",{name:"Open share"}));}
it("previews without login and downloads using CSRF POST without putting secrets in the URL",async()=>{
 vi.mocked(request).mockResolvedValue({filename:"report.txt",sizeBytes:3,policy:"PUBLIC",expiresAt:null});
 vi.mocked(getCsrfHeader).mockResolvedValue({headerName:"X-CSRF-TOKEN",token:"csrf"});
 const fetchMock=vi.fn().mockResolvedValue(new Response("abc"));vi.stubGlobal("fetch",fetchMock);
 Object.defineProperty(URL,"createObjectURL",{configurable:true,value:vi.fn().mockReturnValue("blob:test")});
 Object.defineProperty(URL,"revokeObjectURL",{configurable:true,value:vi.fn()});
 vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});
 open();await screen.findByText("report.txt");fireEvent.click(screen.getByRole("button",{name:"Download file"}));
 expect(await screen.findByText(/Download received/)).toBeInTheDocument();
 expect(fetchMock).toHaveBeenCalledWith("/api/public/shares/download",expect.objectContaining({method:"POST",headers:expect.objectContaining({"X-CSRF-TOKEN":"csrf"}),body:JSON.stringify({token,password:null})}));
});
it.each([[403,"Access denied"],[410,"revoked or its download limit"],[429,"Wait one minute"],[503,"temporarily unavailable"]])("explains recipient failure %s",async(status,message)=>{
 vi.mocked(request).mockRejectedValue(new ApiError(status,"failed"));open();expect(await screen.findByRole("alert")).toHaveTextContent(message);
});
it("normalizes codes and only accepts recipient URLs from this origin",()=>{
 expect(recipientCredential("abcdef0123456789abcd")).toEqual({code:"ABCDEF0123456789ABCD"});
 expect(recipientCredential(`${window.location.origin}/s#${token}`)).toEqual({token});
 expect(()=>recipientCredential(`https://untrusted.example/s#${token}`)).toThrow(/valid share/);
});
it("distinguishes expired shares and sends share passwords only in JSON",async()=>{
 vi.mocked(request).mockRejectedValueOnce(new ApiError(410,"Share has expired",{status:410,code:"SHARE_EXPIRED",message:"Share has expired",path:"/api/public/shares/redeem",timestamp:"2026-12-06T00:00:00Z",fieldErrors:{}}));
 render(<RecipientShare />);
 fireEvent.change(screen.getByLabelText("Share link or code"),{target:{value:"abcdef0123456789abcd"}});
 fireEvent.change(screen.getByLabelText("Share password (if required)"),{target:{value:"secret-passphrase"}});
 fireEvent.click(screen.getByRole("button",{name:"Open share"}));
 expect(await screen.findByRole("alert")).toHaveTextContent("This share has expired.");
 expect(request).toHaveBeenCalledWith("/api/public/shares/redeem",expect.objectContaining({method:"POST",body:JSON.stringify({code:"ABCDEF0123456789ABCD",password:"secret-passphrase"})}));
});
it("switches to sign-in for restricted shares and preserves the entered credential on return",()=>{
 render(<RecipientShare />);
 fireEvent.change(screen.getByLabelText("Share link or code"),{target:{value:token}});
 fireEvent.click(screen.getByRole("button",{name:"Sign in for restricted access"}));
 fireEvent.click(screen.getByRole("button",{name:"Back to share"}));
 expect(screen.getByLabelText("Share link or code")).toHaveValue(token);
});
