-- API-managed tenants reuse organizations. Never infer ownership of existing data.
ALTER TABLE organizations ADD COLUMN disabled boolean NOT NULL DEFAULT FALSE;
CREATE TABLE managed_tenants (
    application TEXT NOT NULL,
    external_id UUID NOT NULL,
    org_id UUID UNIQUE NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    workspace_id UUID UNIQUE NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    kb_id UUID UNIQUE NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
    service_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    suspended BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY(application, external_id)
);

-- Reject new cross-organization grants, including imports and internal workers.
CREATE FUNCTION check_membership_org() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_org uuid;
BEGIN
    IF TG_TABLE_NAME = 'memberships' THEN
        SELECT org_id INTO target_org FROM workspaces WHERE id = NEW.workspace_id;
    ELSE
        SELECT w.org_id INTO target_org FROM knowledge_bases k
            JOIN workspaces w ON w.id = k.workspace_id WHERE k.id = NEW.kb_id;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND org_id = target_org) THEN
        RAISE EXCEPTION 'organization mismatch' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER membership_org BEFORE INSERT OR UPDATE ON memberships
    FOR EACH ROW EXECUTE FUNCTION check_membership_org();
CREATE TRIGGER kb_member_org BEFORE INSERT OR UPDATE ON kb_members
    FOR EACH ROW EXECUTE FUNCTION check_membership_org();
