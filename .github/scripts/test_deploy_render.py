import unittest
from deploy_render import configuration, deploy

class DeploymentTests(unittest.TestCase):
    def env(self):
        return dict(GITHUB_EVENT_NAME="push", GITHUB_REF="refs/heads/main", GITHUB_SHA="a"*40,
                    RENDER_DEPLOY_HOOK_URL="https://api.render.com/deploy/srv-test?key=test-only", RENDER_API_KEY="test-only", RENDER_SERVICE_ID="srv-test", RENDER_PUBLIC_URL="https://example.com")
    def test_no_pr_or_develop_deployment(self):
        for key,value in [("GITHUB_EVENT_NAME","pull_request"),("GITHUB_REF","refs/heads/develop")]:
            env=self.env();env[key]=value
            with self.assertRaises(RuntimeError): configuration(env)
    def test_pins_verified_commit(self):
        self.assertIn("ref="+"a"*40,configuration(self.env())[0])
    def test_only_current_commit_live_then_health_is_success(self):
        calls=[]
        def fetch(url,**kwargs):
            calls.append(url)
            if "/deploy/" in url: return {}
            if "/deploys?" in url: return [{"deploy":{"status":"live","commit":{"id":"a"*40}}}]
            return {"status":"UP"}
        deploy(self.env(),fetch,lambda _:None)
        self.assertEqual(3,len(calls))
    def test_hook_acceptance_alone_does_not_succeed(self):
        def fetch(url,**kwargs): return {} if "/deploy/" in url else [{"deploy":{"status":"live","commit":{"id":"b"*40}}}]
        with self.assertRaisesRegex(RuntimeError,"Timed out"): deploy(self.env(),fetch,lambda _:None)
    def test_failed_deployment_and_unhealthy_live_are_rejected(self):
        for state in ["build_failed","live"]:
            def fetch(url,**kwargs):
                if "/deploy/" in url: return {}
                if "/deploys?" in url: return [{"deploy":{"status":state,"commit":{"id":"a"*40}}}]
                return {"status":"DOWN"}
            with self.assertRaises(RuntimeError): deploy(self.env(),fetch,lambda _:None)
