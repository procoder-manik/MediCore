-- Phase 1: authentication support, self-service membership lookup, permission and plan seed.
BEGIN;

ALTER TABLE users ADD COLUMN mfa_enabled_at timestamptz;

CREATE TABLE user_recovery_codes (
  user_id   uuid NOT NULL REFERENCES users(id),
  code_hash text NOT NULL,
  used_at   timestamptz,
  PRIMARY KEY (user_id, code_hash)
);
ALTER TABLE user_recovery_codes ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_codes ON user_recovery_codes USING (user_id = ctx_user()) WITH CHECK (user_id = ctx_user());
GRANT SELECT, INSERT, UPDATE, DELETE ON user_recovery_codes TO medicore_app;

-- A signed-in user with no tenant chosen yet may see their own memberships and those tenants.
-- Done with policies (not SECURITY DEFINER) so it also works when the owner is not a superuser.
DROP FUNCTION auth_my_tenants();
CREATE POLICY own_memberships ON memberships FOR SELECT
  USING (ctx_tenant() IS NULL AND user_id = ctx_user());
CREATE POLICY accept_invitation ON memberships FOR UPDATE
  USING (ctx_tenant() IS NULL AND user_id = ctx_user() AND status = 'invited')
  WITH CHECK (user_id = ctx_user() AND status = 'active');
CREATE POLICY member_tenants ON tenants FOR SELECT
  USING (ctx_tenant() IS NULL AND EXISTS (SELECT 1 FROM memberships m WHERE m.tenant_id = tenants.id AND m.user_id = ctx_user()));

-- users, user_sessions and auth_tokens do not FORCE RLS, so these owner functions can read them.
DROP FUNCTION auth_find_user(text);
CREATE FUNCTION auth_find_user(login text)
RETURNS TABLE (id uuid, password_hash text, status text, mfa_secret_enc bytea, mfa_enabled_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT u.id, u.password_hash, u.status, u.mfa_secret_enc, u.mfa_enabled_at FROM users u
   WHERE lower(u.email) = lower(login) OR u.phone = login $$;

CREATE FUNCTION auth_session_user(p_hash text)
RETURNS TABLE (session_id uuid, user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT s.id, s.user_id FROM user_sessions s JOIN users u ON u.id = s.user_id
   WHERE s.token_hash = p_hash AND s.revoked_at IS NULL AND s.expires_at > now() AND u.status = 'active' $$;

-- Single use: marks the token and returns its owner in one statement.
CREATE FUNCTION auth_consume_token(p_hash text)
RETURNS TABLE (user_id uuid, purpose text)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ UPDATE auth_tokens t SET used_at = now()
   WHERE t.token_hash = p_hash AND t.used_at IS NULL AND t.expires_at > now() AND t.purpose IN ('invite','password_reset')
   RETURNING t.user_id, t.purpose $$;

REVOKE ALL ON FUNCTION auth_find_user(text), auth_session_user(text), auth_consume_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_user(text), auth_session_user(text), auth_consume_token(text) TO medicore_app;

INSERT INTO plans (code, name, max_branches, max_users) VALUES ('standard', 'Standard', 5, 100);

INSERT INTO permissions (code, description) VALUES
 ('patient.read','View patients'), ('patient.write','Register and edit patients'),
 ('appointment.manage','Book and manage serials'), ('clinical.sign','Sign consultations and prescriptions'),
 ('order.create','Create test orders'), ('sample.process','Collect and receive samples'),
 ('result.enter','Enter results'), ('result.approve','Verify and approve results'),
 ('report.publish','Publish reports'), ('report.release_override','Release a report with dues'),
 ('payment.take','Take payments'), ('discount.approve','Approve discounts'),
 ('refund.approve','Approve refunds'), ('commission.view','View referral commission'),
 ('catalog.manage','Manage tests and prices'), ('staff.manage','Manage staff'),
 ('settings.manage','Change settings'), ('audit.view','View audit log');

-- Role presets for a new tenant. Run with app.tenant_id set to that tenant.
CREATE FUNCTION seed_tenant_roles() RETURNS void LANGUAGE plpgsql AS $$
DECLARE preset record; rid uuid;
BEGIN
  FOR preset IN SELECT * FROM (VALUES
    ('admin','Administrator', ARRAY['patient.read','patient.write','appointment.manage','order.create','payment.take',
       'discount.approve','refund.approve','catalog.manage','staff.manage','settings.manage','audit.view']),
    ('reception','Receptionist', ARRAY['patient.read','patient.write','appointment.manage','order.create']),
    ('doctor','Doctor', ARRAY['patient.read','clinical.sign','order.create']),
    ('lab_tech','Lab technician', ARRAY['patient.read','sample.process','result.enter']),
    ('lab_approver','Lab approver', ARRAY['patient.read','sample.process','result.enter','result.approve','report.publish']),
    ('cashier','Cashier', ARRAY['patient.read','payment.take'])
  ) AS p(code, name, perms) LOOP
    INSERT INTO roles (tenant_id, code, name) VALUES (ctx_tenant(), preset.code, preset.name) RETURNING id INTO rid;
    INSERT INTO role_permissions (tenant_id, role_id, permission_code) SELECT ctx_tenant(), rid, unnest(preset.perms);
  END LOOP;
END $$;

COMMIT;
