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
        tenants = api.get("/admin/tenants", headers=admin).json()["items"]
        self.assertEqual(len(tenants), 4)
        self.assertFalse(any("pat" in t for t in tenants))


if __name__ == "__main__":
    unittest.main()
