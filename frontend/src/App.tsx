import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderPlus,
  LayoutGrid,
  Link2,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Share2,
  Shield,
  Upload,
  Users,
  X,
} from "lucide-react";
import { AccountGate, Profile } from "./Account";
import { Admin } from "./Admin";
import { Analytics } from "./Analytics";
import { request } from "./api";
import { BrandMark } from "./components";
import { formatBytes } from "./format";
import { Overview } from "./Overview";
import { RecipientShare } from "./RecipientShare";
import { Shares } from "./Shares";
import { ShortLinks } from "./shortener/ShortLinks";
import { VaultFiles } from "./vault/VaultFiles";

export type WorkspaceSection =
  | "Overview"
  | "My files"
  | "Shared with me"
  | "Transfers"
  | "Short links"
  | "Analytics"
  | "Settings"
  | "Admin";

export type ShortLinkDraft = {
  targetUrl: string;
  shareId?: number;
  shareLabel?: string;
};

type QuotaInfo = { usedBytes: number; quotaBytes: number };

const navItems: { id: WorkspaceSection; label: string; icon: typeof LayoutGrid }[] = [
  { id: "Overview", label: "Overview", icon: LayoutGrid },
  { id: "My files", label: "My files", icon: Folder },
  { id: "Shared with me", label: "Shared with me", icon: Users },
  { id: "Transfers", label: "Transfers", icon: Share2 },
  { id: "Short links", label: "Short links", icon: Link2 },
  { id: "Analytics", label: "Analytics", icon: BarChart3 },
  { id: "Settings", label: "Settings", icon: Settings },
];

const searchPlaceholders: Partial<Record<WorkspaceSection, string>> = {
  Overview: "Search recent files…",
  "My files": "Search files and folders…",
  "Shared with me": "Search shared files…",
  Transfers: "Search shares…",
  "Short links": "Search short links…",
  Admin: "Search users…",
};

export function App() {
  const [section, setSection] = useState<WorkspaceSection>("Overview");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [shareTargetFileId, setShareTargetFileId] = useState<number | undefined>();
  const [shortLinkDraft, setShortLinkDraft] = useState<ShortLinkDraft | undefined>();
  const [health, setHealth] = useState<"loading" | "UP" | "error">("loading");
  const [quota, setQuota] = useState<QuotaInfo>();

  const checkHealth = useCallback(async () => {
    setHealth("loading");
    try {
      const result = await request<{ status: string }>("/api/health");
      setHealth(result.status === "UP" ? "UP" : "error");
    } catch {
      setHealth("error");
    }
  }, []);

  const loadQuota = useCallback(async () => {
    try {
      const files = await request<{ usedBytes: number; quotaBytes: number }>(
        "/api/files?page=0&size=1",
      );
      if (typeof files.usedBytes === "number" && typeof files.quotaBytes === "number") {
        setQuota({ usedBytes: files.usedBytes, quotaBytes: files.quotaBytes });
      }
    } catch {
      /* Quota stays omitted if user is unauthenticated or API unavailable. */
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  if (window.location.pathname === "/s") return <RecipientShare />;

  return (
    <AccountGate showLanding>
      {(user, signOut) => (
        <WorkspaceInner
          user={user}
          signOut={signOut}
          section={section}
          setSection={(next) => {
            setSection(next);
            setSearchQuery("");
            setMobileOpen(false);
            setCreateMenuOpen(false);
            setProfileMenuOpen(false);
            if (next !== "Transfers") setShareTargetFileId(undefined);
            if (next !== "Short links") setShortLinkDraft(undefined);
          }}
          collapsed={collapsed}
          setCollapsed={setCollapsed}
          mobileOpen={mobileOpen}
          setMobileOpen={setMobileOpen}
          createMenuOpen={createMenuOpen}
          setCreateMenuOpen={setCreateMenuOpen}
          profileMenuOpen={profileMenuOpen}
          setProfileMenuOpen={setProfileMenuOpen}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          shareTargetFileId={shareTargetFileId}
          onShareFile={(fileId) => {
            setShareTargetFileId(fileId);
            setSection("Transfers");
          }}
          shortLinkDraft={shortLinkDraft}
          onShortenShare={(draft) => {
            setShortLinkDraft(draft);
            setSection("Short links");
          }}
          onClearShortLinkDraft={() => setShortLinkDraft(undefined)}
          health={health}
          onRetryHealth={() => void checkHealth()}
          quota={quota}
          onRefreshQuota={() => void loadQuota()}
        />
      )}
    </AccountGate>
  );
}

function WorkspaceInner({
  user,
  signOut,
  section,
  setSection,
  collapsed,
  setCollapsed,
  mobileOpen,
  setMobileOpen,
  createMenuOpen,
  setCreateMenuOpen,
  profileMenuOpen,
  setProfileMenuOpen,
  searchQuery,
  setSearchQuery,
  shareTargetFileId,
  onShareFile,
  shortLinkDraft,
  onShortenShare,
  onClearShortLinkDraft,
  health,
  onRetryHealth,
  quota,
  onRefreshQuota,
}: {
  user: { id?: number; email?: string; roles?: ("USER" | "ADMIN")[] };
  signOut?: () => Promise<void>;
  section: WorkspaceSection;
  setSection: (s: WorkspaceSection) => void;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  mobileOpen: boolean;
  setMobileOpen: (v: boolean) => void;
  createMenuOpen: boolean;
  setCreateMenuOpen: (v: boolean) => void;
  profileMenuOpen: boolean;
  setProfileMenuOpen: (v: boolean) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  shareTargetFileId?: number;
  onShareFile: (fileId: number) => void;
  shortLinkDraft?: ShortLinkDraft;
  onShortenShare: (draft: ShortLinkDraft) => void;
  onClearShortLinkDraft: () => void;
  health: "loading" | "UP" | "error";
  onRetryHealth: () => void;
  quota?: QuotaInfo;
  onRefreshQuota: () => void;
}) {
  useEffect(() => {
    onRefreshQuota();
  }, [onRefreshQuota]);

  const isAdmin = !!user.roles?.includes("ADMIN");
  const initial = (user.email?.[0] ?? "U").toUpperCase();
  const quotaPct =
    quota && quota.quotaBytes > 0
      ? Math.min(100, Math.round((quota.usedBytes / quota.quotaBytes) * 100))
      : 0;

  return (
    <div className={`workspace-shell${collapsed ? " collapsed" : ""}`}>
      <a className="skip" href="#content">
        Skip to content
      </a>

      {mobileOpen && (
        <div
          className="mobile-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside className={`sidebar${mobileOpen ? " mobile-open" : ""}`} aria-label="Workspace sidebar">
        <div className="sidebar-top">
          <a href="/" className="brand-mark">
            <BrandMark compact={collapsed} />
          </a>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </button>
        </div>

        <div className="sidebar-create-wrap">
          <button
            type="button"
            className={`btn btn-primary${collapsed ? " btn-icon" : " btn-full"}`}
            aria-haspopup="menu"
            aria-expanded={createMenuOpen}
            aria-label="Create new"
            onClick={() => setCreateMenuOpen(!createMenuOpen)}
          >
            <Plus size={15} />
            {!collapsed && <span>Create new</span>}
          </button>
          {createMenuOpen && (
            <div className="menu-popover" role="menu" style={{ left: 0, right: "auto" }}>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => setSection("My files")}
              >
                <Upload size={14} />
                <span>Upload file</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => setSection("My files")}
              >
                <FolderPlus size={14} />
                <span>New folder</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => setSection("Transfers")}
              >
                <Share2 size={14} />
                <span>Create share</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => setSection("Short links")}
              >
                <Link2 size={14} />
                <span>New short link</span>
              </button>
            </div>
          )}
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="sidebar-nav-btn"
              aria-current={section === id ? "page" : undefined}
              title={collapsed ? label : undefined}
              onClick={() => setSection(id)}
            >
              <Icon size={16} />
              {!collapsed && <span>{label}</span>}
            </button>
          ))}
          {isAdmin && (
            <>
              <div className="sidebar-divider" />
              <button
                type="button"
                className="sidebar-nav-btn"
                aria-current={section === "Admin" ? "page" : undefined}
                title={collapsed ? "Admin" : undefined}
                onClick={() => setSection("Admin")}
              >
                <Shield size={16} />
                {!collapsed && <span>Admin</span>}
              </button>
            </>
          )}
        </nav>

        {!collapsed && quota && (
          <div className="sidebar-quota" aria-label="Sidebar storage usage">
            <span className="sidebar-quota-label">Storage used</span>
            <div className="quota-bar-track">
              <div className="quota-bar-fill" style={{ width: `${quotaPct}%` }} />
            </div>
            <span className="sidebar-quota-meta">
              {formatBytes(quota.usedBytes)} of {formatBytes(quota.quotaBytes)}
            </span>
          </div>
        )}
      </aside>

      <div className="workspace-main-col">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="btn btn-ghost btn-icon mobile-menu-btn"
              aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
              onClick={() => setMobileOpen(!mobileOpen)}
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <span className="topbar-crumb">{section}</span>
          </div>

          <div className="topbar-right">
            {searchPlaceholders[section] && (
              <div className="search-input-wrap">
                <Search size={14} aria-hidden="true" />
                <input
                  type="search"
                  className="search-input"
                  aria-label={searchPlaceholders[section]}
                  placeholder={searchPlaceholders[section]}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            )}

            <div className="menu-wrap">
              <button
                type="button"
                className="avatar-btn"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen(!profileMenuOpen)}
              >
                {initial}
              </button>
              {profileMenuOpen && (
                <div className="menu-popover" role="menu">
                  {user.email && (
                    <div
                      style={{
                        padding: "6px 10px",
                        fontSize: 12,
                        color: "var(--text-muted)",
                        borderBottom: "1px solid var(--border)",
                        marginBottom: 4,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {user.email}
                    </div>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => setSection("Settings")}
                  >
                    <Settings size={14} />
                    <span>Settings</span>
                  </button>
                  <a href="/s" role="menuitem" className="menu-item">
                    <Share2 size={14} />
                    <span>Recipient page</span>
                  </a>
                  {signOut && (
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item danger"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        void signOut();
                      }}
                    >
                      <LogOut size={14} />
                      <span>Sign out</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        <main id="content" className="workspace-content">
          {section === "Overview" && (
            <Overview
              health={health}
              onRetryHealth={onRetryHealth}
              onNavigate={setSection}
              searchFilter={searchQuery}
            />
          )}
          {section === "My files" && (
            <VaultFiles
              key="mine"
              initialView="mine"
              searchFilter={searchQuery}
              externalSearch
              onShareFile={onShareFile}
              onStorageChanged={onRefreshQuota}
            />
          )}
          {section === "Shared with me" && (
            <VaultFiles
              key="shared"
              initialView="shared"
              searchFilter={searchQuery}
              externalSearch
            />
          )}
          {section === "Transfers" && (
            <Shares
              initialFileId={shareTargetFileId}
              searchFilter={searchQuery}
              onShortenShare={onShortenShare}
            />
          )}
          {section === "Short links" && (
            <ShortLinks
              searchFilter={searchQuery}
              externalSearch
              initialDraft={shortLinkDraft}
              onDraftConsumed={onClearShortLinkDraft}
            />
          )}
          {section === "Analytics" && <Analytics />}
          {section === "Settings" && <Profile onSignOut={signOut} />}
          {section === "Admin" && isAdmin && (
            <Admin
              actorId={user.id ?? 0}
              searchFilter={searchQuery}
              externalSearch
            />
          )}
        </main>
      </div>
    </div>
  );
}
