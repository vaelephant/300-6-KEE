"""Integration tests for an EMPTY local test KEE deployment. Creates persistent test tenants."""
import concurrent.futures
import json
import os
import secrets
import unittest
import uuid

import httpx


@unittest.skipUnless(os.getenv("KEE_TEST_EMPTY_TENANTS") == "1", "requires isolated local server")
class TenantAPI(unittest.TestCase):
    def test_tenant_lifecycle(self):
        keys = json.loads(os.environ["KEE_TENANT_KEYS"])
        root = "http://127.0.0.1:" + str(int(os.environ.get("KEE_TEST_PORT", "1516"))) + "/api/v1"
        api = httpx.Client(base_url=root, trust_env=False, timeout=30)
        self.addCleanup(api.close)

        def auth(token):
            return {"Authorization": "Bearer " + token}

        def headers(name):
            return {**auth(keys[name]), "X-KEE-Application": name}

        def register():
            response = api.post("/auth/register", json={
                "email": str(uuid.uuid4()) + "@example.invalid", "display_name": "Example",
                "password": secrets.token_urlsafe(32),
            })
            response.raise_for_status()
            api.cookies.clear()
            return response.json()

        first, second = register(), register()
        self.assertTrue(first["user"]["is_admin"])
        self.assertFalse(second["user"]["is_admin"])
        self.assertNotEqual(first["user"]["org_id"], second["user"]["org_id"])
        admin, member = auth(first["token"]), auth(second["token"])
        self.assertEqual(api.get("/admin/tenants", headers=member).status_code, 403)
        self.assertEqual(api.get("/workspaces/" + second["workspace"]["id"], headers=admin).status_code, 404)
        workspace = "/workspaces/" + first["workspace"]["id"]
        foreign_user = second["user"]["id"]
        self.assertEqual(api.put(workspace + "/members/" + foreign_user, headers=admin,
                                 json={"role":"editor"}).status_code, 404)
        self.assertEqual(api.delete("/admin/users/" + foreign_user, headers=admin).status_code, 404)
        self.assertEqual(api.get("/tenants").status_code, 401)
        path = "/tenants/" + str(uuid.uuid4())
        def create(app):
            r = api.put(path, json={"name": "Example"}, headers=headers(app))
            r.raise_for_status()
            return r.json()

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(create, ["bid", "bid"]))
        self.assertEqual(results[0]["tenant_id"], results[1]["tenant_id"])
        self.assertEqual(sum("pat" in row for row in results), 1)
        a = next(row for row in results if "pat" in row)
        self.assertEqual(api.patch(path, headers=headers("other"), json={"action":"suspend"}).status_code, 404)
        b = create("other")
        self.assertNotEqual(a["kb_id"], b["kb_id"])
        self.assertEqual(len(api.get("/tenants", headers=headers("bid")).json()["items"]), 1)
        self.assertNotIn("pat", create("bid"))
        own = auth(a["pat"])
        docs = "/kbs/" + a["kb_id"] + "/documents"
        access = docs + "/access"
        self.assertTrue(api.get(access, headers=own).json()["can_write"])
        self.assertEqual(api.get(docs, headers=admin).status_code, 404)
        self.assertEqual(api.get(docs, headers=auth(b["pat"])).status_code, 404)
        self.assertEqual(api.get("/tenants", headers=own).status_code, 401)
        upload = api.post(docs, files={"file": ("sample.txt", b"contract evidence")}, headers=own)
        upload.raise_for_status()
        doc = "/documents/" + upload.json()["created"][0]["id"]
        self.assertEqual(api.get(doc, headers=auth(b["pat"])).status_code, 404)
        self.assertEqual(api.delete(doc, headers=auth(b["pat"])).status_code, 404)
        self.assertEqual(api.delete(doc, headers=own).status_code, 200)
        for action, code in [("suspend",401), ("resume",200)]:
            api.patch(path, headers=headers("bid"), json={"action":action}).raise_for_status()
            self.assertEqual(api.get(access, headers=own).status_code, code)
        admin_path = "/admin/tenants/" + a["tenant_id"]
        api.patch(admin_path, headers=admin, json={"disabled":True}).raise_for_status()
        self.assertEqual(api.get(access, headers=own).status_code, 401)
        self.assertEqual(api.patch(path, headers=headers("bid"), json={"action":"resume"}).status_code, 403)
        api.patch(admin_path, headers=admin, json={"disabled":False}).raise_for_status()
        rotated = api.patch(path, headers=headers("bid"), json={"action":"rotate","scope":"read"})
        rotated.raise_for_status()
        self.assertEqual(api.get(access, headers=own).status_code, 401)
        readonly = auth(rotated.json()["pat"])
        self.assertFalse(api.get(access, headers=readonly).json()["can_write"])
        self.assertEqual(api.post(docs, files={"file":("a.txt",b"test")}, headers=readonly).status_code, 403)
        # Independent resource plan with deliberately tiny caps.
        plan = dict(name="test plan", storage_bytes=12, documents=2, bases=1, file_bytes=9,
                    searches=1, concurrency=5, history=True, revision=0)
        plans = "/admin/resource-plans/test"
        self.assertEqual(api.put(plans, headers=member, json=plan).status_code, 403)
        saved = api.put(plans, headers=admin, json=plan)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(api.put(plans, headers=admin, json=plan).status_code, 409)
        url = "/admin/tenants/" + b["tenant_id"] + "/resources"
        api.put(url, headers=admin, json={"plan":"test"}).raise_for_status()
        token = auth(b["pat"])
        base = "/kbs/" + b["kb_id"]
        def put_file(body):
            return api.post(base+"/documents", headers=token, files={"file":("case.txt", body)})
        def snapshot():
            res = api.get(url, headers=admin)
            self.assertEqual(res.status_code, 200, res.text)
            return res.json()
        self.assertEqual(put_file(b"1234567890").json()["error"], "quota_file")
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            uploads = list(pool.map(put_file, [b"abcdefg",b"1234567"]))
        self.assertEqual(sum(r.is_success for r in uploads),1, [r.text for r in uploads])
        self.assertEqual(next(r for r in uploads if not r.is_success).json()["error"], "quota_storage")
        self.assertEqual(snapshot()["space"]["storage_bytes"],7)
        self.assertTrue(put_file(b"abcd").is_success)
        self.assertEqual(put_file(b"x").json()["error"], "quota_documents")
        doc_id = next(r for r in uploads if r.is_success).json()["created"][0]["id"]
        api.delete("/documents/"+doc_id,headers=token).raise_for_status()
        self.assertEqual(snapshot()["space"]["trash_bytes"],7)
        def search(_):
            return api.post(base+"/search",headers=token,json={"q":"example"})
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            calls = list(pool.map(search,range(2)))
        self.assertEqual(sorted(r.status_code for r in calls),[200,429],[r.text for r in calls])
        data = snapshot()
        self.assertEqual(data["usage"]["searches"],1)
        self.assertEqual(data["usage"]["searches"],sum(d["searches"] for d in data["daily"]))
        self.assertGreater(data["usage"]["calls"],0)
        self.assertGreater(data["usage"]["failed"],0)
        subscribe = {"action":"subscribe","entitlement":{"plan":"pro","version":4,"expires_at":None}}
        api.patch(path,headers=headers("other"),json=subscribe).raise_for_status()
        self.assertEqual(snapshot()["plan"]["code"],"test")
        api.put(url,headers=admin,json={"plan":None}).raise_for_status()
        self.assertEqual(snapshot()["plan"]["code"],"pro")
        subscribe["entitlement"].update(version=5, expires_at="2020-01-01T00:00:00Z")
        api.patch(path,headers=headers("other"),json=subscribe).raise_for_status()
        self.assertEqual(snapshot()["plan"]["code"],"basic")
        subscribe["entitlement"]["version"]=3
        self.assertEqual(api.patch(path,headers=headers("other"),json=subscribe).status_code,409)
        self.assertEqual(snapshot()["space"]["documents"],2)
        tenants = api.get("/admin/tenants", headers=admin).json()["items"]
        self.assertEqual(len(tenants), 4)
        self.assertFalse(any("pat" in t for t in tenants))


if __name__ == "__main__":
    unittest.main()
