-- Limits in bytes. NULL means unlimited, zero deliberately freezes new use.
CREATE TABLE resource_plans (
 code text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]{0,31}$'),
 name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
 storage_bytes bigint CHECK(storage_bytes>=0), documents bigint CHECK(documents>=0),
 bases bigint CHECK(bases>=0), file_bytes bigint CHECK(file_bytes>=0),
 searches bigint CHECK(searches>=0), concurrency bigint CHECK(concurrency>=1),
 history boolean NOT NULL DEFAULT false, revision bigint NOT NULL DEFAULT 1
);
INSERT INTO resource_plans VALUES
 ('legacy','原有权益',NULL,NULL,NULL,NULL,NULL,NULL,false,1),
 ('basic','基础版',0,0,1,0,0,2,false,1),
 ('pro','专业版',1073741824,1000,1,10485760,1000,3,false,1),
 ('full','完整版',21474836480,20000,1,10485760,20000,10,false,1);

CREATE TABLE tenant_resources (
 org_id uuid PRIMARY KEY REFERENCES organizations ON DELETE CASCADE,
 override_plan text REFERENCES resource_plans, plan text NOT NULL DEFAULT 'legacy' REFERENCES resource_plans,
 expires_at timestamptz, manual boolean NOT NULL DEFAULT false,
 source_version bigint NOT NULL DEFAULT -1, updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO tenant_resources(org_id) SELECT id FROM organizations;
CREATE FUNCTION init_resources() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO tenant_resources(org_id) VALUES(NEW.id);
 RETURN NEW;
END $$;
CREATE TRIGGER init_resources AFTER INSERT ON organizations FOR EACH ROW EXECUTE FUNCTION init_resources();

CREATE VIEW active_resources AS SELECT r.org_id,r.manual,r.expires_at,r.plan AS assigned,p.*
 FROM tenant_resources r JOIN resource_plans p
 ON p.code=coalesce(r.override_plan,CASE WHEN r.expires_at<=now() THEN 'basic' ELSE r.plan END);

CREATE TABLE resource_events (
 id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES organizations ON DELETE CASCADE,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 kind text NOT NULL, label text NOT NULL, status int, elapsed_ms bigint,
 input_tokens bigint NOT NULL DEFAULT 0, output_tokens bigint NOT NULL DEFAULT 0,
 usage_known boolean NOT NULL DEFAULT false, plan text NOT NULL, revision bigint NOT NULL
);
CREATE INDEX resource_events_org ON resource_events(org_id,occurred_at DESC);
CREATE TABLE resource_daily (
 org_id uuid NOT NULL REFERENCES organizations ON DELETE CASCADE, day date NOT NULL,
 calls bigint NOT NULL DEFAULT 0, failed bigint NOT NULL DEFAULT 0,
 searches bigint NOT NULL DEFAULT 0, model_calls bigint NOT NULL DEFAULT 0,
 input_tokens bigint NOT NULL DEFAULT 0, output_tokens bigint NOT NULL DEFAULT 0,
 unknown_calls bigint NOT NULL DEFAULT 0, PRIMARY KEY(org_id,day)
);
CREATE TABLE resource_leases (
 id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES organizations ON DELETE CASCADE,
 until_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
);
CREATE INDEX resource_leases_org ON resource_leases(org_id,until_at);

-- The event ID is the idempotency boundary for daily posting. No prompt or content is stored.
CREATE FUNCTION post_resource_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO resource_daily AS d(org_id,day,calls,failed,searches,model_calls,input_tokens,output_tokens,unknown_calls)
 VALUES(NEW.org_id,(NEW.occurred_at AT TIME ZONE 'Asia/Shanghai')::date,
 (NEW.kind='api')::int,(NEW.kind='api' AND NEW.status>=400)::int,(NEW.kind='search')::int,
 (NEW.kind='model')::int,NEW.input_tokens,NEW.output_tokens,(NEW.kind='model' AND NOT NEW.usage_known)::int)
 ON CONFLICT(org_id,day) DO UPDATE SET calls=d.calls+excluded.calls,failed=d.failed+excluded.failed,
 searches=d.searches+excluded.searches,model_calls=d.model_calls+excluded.model_calls,
 input_tokens=d.input_tokens+excluded.input_tokens,output_tokens=d.output_tokens+excluded.output_tokens,
 unknown_calls=d.unknown_calls+excluded.unknown_calls;
 RETURN NULL;
END $$;
CREATE TRIGGER meter_post AFTER INSERT ON resource_events FOR EACH ROW EXECUTE FUNCTION post_resource_event();

-- Includes recycle bin, excludes purged rows; historical revisions are optional.
CREATE FUNCTION resource_space(tenant uuid, history_enabled boolean)
RETURNS TABLE(storage_bytes bigint, documents bigint, bases bigint, trash_bytes bigint)
LANGUAGE sql AS $$
 WITH owned AS (SELECT k.id FROM knowledge_bases k JOIN workspaces w ON w.id=k.workspace_id WHERE w.org_id=tenant),
 docs AS (SELECT d.id,d.size_bytes,d.deleted_at FROM documents d JOIN owned k ON k.id=d.kb_id WHERE d.purged_at IS NULL)
 SELECT CASE WHEN history_enabled THEN
 coalesce(sum(greatest(d.size_bytes,(SELECT sum(v.size_bytes) FROM document_versions v WHERE v.document_id=d.id))),0)
 ELSE coalesce(sum(d.size_bytes),0) END::bigint, count(*),(SELECT count(*) FROM owned),
 coalesce(sum(d.size_bytes) FILTER(WHERE d.deleted_at IS NOT NULL),0)::bigint FROM docs d
$$;

-- Serialize additions on the organization row. Observe actual rows after the lock
-- (also covers imports, push, version replacement and simultaneous uploads).
CREATE FUNCTION check_resource_growth() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE tenant uuid; lim active_resources%ROWTYPE; used record;
BEGIN
 IF TG_TABLE_NAME='knowledge_bases' THEN
  SELECT org_id INTO tenant FROM workspaces WHERE id=NEW.workspace_id;
 ELSIF TG_TABLE_NAME='documents' THEN
  IF TG_OP='UPDATE' AND NEW.size_bytes<=OLD.size_bytes AND NEW.kb_id=OLD.kb_id AND OLD.purged_at IS NULL THEN RETURN NULL; END IF;
  SELECT w.org_id INTO tenant FROM knowledge_bases k JOIN workspaces w ON w.id=k.workspace_id WHERE k.id=NEW.kb_id;
 ELSE
  SELECT w.org_id INTO tenant FROM documents d JOIN knowledge_bases k ON k.id=d.kb_id JOIN workspaces w ON w.id=k.workspace_id WHERE d.id=NEW.document_id;
 END IF;
 PERFORM 1 FROM tenant_resources WHERE org_id=tenant FOR UPDATE;
 SELECT * INTO STRICT lim FROM active_resources WHERE org_id=tenant;
 IF TG_TABLE_NAME='knowledge_bases' THEN
  IF lim.bases IS NOT NULL AND (SELECT count(*) FROM knowledge_bases k JOIN workspaces w ON w.id=k.workspace_id WHERE w.org_id=tenant)>lim.bases THEN
   RAISE EXCEPTION 'quota_bases' USING ERRCODE='P3201';
  END IF;
  RETURN NULL;
 END IF;
 IF NEW.size_bytes>lim.file_bytes THEN RAISE EXCEPTION 'quota_file' USING ERRCODE='P3201'; END IF;
 IF TG_TABLE_NAME='document_versions' AND NOT lim.history THEN RETURN NULL; END IF;
 IF lim.storage_bytes IS NULL AND lim.documents IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO used FROM resource_space(tenant, lim.history);
 IF used.storage_bytes>lim.storage_bytes THEN RAISE EXCEPTION 'quota_storage' USING ERRCODE='P3201'; END IF;
 IF used.documents>lim.documents AND TG_TABLE_NAME='documents' AND TG_OP='INSERT' THEN RAISE EXCEPTION 'quota_documents' USING ERRCODE='P3201'; END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER check_kb_growth AFTER INSERT OR UPDATE OF workspace_id ON knowledge_bases FOR EACH ROW EXECUTE FUNCTION check_resource_growth();
CREATE TRIGGER check_doc_growth AFTER INSERT OR UPDATE OF size_bytes,kb_id ON documents FOR EACH ROW EXECUTE FUNCTION check_resource_growth();
CREATE TRIGGER check_version_growth AFTER INSERT ON document_versions FOR EACH ROW EXECUTE FUNCTION check_resource_growth();

CREATE FUNCTION resource_snapshot(tenant uuid) RETURNS jsonb LANGUAGE sql AS $$
 WITH dates AS (SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Shanghai')::date AS start_day),
 daily AS (SELECT d.* FROM resource_daily d,dates WHERE d.org_id=tenant AND day>=start_day AND day<start_day+interval '1 month')
 SELECT jsonb_build_object('plan',to_jsonb(a),'space',to_jsonb(s),
 'month',(SELECT start_day FROM dates),
 'usage',(SELECT jsonb_build_object('searches',coalesce(sum(searches),0),'calls',coalesce(sum(calls),0),
 'failed',coalesce(sum(failed),0),'input_tokens',coalesce(sum(input_tokens),0),
 'output_tokens',coalesce(sum(output_tokens),0),'model_calls',coalesce(sum(model_calls),0),
 'unknown_calls',coalesce(sum(unknown_calls),0)) FROM daily),
 'daily',coalesce((SELECT jsonb_agg(to_jsonb(d)-'org_id' ORDER BY day DESC) FROM daily d),'[]'::jsonb))
 FROM active_resources a CROSS JOIN LATERAL resource_space(tenant,a.history) s WHERE a.org_id=tenant
$$;
