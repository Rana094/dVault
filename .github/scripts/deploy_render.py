"""Main-only CI entry point. Do not print deploy hook URLs or API credentials."""
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request


def request_json(url, *, token=None, method="GET"):
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = urllib.request.Request(url, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)
    except (urllib.error.URLError, ValueError):
        # urllib exceptions can contain a secret URL: never echo them.
        raise RuntimeError("Render or health request failed; check service status and configuration") from None


def configuration(env):
    if env.get("GITHUB_EVENT_NAME") != "push" or env.get("GITHUB_REF") != "refs/heads/main":
        raise RuntimeError("Deployment requires a push to main")
    names = ("RENDER_DEPLOY_HOOK_URL", "RENDER_API_KEY", "RENDER_SERVICE_ID", "RENDER_PUBLIC_URL", "GITHUB_SHA")
    if any(not env.get(name) for name in names):
        raise RuntimeError("Required Render deployment configuration is missing")
    hook, key, service, public, sha = (env[name] for name in names)
    parsed = urllib.parse.urlsplit(hook)
    if parsed.scheme != "https" or parsed.hostname != "api.render.com" or parsed.path != "/deploy/" + service:
        raise RuntimeError("Invalid Render deploy hook configuration")
    if not re.fullmatch(r"srv-[A-Za-z0-9]+", service) or not re.fullmatch(r"[a-f0-9]{40}", sha):
        raise RuntimeError("Invalid service or commit identifier")
    if urllib.parse.urlsplit(public).scheme != "https":
        raise RuntimeError("Production health URL must use HTTPS")
    query = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
    query = [(k, v) for k, v in query if k != "ref"] + [("ref", sha)]
    hook = urllib.parse.urlunsplit(parsed._replace(query=urllib.parse.urlencode(query)))
    return hook, key, service, public.rstrip("/"), sha


def deploy(env=os.environ, fetch=request_json, sleep=time.sleep):
    hook, key, service, public, sha = configuration(env)
    # Hooks can return 202 without a deploy ID. Find the requested commit via the API.
    fetch(hook, method="POST")
    endpoint = "https://api.render.com/v1/services/" + service + "/deploys?limit=20"
    for _ in range(120):
        deployments = fetch(endpoint, token=key)
        matches = [item["deploy"] for item in deployments if item.get("deploy", {}).get("commit", {}).get("id") == sha]
        if matches:
            status = matches[0].get("status")
            if status in {"build_failed", "update_failed", "pre_deploy_failed", "canceled", "deactivated"}:
                raise RuntimeError("Requested Render deployment failed")
            if status == "live":
                if fetch(public + "/api/health").get("status") != "UP":
                    raise RuntimeError("Live deployment failed its health check")
                print("Verified requested commit is live and application health is UP")
                return
        sleep(10)
    raise RuntimeError("Timed out waiting for the requested commit to become live")


if __name__ == "__main__":
    try:
        deploy()
    except RuntimeError as error:
        raise SystemExit(str(error)) from None
