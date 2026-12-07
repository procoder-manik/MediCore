BEGIN;

-- A published report is immutable, so releasing it despite a due is its own record.
CREATE TABLE report_releases (
  tenant_id   uuid NOT NULL,
  report_id   uuid NOT NULL,
  reason      text NOT NULL,
  released_by uuid NOT NULL,
  released_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, report_id),
  FOREIGN KEY (tenant_id, report_id)   REFERENCES report_versions (tenant_id, id),
  FOREIGN KEY (tenant_id, released_by) REFERENCES memberships (tenant_id, user_id)
);
ALTER TABLE report_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_releases FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON report_releases USING (tenant_id = ctx_tenant()) WITH CHECK (tenant_id = ctx_tenant());
CREATE TRIGGER report_releases_append_only BEFORE UPDATE OR DELETE ON report_releases
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
GRANT SELECT, INSERT ON report_releases TO medicore_app;

-- Before choosing an organization, a patient may see only their own links and the names behind them.
CREATE POLICY own_links ON patient_user_links FOR SELECT
  USING (ctx_tenant() IS NULL AND user_id = ctx_user());
CREATE POLICY linked_tenants ON tenants FOR SELECT
  USING (ctx_tenant() IS NULL AND EXISTS (
    SELECT 1 FROM patient_user_links l WHERE l.tenant_id = tenants.id AND l.user_id = ctx_user() AND l.revoked_at IS NULL));

-- Portal accounts set their first password with the same single-use link.
CREATE OR REPLACE FUNCTION auth_consume_token(p_hash text)
RETURNS TABLE (user_id uuid, purpose text)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ UPDATE auth_tokens t SET used_at = now()
   WHERE t.token_hash = p_hash AND t.used_at IS NULL AND t.expires_at > now() AND t.purpose IN ('invite','password_reset','portal_claim')
   RETURNING t.user_id, t.purpose $$;

COMMIT;
