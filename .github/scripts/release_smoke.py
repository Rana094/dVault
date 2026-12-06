"""Reusable public health and API smoke verifier for dVault releases.

Usage:
  python3 .github/scripts/release_smoke.py --base-url https://your-service.onrender.com
  python3 .github/scripts/release_smoke.py --base-url http://127.0.0.1:8080 --check-write-flow

Never commit or echo live credentials, session cookies, or CSRF tokens.
"""
import argparse
import http.cookiejar
import json
import secrets
import urllib.error
import urllib.parse
import urllib.request


class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def validate_base_url(raw_url: str) -> str:
    if not raw_url or not raw_url.strip():
        raise RuntimeError("Base URL is required")
    parsed = urllib.parse.urlsplit(raw_url.strip())
    if parsed.scheme not in {"http", "https"}:
        raise RuntimeError("Base URL must use http or https")
    if not parsed.hostname or parsed.username or parsed.password:
        raise RuntimeError("Base URL must have a valid host and no embedded credentials")
    if parsed.query or parsed.fragment:
        raise RuntimeError("Base URL must not include query parameters or fragments")
    return raw_url.strip().rstrip("/")


class SmokeClient:
    def __init__(self, base_url: str, timeout: int = 20):
        self.base_url = validate_base_url(base_url)
        self.timeout = timeout
        self.cookies = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.cookies),
            NoRedirectHandler(),
        )

    def request(self, method: str, path: str, *, payload=None, headers=None):
        req_headers = dict(headers or {})
        body = None
        if payload is not None:
            body = json.dumps(payload).encode("utf-8")
            req_headers.setdefault("Content-Type", "application/json")
        req = urllib.request.Request(
            self.base_url + path,
            data=body,
            headers=req_headers,
            method=method,
        )
        try:
            with self.opener.open(req, timeout=self.timeout) as resp:
                return resp.status, dict(resp.headers.items()), resp.read()
        except urllib.error.HTTPError as err:
            return err.code, dict(err.headers.items()), err.read()
        except urllib.error.URLError as err:
            raise RuntimeError(f"Request to {path} failed: {err.reason}") from None


def parse_json(body: bytes, path: str):
    try:
        return json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise RuntimeError(f"Expected JSON response from {path}") from None


def fetch_csrf(client: SmokeClient):
    status, _, body = client.request("GET", "/api/auth/csrf")
    if status != 200:
        raise RuntimeError(f"GET /api/auth/csrf returned {status}, expected 200")
    data = parse_json(body, "/api/auth/csrf")
    header_name = data.get("headerName")
    token = data.get("token")
    if not header_name or not token:
        raise RuntimeError("CSRF response missing headerName or token")
    return {header_name: token}


def run_smoke(base_url: str, *, check_write_flow: bool = False, timeout: int = 20, client=None) -> dict:
    client = client or SmokeClient(base_url, timeout=timeout)
    summary = {"baseUrl": validate_base_url(base_url), "checks": []}

    status, _, body = client.request("GET", "/api/health")
    if status != 200 or parse_json(body, "/api/health").get("status") != "UP":
        raise RuntimeError(f"GET /api/health failed with status {status}")
    summary["checks"].append("health:200:UP")

    for page in ("/", "/s"):
        status, _, body = client.request("GET", page)
        text = body.decode("utf-8", errors="ignore").lower()
        if status != 200 or "<html" not in text:
            raise RuntimeError(f"GET {page} did not serve the workspace HTML (status {status})")
        summary["checks"].append(f"spa:{page}:200")

    csrf_headers = fetch_csrf(client)
    summary["checks"].append("csrf:200")

    for private_path in (
        "/api/auth/session",
        "/api/users/me",
        "/api/files",
        "/api/shares",
        "/api/analytics",
        "/api/admin/summary",
    ):
        status, _, _ = client.request("GET", private_path)
        if status != 401:
            raise RuntimeError(f"Anonymous GET {private_path} returned {status}, expected 401")
    summary["checks"].append("anonymous-guards:401")

    missing_alias = "smoke-missing-" + secrets.token_hex(4)
    status, _, _ = client.request("GET", f"/u/{missing_alias}")
    if status != 404:
        raise RuntimeError(f"GET /u/{missing_alias} returned {status}, expected 404")
    summary["checks"].append("missing-redirect:404")

    if check_write_flow:
        suffix = secrets.token_hex(6)
        email = f"smoke-{suffix}@example.com"
        password = "SmokeVerifyPass-" + secrets.token_hex(6)
        status, _, _ = client.request(
            "POST",
            "/api/auth/register",
            payload={"email": email, "password": password},
            headers=csrf_headers,
        )
        if status != 201:
            raise RuntimeError(f"POST /api/auth/register returned {status}, expected 201")
        csrf_headers = fetch_csrf(client)
        status, _, _ = client.request(
            "POST",
            "/api/auth/login",
            payload={"email": email, "password": password},
            headers=csrf_headers,
        )
        if status != 200:
            raise RuntimeError(f"POST /api/auth/login returned {status}, expected 200")
        csrf_headers = fetch_csrf(client)
        status, _, body = client.request("GET", "/api/users/me")
        if status != 200 or parse_json(body, "/api/users/me").get("email") != email:
            raise RuntimeError(f"GET /api/users/me failed after login (status {status})")

        alias = f"smk-{suffix}"
        status, _, body = client.request(
            "POST",
            "/api/urls",
            payload={"targetUrl": "https://example.org/dvault-smoke", "alias": alias, "active": True},
            headers=csrf_headers,
        )
        if status != 201:
            raise RuntimeError(f"POST /api/urls returned {status}, expected 201")
        url_id = parse_json(body, "/api/urls")["id"]

        status, headers, _ = client.request("GET", f"/u/{alias}")
        location = headers.get("Location") or headers.get("location")
        if status != 302 or location != "https://example.org/dvault-smoke":
            raise RuntimeError(f"GET /u/{alias} returned {status} (location={location})")

        status, _, _ = client.request("DELETE", f"/api/urls/{url_id}", headers=csrf_headers)
        if status != 204:
            raise RuntimeError(f"DELETE /api/urls/{url_id} returned {status}, expected 204")

        status, _, _ = client.request("POST", "/api/auth/logout", headers=csrf_headers)
        if status != 204:
            raise RuntimeError(f"POST /api/auth/logout returned {status}, expected 204")
        status, _, _ = client.request("GET", "/api/auth/session")
        if status != 401:
            raise RuntimeError(f"Session remained valid after logout (status {status})")
        summary["checks"].append("write-flow:register-login-url-redirect-logout")

    return summary


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Verify a running dVault deployment.")
    parser.add_argument("--base-url", required=True, help="Target origin, e.g. https://dvault.onrender.com")
    parser.add_argument(
        "--check-write-flow",
        action="store_true",
        help="Also exercise register/login/short-link/redirect/logout (use only on disposable/staging environments)",
    )
    parser.add_argument("--timeout", type=int, default=20, help="Per-request timeout in seconds")
    args = parser.parse_args(argv)
    result = run_smoke(args.base_url, check_write_flow=args.check_write_flow, timeout=args.timeout)
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RuntimeError as exc:
        raise SystemExit(f"Smoke verification failed: {exc}") from None
