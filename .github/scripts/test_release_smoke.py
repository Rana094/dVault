import json
import unittest
from release_smoke import run_smoke, validate_base_url


class StubClient:
    def __init__(self):
        self.health_status = "UP"
        self.leak_private = False
        self.registered = {}
        self.logged_in = None
        self.urls = {}
        self.next_id = 1
        self.calls = []

    def request(self, method, path, *, payload=None, headers=None):
        headers = headers or {}
        self.calls.append((method, path))
        if method == "GET":
            if path == "/api/health":
                return 200, {}, json.dumps({"status": self.health_status}).encode("utf-8")
            if path in ("/", "/s"):
                return 200, {}, b"<!doctype html><html><body>dVault</body></html>"
            if path == "/api/auth/csrf":
                return 200, {}, json.dumps({"headerName": "X-CSRF-TOKEN", "token": "stub-csrf"}).encode("utf-8")
            if path in ("/api/users/me", "/api/auth/session") and self.logged_in:
                return 200, {}, json.dumps({"id": 1, "email": self.logged_in, "roles": ["USER"]}).encode("utf-8")
            if path.startswith("/api/"):
                if self.leak_private:
                    return 200, {}, b'{"leaked":true}'
                return 401, {}, b'{"code":"UNAUTHENTICATED"}'
            if path.startswith("/u/"):
                alias = path[len("/u/"):]
                if alias in self.urls:
                    return 302, {"Location": self.urls[alias]["targetUrl"]}, b""
                return 404, {}, b'{"code":"URL_NOT_FOUND"}'
            return 404, {}, b""

        if headers.get("X-CSRF-TOKEN") != "stub-csrf":
            return 403, {}, b'{"code":"FORBIDDEN"}'

        if method == "POST":
            if path == "/api/auth/register":
                self.registered[payload["email"]] = payload["password"]
                return 201, {}, json.dumps({"id": 1, "email": payload["email"], "roles": ["USER"]}).encode("utf-8")
            if path == "/api/auth/login":
                if self.registered.get(payload.get("email")) == payload.get("password"):
                    self.logged_in = payload["email"]
                    return 200, {}, json.dumps({"id": 1, "email": payload["email"], "roles": ["USER"]}).encode("utf-8")
                return 401, {}, b'{"code":"UNAUTHENTICATED"}'
            if path == "/api/urls":
                uid = self.next_id
                self.next_id += 1
                self.urls[payload["alias"]] = {"id": uid, "targetUrl": payload["targetUrl"]}
                return 201, {}, json.dumps({"id": uid, "alias": payload["alias"]}).encode("utf-8")
            if path == "/api/auth/logout":
                self.logged_in = None
                return 204, {}, b""

        if method == "DELETE" and path.startswith("/api/urls/"):
            target_id = int(path.rsplit("/", 1)[-1])
            for alias, item in list(self.urls.items()):
                if item["id"] == target_id:
                    del self.urls[alias]
                    return 204, {}, b""
        return 404, {}, b""


class ReleaseSmokeTests(unittest.TestCase):
    def test_rejects_invalid_or_credentialed_base_urls(self):
        for bad in ("", "ftp://example.com", "https://user:pass@example.com", "https://example.com?a=1"):
            with self.assertRaises(RuntimeError):
                validate_base_url(bad)

    def test_readonly_smoke_passes_on_healthy_origin(self):
        client = StubClient()
        result = run_smoke("https://dvault.example.com/", client=client)
        self.assertEqual("https://dvault.example.com", result["baseUrl"])
        self.assertIn("health:200:UP", result["checks"])
        self.assertIn("anonymous-guards:401", result["checks"])
        self.assertIn("missing-redirect:404", result["checks"])

    def test_fails_when_health_is_down_or_private_endpoint_leaks(self):
        client = StubClient()
        client.health_status = "DOWN"
        with self.assertRaisesRegex(RuntimeError, "health"):
            run_smoke("https://dvault.example.com", client=client)

        client.health_status = "UP"
        client.leak_private = True
        with self.assertRaisesRegex(RuntimeError, "expected 401"):
            run_smoke("https://dvault.example.com", client=client)

    def test_opt_in_write_flow_exercises_auth_csrf_redirect_and_logout(self):
        client = StubClient()
        result = run_smoke("http://127.0.0.1:8080", check_write_flow=True, client=client)
        self.assertIn("write-flow:register-login-url-redirect-logout", result["checks"])
        self.assertIsNone(client.logged_in)
        self.assertEqual({}, client.urls)
