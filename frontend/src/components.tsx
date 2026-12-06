import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  Check,
  Copy,
  Eye,
  EyeOff,
  File,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  MoreHorizontal,
  ShieldCheck,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import { detectFileKind } from "./format";

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="brand-mark">
      <span className="brand-icon" aria-hidden="true">
        <ShieldCheck size={16} strokeWidth={2.2} />
      </span>
      {!compact && <span>dVault</span>}
    </span>
  );
}

export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return (
    <p role="status" aria-live="polite" className="loading-inline">
      {children}
    </p>
  );
}

export function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div className="skeleton-list" role="status" aria-label="Loading content">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton-row" />
      ))}
    </div>
  );
}

export function ErrorNotice({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  return (
    <div role="alert" className="notice">
      <p>{message}</p>
      {retry && (
        <button type="button" className="btn btn-sm" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon" aria-hidden="true">
        {icon}
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function Field({
  id,
  label,
  error,
  passwordToggle,
  type,
  ...input
}: React.InputHTMLAttributes<HTMLInputElement> & {
  id: string;
  label: string;
  error?: string;
  passwordToggle?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const canToggle = passwordToggle && type === "password";
  const resolvedType = canToggle ? (visible ? "text" : "password") : type;

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={`field-input-wrap${canToggle ? " has-toggle" : ""}`}>
        <input
          {...input}
          id={id}
          type={resolvedType}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        {canToggle && (
          <button
            type="button"
            className="field-toggle"
            aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => setVisible((v) => !v)}
          >
            {visible ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        )}
      </div>
      {error && (
        <span id={`${id}-error`} className="field-error">
          {error}
        </span>
      )}
    </div>
  );
}

export function CopyButton({
  text,
  label = "Copy",
  ariaLabel,
  className = "btn btn-sm",
}: {
  text: string;
  label?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const el = document.createElement("textarea");
        el.value = text;
        el.style.position = "fixed";
        el.style.opacity = "0";
        document.body.append(el);
        el.select();
        document.execCommand("copy");
        el.remove();
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      className={className}
      aria-label={ariaLabel ?? label}
      onClick={() => void handleCopy()}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {label && <span>{copied ? "Copied" : label}</span>}
    </button>
  );
}

export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      if (typeof el.showModal === "function") el.showModal();
      else el.setAttribute("open", "");
    } else if (!open && el.open) {
      if (typeof el.close === "function") el.close();
      else el.removeAttribute("open");
    }
  }, [open]);

  return (
    <dialog ref={ref} aria-label={title} onCancel={onClose} onClose={onClose}>
      <div className="dialog-head">
        <h2>{title}</h2>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label="Close"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </div>
      <div className="dialog-body">{children}</div>
      <div className="dialog-foot">
        <button type="button" className="btn btn-sm" onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}

export type MenuItem = {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  href?: string;
  download?: string;
  danger?: boolean;
  disabled?: boolean;
};

export function ActionMenu({
  label,
  items,
}: {
  label: string;
  items: MenuItem[];
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={wrapRef}>
      <button
        type="button"
        className="btn btn-ghost btn-icon"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div className="menu-popover" role="menu">
          {items.map((item) =>
            item.href ? (
              <a
                key={item.label}
                href={item.href}
                download={item.download}
                role="menuitem"
                className={`menu-item${item.danger ? " danger" : ""}`}
                onClick={() => setOpen(false)}
              >
                {item.icon}
                <span>{item.label}</span>
              </a>
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                className={`menu-item${item.danger ? " danger" : ""}`}
                onClick={() => {
                  setOpen(false);
                  item.onClick?.();
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function FileTypeIcon({
  name,
  contentType,
  isFolder = false,
}: {
  name: string;
  contentType?: string;
  isFolder?: boolean;
}) {
  if (isFolder) {
    return (
      <span className="row-icon folder" aria-hidden="true">
        <Folder size={15} />
      </span>
    );
  }
  const kind = detectFileKind(name, contentType);
  const icon =
    kind === "image" ? (
      <FileImage size={15} />
    ) : kind === "archive" ? (
      <Archive size={15} />
    ) : kind === "code" ? (
      <FileCode2 size={15} />
    ) : kind === "pdf" || kind === "text" ? (
      <FileText size={15} />
    ) : (
      <File size={15} />
    );
  return (
    <span className="row-icon" aria-hidden="true">
      {icon}
    </span>
  );
}

export function QrCodeModal({
  url,
  title,
  onClose,
}: {
  url: string | null;
  title: string;
  onClose: () => void;
}) {
  const [dataUrl, setDataUrl] = useState<string>("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!url) {
      setDataUrl("");
      setError("");
      return;
    }
    QRCode.toDataURL(url, { width: 220, margin: 1, color: { dark: "#191919", light: "#FFFFFF" } })
      .then((result) => {
        if (active) {
          setDataUrl(result);
          setError("");
        }
      })
      .catch(() => {
        if (active) setError("Could not generate QR code for this link.");
      });
    return () => {
      active = false;
    };
  }, [url]);

  return (
    <Dialog open={!!url} title={title} onClose={onClose}>
      {url && (
        <div className="qr-box">
          {error ? (
            <ErrorNotice message={error} />
          ) : dataUrl ? (
            <img src={dataUrl} alt={`QR code for ${url}`} />
          ) : (
            <Loading>Generating QR code…</Loading>
          )}
          <span className="credential-code">{url}</span>
          <CopyButton text={url} label="Copy link" />
        </div>
      )}
    </Dialog>
  );
}
