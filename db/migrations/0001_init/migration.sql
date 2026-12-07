-- MediCore v1 — canonical PostgreSQL schema (becomes Prisma migration 0001).
-- Requires PostgreSQL 15+. Run once on an empty database as the owner (never as the app role).
--
-- Request context, set by the API with SET LOCAL inside every transaction:
--   app.tenant_id   uuid of the verified tenant
--   app.user_id     uuid of the authenticated user
--   app.branch_ids  comma separated branch uuids, or '*' for organization-wide access
-- Nothing set means nothing visible.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medicore_app') THEN
    CREATE ROLE medicore_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;

CREATE FUNCTION ctx_tenant() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE FUNCTION ctx_user() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

CREATE FUNCTION ctx_branch_allowed(b uuid) RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT CASE COALESCE(current_setting('app.branch_ids', true), '')
     WHEN '*' THEN true
     WHEN ''  THEN false
     ELSE b = ANY (string_to_array(current_setting('app.branch_ids', true), ',')::uuid[])
   END $$;

------------------------------------------------------------------- platform
CREATE TABLE plans (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  name         text NOT NULL,
  max_branches int  NOT NULL CHECK (max_branches > 0),
  max_users    int  NOT NULL CHECK (max_users > 0)
);

CREATE TABLE tenants (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  text NOT NULL,
  slug                  text NOT NULL UNIQUE,
  organization_type     text NOT NULL CHECK (organization_type IN ('diagnostic','clinic','both')),
  status                text NOT NULL DEFAULT 'trial' CHECK (status IN ('trial','active','suspended','archived')),
  timezone              text NOT NULL DEFAULT 'Asia/Dhaka',
  currency              char(3) NOT NULL DEFAULT 'BDT',
  locale                text NOT NULL DEFAULT 'bn' CHECK (locale IN ('bn','en')),
  report_release_policy text NOT NULL DEFAULT 'hold_until_paid'
                        CHECK (report_release_policy IN ('hold_until_paid','allow_with_due')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscriptions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  plan_id      uuid NOT NULL REFERENCES plans(id),
  status       text NOT NULL CHECK (status IN ('trial','active','past_due','cancelled')),
  period_start date NOT NULL,
  period_end   date NOT NULL CHECK (period_end >= period_start),
  UNIQUE (tenant_id, id)
);

------------------------------------------------------------------- identity
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text,
  phone         text,
  password_hash text,
  full_name     text NOT NULL,
  locale        text NOT NULL DEFAULT 'bn' CHECK (locale IN ('bn','en')),
  status        text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','locked','disabled')),
  mfa_secret_enc bytea,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR phone IS NOT NULL)
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX users_phone_uq ON users (phone) WHERE phone IS NOT NULL;

CREATE TABLE branches (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code      text NOT NULL,
  name      text NOT NULL,
  address   text,
  phone     text,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE memberships (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  user_id   uuid NOT NULL REFERENCES users(id),
  status    text NOT NULL DEFAULT 'active' CHECK (status IN ('invited','active','suspended','revoked')),
  is_owner  boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE permissions (
  code        text PRIMARY KEY,
  description text NOT NULL
);

CREATE TABLE roles (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code      text NOT NULL,
  name      text NOT NULL,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE role_permissions (
  tenant_id       uuid NOT NULL,
  role_id         uuid NOT NULL,
  permission_code text NOT NULL REFERENCES permissions(code),
  PRIMARY KEY (role_id, permission_code),
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id)
);

CREATE TABLE membership_branch_roles (
  tenant_id     uuid NOT NULL,
  membership_id uuid NOT NULL,
  branch_id     uuid NOT NULL,
  role_id       uuid NOT NULL,
  PRIMARY KEY (membership_id, branch_id, role_id),
  FOREIGN KEY (tenant_id, membership_id) REFERENCES memberships (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id)     REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, role_id)       REFERENCES roles (tenant_id, id)
);

-- Sessions and reset tokens belong to the global identity, not to a tenant.
CREATE TABLE user_sessions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id),
  purpose    text NOT NULL CHECK (purpose IN ('invite','password_reset','portal_claim')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);

-- Login happens before a tenant is known. These are the only cross-tenant reads the app gets.
CREATE FUNCTION auth_find_user(login text)
RETURNS TABLE (id uuid, password_hash text, status text, mfa_secret_enc bytea)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT u.id, u.password_hash, u.status, u.mfa_secret_enc FROM users u
   WHERE lower(u.email) = lower(login) OR u.phone = login $$;

CREATE FUNCTION auth_my_tenants()
RETURNS TABLE (tenant_id uuid, tenant_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT t.id, t.name FROM memberships m JOIN tenants t ON t.id = m.tenant_id
   WHERE m.user_id = ctx_user() AND m.status = 'active' AND t.status IN ('trial','active') $$;

------------------------------------------------------------------- shared
CREATE TABLE counters (
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  counter_type text NOT NULL,
  period       text NOT NULL DEFAULT '',
  value        bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, counter_type, period)
);

-- Gapless-enough, concurrency-safe business numbers. Never use MAX(number)+1.
CREATE FUNCTION next_number(p_type text, p_period text DEFAULT '') RETURNS bigint LANGUAGE sql AS
$$ INSERT INTO counters (tenant_id, counter_type, period, value)
   VALUES (ctx_tenant(), p_type, p_period, 1)
   ON CONFLICT (tenant_id, counter_type, period) DO UPDATE SET value = counters.value + 1
   RETURNING value $$;

------------------------------------------------------------------- patients
CREATE TABLE patients (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               uuid NOT NULL REFERENCES tenants(id),
  patient_number          text NOT NULL,
  name_en                 text,
  name_bn                 text,
  phone                   text,
  email                   text,
  date_of_birth           date,
  dob_is_estimated        boolean NOT NULL DEFAULT false,
  sex                     text CHECK (sex IN ('female','male','other','unknown')),
  address                 text,
  emergency_contact_name  text,
  emergency_contact_phone text,
  merged_into_id          uuid,
  created_by              uuid,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CHECK (name_en IS NOT NULL OR name_bn IS NOT NULL),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, patient_number),
  FOREIGN KEY (tenant_id, merged_into_id) REFERENCES patients (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by)     REFERENCES memberships (tenant_id, user_id)
);
CREATE INDEX patients_phone_idx ON patients (tenant_id, phone);
CREATE INDEX patients_name_en_idx ON patients (tenant_id, lower(name_en));
CREATE INDEX patients_name_bn_idx ON patients (tenant_id, name_bn);

CREATE TABLE patient_consents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  patient_id  uuid NOT NULL,
  purpose     text NOT NULL,
  granted     boolean NOT NULL,
  recorded_by uuid,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, patient_id)  REFERENCES patients (tenant_id, id),
  FOREIGN KEY (tenant_id, recorded_by) REFERENCES memberships (tenant_id, user_id)
);

-- Portal access. A patient user has a link here and no staff membership.
CREATE TABLE patient_user_links (
  tenant_id    uuid NOT NULL,
  patient_id   uuid NOT NULL,
  user_id      uuid NOT NULL REFERENCES users(id),
  relationship text NOT NULL CHECK (relationship IN ('self','guardian','authorized')),
  verified_at  timestamptz,
  revoked_at   timestamptz,
  PRIMARY KEY (patient_id, user_id),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id)
);

------------------------------------------------------------------- doctors and serials
CREATE TABLE departments (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code      text NOT NULL,
  name_en   text NOT NULL,
  name_bn   text,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE doctors (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id),
  user_id             uuid,
  name                text NOT NULL,
  specialty           text,
  qualifications      text,
  registration_number text,
  consultation_fee    numeric(14,2) NOT NULL DEFAULT 0 CHECK (consultation_fee >= 0),
  is_active           boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES memberships (tenant_id, user_id)
);

CREATE TABLE doctor_schedules (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL,
  branch_id  uuid NOT NULL,
  doctor_id  uuid NOT NULL,
  weekday    smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time   time NOT NULL CHECK (end_time > start_time),
  capacity   smallint NOT NULL CHECK (capacity > 0),
  is_active  boolean NOT NULL DEFAULT true,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, doctor_id) REFERENCES doctors (tenant_id, id)
);

-- One dated chamber sitting. Patients get a serial number inside it.
CREATE TABLE doctor_sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL,
  branch_id    uuid NOT NULL,
  doctor_id    uuid NOT NULL,
  session_date date NOT NULL,
  starts_at    timestamptz NOT NULL,
  ends_at      timestamptz NOT NULL CHECK (ends_at > starts_at),
  capacity     smallint NOT NULL CHECK (capacity > 0),
  last_serial  int NOT NULL DEFAULT 0,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','cancelled')),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, branch_id, id),
  UNIQUE (tenant_id, doctor_id, starts_at),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, doctor_id) REFERENCES doctors (tenant_id, id)
);

CREATE TABLE appointments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  session_id    uuid NOT NULL,
  patient_id    uuid NOT NULL,
  serial_no     int,
  status        text NOT NULL DEFAULT 'booked'
                CHECK (status IN ('booked','checked_in','in_consultation','completed','cancelled','no_show')),
  reason        text,
  cancel_reason text,
  created_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'cancelled' OR cancel_reason IS NOT NULL),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, session_id, serial_no),
  FOREIGN KEY (tenant_id, branch_id, session_id) REFERENCES doctor_sessions (tenant_id, branch_id, id),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES memberships (tenant_id, user_id)
);
CREATE UNIQUE INDEX appointments_one_active ON appointments (tenant_id, session_id, patient_id)
  WHERE status <> 'cancelled';

-- Locks the session row, so concurrent bookings queue up and capacity cannot be exceeded.
CREATE FUNCTION assign_serial() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s doctor_sessions; active int;
BEGIN
  SELECT * INTO s FROM doctor_sessions WHERE id = NEW.session_id AND tenant_id = NEW.tenant_id FOR UPDATE;
  IF s.id IS NULL OR s.status <> 'open' THEN RAISE EXCEPTION 'session is not open'; END IF;
  SELECT count(*) INTO active FROM appointments WHERE session_id = s.id AND status <> 'cancelled';
  IF active >= s.capacity THEN RAISE EXCEPTION 'session is full'; END IF;
  UPDATE doctor_sessions SET last_serial = last_serial + 1 WHERE id = s.id RETURNING last_serial INTO NEW.serial_no;
  RETURN NEW;
END $$;
CREATE TRIGGER appointments_serial BEFORE INSERT ON appointments FOR EACH ROW EXECUTE FUNCTION assign_serial();

------------------------------------------------------------------- consultation
CREATE TABLE encounters (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,
  patient_id      uuid NOT NULL,
  doctor_id       uuid NOT NULL,
  appointment_id  uuid,
  chief_complaint text,
  history         text,
  examination     text,
  vitals          jsonb NOT NULL DEFAULT '{}',
  assessment      text,
  plan            text,
  follow_up_date  date,
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','signed')),
  signed_by       uuid,
  signed_at       timestamptz,
  CHECK (status = 'draft' OR (signed_by IS NOT NULL AND signed_at IS NOT NULL)),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id)      REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id)     REFERENCES patients (tenant_id, id),
  FOREIGN KEY (tenant_id, doctor_id)      REFERENCES doctors (tenant_id, id),
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments (tenant_id, id),
  FOREIGN KEY (tenant_id, signed_by)      REFERENCES memberships (tenant_id, user_id)
);

CREATE TABLE encounter_addenda (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL,
  encounter_id uuid NOT NULL,
  note         text NOT NULL,
  reason       text NOT NULL,
  created_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by)   REFERENCES memberships (tenant_id, user_id)
);

CREATE TABLE prescriptions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL,
  encounter_id uuid NOT NULL,
  advice       text,
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','signed','superseded')),
  signed_by    uuid,
  signed_at    timestamptz,
  CHECK (status = 'draft' OR (signed_by IS NOT NULL AND signed_at IS NOT NULL)),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, id),
  FOREIGN KEY (tenant_id, signed_by)    REFERENCES memberships (tenant_id, user_id)
);

CREATE TABLE prescription_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  prescription_id uuid NOT NULL,
  medicine        text NOT NULL,
  strength        text,
  dose            text NOT NULL,
  route           text,
  frequency       text NOT NULL,
  duration        text NOT NULL,
  instructions    text,
  sort_order      int NOT NULL DEFAULT 0,
  FOREIGN KEY (tenant_id, prescription_id) REFERENCES prescriptions (tenant_id, id)
);

------------------------------------------------------------------- catalog
CREATE TABLE tests (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL,
  department_id    uuid NOT NULL,
  code             text NOT NULL,
  name_en          text NOT NULL,
  name_bn          text,
  specimen         text NOT NULL,
  preparation      text,
  turnaround_hours int CHECK (turnaround_hours > 0),
  price            numeric(14,2) NOT NULL CHECK (price >= 0),
  is_active        boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code),
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments (tenant_id, id)
);

CREATE TABLE branch_test_prices (
  tenant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  test_id   uuid NOT NULL,
  price     numeric(14,2) NOT NULL CHECK (price >= 0),
  PRIMARY KEY (branch_id, test_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, test_id)   REFERENCES tests (tenant_id, id)
);

CREATE TABLE test_parameters (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL,
  test_id    uuid NOT NULL,
  code       text NOT NULL,
  name       text NOT NULL,
  value_type text NOT NULL CHECK (value_type IN ('numeric','text','choice')),
  unit       text,
  choices    text[],
  sort_order int NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, test_id, code),
  FOREIGN KEY (tenant_id, test_id) REFERENCES tests (tenant_id, id)
);

CREATE TABLE reference_ranges (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL,
  parameter_id   uuid NOT NULL,
  sex            text CHECK (sex IN ('female','male')),
  age_min_days   int NOT NULL DEFAULT 0,
  age_max_days   int NOT NULL DEFAULT 55000 CHECK (age_max_days >= age_min_days),
  low            numeric,
  high           numeric,
  critical_low   numeric,
  critical_high  numeric,
  text_range     text,
  effective_from date NOT NULL,
  approved_by    uuid NOT NULL,
  CHECK (low IS NULL OR high IS NULL OR low <= high),
  FOREIGN KEY (tenant_id, parameter_id) REFERENCES test_parameters (tenant_id, id),
  FOREIGN KEY (tenant_id, approved_by)  REFERENCES memberships (tenant_id, user_id)
);

CREATE TABLE test_packages (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code      text NOT NULL,
  name_en   text NOT NULL,
  name_bn   text,
  price     numeric(14,2) NOT NULL CHECK (price >= 0),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE test_package_items (
  tenant_id  uuid NOT NULL,
  package_id uuid NOT NULL,
  test_id    uuid NOT NULL,
  PRIMARY KEY (package_id, test_id),
  FOREIGN KEY (tenant_id, package_id) REFERENCES test_packages (tenant_id, id),
  FOREIGN KEY (tenant_id, test_id)    REFERENCES tests (tenant_id, id)
);

------------------------------------------------------------------- referral
CREATE TABLE referrers (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  kind      text NOT NULL CHECK (kind IN ('doctor','agent','organization')),
  name      text NOT NULL,
  phone     text,
  doctor_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, doctor_id) REFERENCES doctors (tenant_id, id)
);

CREATE TABLE commission_rules (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL,
  referrer_id    uuid NOT NULL,
  department_id  uuid,
  percent        numeric(5,2) NOT NULL CHECK (percent BETWEEN 0 AND 100),
  effective_from date NOT NULL,
  approved_by    uuid NOT NULL,
  FOREIGN KEY (tenant_id, referrer_id)   REFERENCES referrers (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments (tenant_id, id),
  FOREIGN KEY (tenant_id, approved_by)   REFERENCES memberships (tenant_id, user_id)
);

------------------------------------------------------------------- orders and samples
CREATE TABLE lab_orders (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  patient_id    uuid NOT NULL,
  order_number  text NOT NULL,
  referrer_id   uuid,
  encounter_id  uuid,
  status        text NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered','in_progress','completed','cancelled')),
  cancel_reason text,
  created_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'cancelled' OR cancel_reason IS NOT NULL),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, order_number),
  FOREIGN KEY (tenant_id, branch_id)    REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id)   REFERENCES patients (tenant_id, id),
  FOREIGN KEY (tenant_id, referrer_id)  REFERENCES referrers (tenant_id, id),
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by)   REFERENCES memberships (tenant_id, user_id)
);
CREATE INDEX lab_orders_list_idx ON lab_orders (tenant_id, branch_id, created_at DESC);

CREATE TABLE lab_order_items (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL,
  order_id   uuid NOT NULL,
  test_id    uuid NOT NULL,
  package_id uuid,
  test_code  text NOT NULL,          -- snapshot at order time
  test_name  text NOT NULL,          -- snapshot at order time
  price      numeric(14,2) NOT NULL CHECK (price >= 0),
  status     text NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered','in_progress','completed','cancelled')),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, order_id)   REFERENCES lab_orders (tenant_id, id),
  FOREIGN KEY (tenant_id, test_id)    REFERENCES tests (tenant_id, id),
  FOREIGN KEY (tenant_id, package_id) REFERENCES test_packages (tenant_id, id)
);

CREATE TABLE commission_entries (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  referrer_id   uuid NOT NULL,
  order_item_id uuid NOT NULL,
  amount        numeric(14,2) NOT NULL CHECK (amount <> 0),  -- negative = reversal
  reason        text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (amount > 0 OR reason IS NOT NULL),
  FOREIGN KEY (tenant_id, referrer_id)   REFERENCES referrers (tenant_id, id),
  FOREIGN KEY (tenant_id, order_item_id) REFERENCES lab_order_items (tenant_id, id)
);

CREATE TABLE samples (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,
  order_id         uuid NOT NULL,
  barcode          text NOT NULL,
  specimen         text NOT NULL,
  status           text NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','collected','received','rejected')),
  rejection_reason text,
  replaces_id      uuid,                -- recollection points at the rejected sample
  CHECK (status <> 'rejected' OR rejection_reason IS NOT NULL),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, barcode),
  FOREIGN KEY (tenant_id, branch_id)   REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, order_id)    REFERENCES lab_orders (tenant_id, id),
  FOREIGN KEY (tenant_id, replaces_id) REFERENCES samples (tenant_id, id)
);

-- One tube can serve several tests, and one test can need several tubes.
CREATE TABLE sample_order_items (
  tenant_id     uuid NOT NULL,
  sample_id     uuid NOT NULL,
  order_item_id uuid NOT NULL,
  PRIMARY KEY (sample_id, order_item_id),
  FOREIGN KEY (tenant_id, sample_id)     REFERENCES samples (tenant_id, id),
  FOREIGN KEY (tenant_id, order_item_id) REFERENCES lab_order_items (tenant_id, id)
);

CREATE TABLE sample_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  sample_id   uuid NOT NULL,
  event       text NOT NULL,
  actor_id    uuid,
  note        text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, sample_id) REFERENCES samples (tenant_id, id),
  FOREIGN KEY (tenant_id, actor_id)  REFERENCES memberships (tenant_id, user_id)
);

------------------------------------------------------------------- results and reports
CREATE TABLE lab_results (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL,
  order_item_id    uuid NOT NULL,
  version          int NOT NULL DEFAULT 1 CHECK (version > 0),
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','verified','approved')),
  entered_by       uuid NOT NULL,
  verified_by      uuid,
  approved_by      uuid,
  approved_at      timestamptz,
  amendment_reason text,
  CHECK (version = 1 OR amendment_reason IS NOT NULL),
  CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, order_item_id, version),
  FOREIGN KEY (tenant_id, order_item_id) REFERENCES lab_order_items (tenant_id, id),
  FOREIGN KEY (tenant_id, entered_by)    REFERENCES memberships (tenant_id, user_id),
  FOREIGN KEY (tenant_id, verified_by)   REFERENCES memberships (tenant_id, user_id),
  FOREIGN KEY (tenant_id, approved_by)   REFERENCES memberships (tenant_id, user_id)
);

CREATE TABLE lab_result_values (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL,
  result_id      uuid NOT NULL,
  parameter_id   uuid NOT NULL,
  parameter_name text NOT NULL,
  value_numeric  numeric,
  value_text     text,
  unit           text,
  ref_range      text,                 -- snapshot of the range used
  flag           text NOT NULL DEFAULT 'none' CHECK (flag IN ('none','normal','low','high','abnormal','critical')),
  CHECK (num_nonnulls(value_numeric, value_text) = 1),
  UNIQUE (result_id, parameter_id),
  FOREIGN KEY (tenant_id, result_id)    REFERENCES lab_results (tenant_id, id),
  FOREIGN KEY (tenant_id, parameter_id) REFERENCES test_parameters (tenant_id, id)
);

CREATE TABLE critical_acknowledgements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  result_id       uuid NOT NULL,
  notified_person text NOT NULL,
  notified_by     uuid NOT NULL,
  notified_at     timestamptz NOT NULL DEFAULT now(),
  outcome         text NOT NULL,
  FOREIGN KEY (tenant_id, result_id)   REFERENCES lab_results (tenant_id, id),
  FOREIGN KEY (tenant_id, notified_by) REFERENCES memberships (tenant_id, user_id)
);

CREATE TABLE files (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  object_key text NOT NULL UNIQUE,
  mime_type  text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  sha256     text NOT NULL,
  UNIQUE (tenant_id, id)
);

CREATE TABLE report_versions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  order_id      uuid NOT NULL,
  version       int NOT NULL CHECK (version > 0),
  report_number text NOT NULL,
  file_id       uuid NOT NULL,
  status        text NOT NULL DEFAULT 'published' CHECK (status IN ('published','superseded','revoked')),
  status_reason text,
  published_by  uuid NOT NULL,
  published_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'published' OR status_reason IS NOT NULL),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, order_id, version),
  FOREIGN KEY (tenant_id, branch_id)    REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, order_id)     REFERENCES lab_orders (tenant_id, id),
  FOREIGN KEY (tenant_id, file_id)      REFERENCES files (tenant_id, id),
  FOREIGN KEY (tenant_id, published_by) REFERENCES memberships (tenant_id, user_id)
);

-- Exactly which result versions each report contains.
CREATE TABLE report_results (
  tenant_id uuid NOT NULL,
  report_id uuid NOT NULL,
  result_id uuid NOT NULL,
  PRIMARY KEY (report_id, result_id),
  FOREIGN KEY (tenant_id, report_id) REFERENCES report_versions (tenant_id, id),
  FOREIGN KEY (tenant_id, result_id) REFERENCES lab_results (tenant_id, id)
);

------------------------------------------------------------------- billing
CREATE TABLE invoices (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL,
  branch_id      uuid NOT NULL,
  patient_id     uuid NOT NULL,
  invoice_number text NOT NULL,
  order_id       uuid,
  appointment_id uuid,
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','void')),
  subtotal       numeric(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount       numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  tax            numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax >= 0),
  total          numeric(14,2) GENERATED ALWAYS AS (subtotal - discount + tax) STORED,
  discount_by    uuid,
  discount_reason text,
  void_reason    text,
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (discount <= subtotal),
  CHECK (discount = 0 OR (discount_by IS NOT NULL AND discount_reason IS NOT NULL)),
  CHECK (status <> 'void' OR void_reason IS NOT NULL),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, invoice_number),
  FOREIGN KEY (tenant_id, branch_id)      REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id)     REFERENCES patients (tenant_id, id),
  FOREIGN KEY (tenant_id, order_id)       REFERENCES lab_orders (tenant_id, id),
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments (tenant_id, id),
  FOREIGN KEY (tenant_id, discount_by)    REFERENCES memberships (tenant_id, user_id),
  FOREIGN KEY (tenant_id, created_by)     REFERENCES memberships (tenant_id, user_id)
);

CREATE TABLE invoice_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  invoice_id    uuid NOT NULL,
  order_item_id uuid,
  description   text NOT NULL,
  quantity      int NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price    numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  line_total    numeric(14,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  FOREIGN KEY (tenant_id, invoice_id)    REFERENCES invoices (tenant_id, id),
  FOREIGN KEY (tenant_id, order_item_id) REFERENCES lab_order_items (tenant_id, id)
);

CREATE TABLE cash_sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,
  cashier_id      uuid NOT NULL,
  opened_at       timestamptz NOT NULL DEFAULT now(),
  opening_float   numeric(14,2) NOT NULL DEFAULT 0 CHECK (opening_float >= 0),
  closed_at       timestamptz,
  expected_cash   numeric(14,2),
  counted_cash    numeric(14,2),
  variance_reason text,
  CHECK (closed_at IS NULL OR (expected_cash IS NOT NULL AND counted_cash IS NOT NULL)),
  CHECK (closed_at IS NULL OR expected_cash = counted_cash OR variance_reason IS NOT NULL),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id)  REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, cashier_id) REFERENCES memberships (tenant_id, user_id)
);
CREATE UNIQUE INDEX cash_sessions_one_open ON cash_sessions (tenant_id, branch_id, cashier_id)
  WHERE closed_at IS NULL;

CREATE TABLE payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,
  invoice_id      uuid NOT NULL,
  cash_session_id uuid,
  method          text NOT NULL CHECK (method IN ('cash','bank','card','mfs','other')),
  amount          numeric(14,2) NOT NULL CHECK (amount > 0),
  reference       text,
  idempotency_key text NOT NULL,
  received_by     uuid,
  received_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, idempotency_key),
  FOREIGN KEY (tenant_id, branch_id)       REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id)      REFERENCES invoices (tenant_id, id),
  FOREIGN KEY (tenant_id, cash_session_id) REFERENCES cash_sessions (tenant_id, id),
  FOREIGN KEY (tenant_id, received_by)     REFERENCES memberships (tenant_id, user_id)
);

CREATE TABLE refunds (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,
  payment_id      uuid NOT NULL,
  cash_session_id uuid,
  amount          numeric(14,2) NOT NULL CHECK (amount > 0),
  reason          text NOT NULL,
  approved_by     uuid NOT NULL,
  idempotency_key text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key),
  FOREIGN KEY (tenant_id, branch_id)       REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, payment_id)      REFERENCES payments (tenant_id, id),
  FOREIGN KEY (tenant_id, cash_session_id) REFERENCES cash_sessions (tenant_id, id),
  FOREIGN KEY (tenant_id, approved_by)     REFERENCES memberships (tenant_id, user_id)
);

-- security_invoker so the caller's row policies apply to the view.
CREATE VIEW invoice_balances WITH (security_invoker = true) AS
SELECT i.id AS invoice_id, i.tenant_id, i.branch_id, i.status, i.total,
       COALESCE(p.paid, 0) AS paid, COALESCE(r.refunded, 0) AS refunded,
       CASE WHEN i.status = 'void' THEN 0
            ELSE i.total - COALESCE(p.paid, 0) + COALESCE(r.refunded, 0) END AS due
FROM invoices i
LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM payments WHERE invoice_id = i.id) p ON true
LEFT JOIN LATERAL (SELECT sum(f.amount) AS refunded FROM refunds f
                   JOIN payments q ON q.id = f.payment_id WHERE q.invoice_id = i.id) r ON true;

------------------------------------------------------------------- governance
CREATE TABLE audit_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  branch_id     uuid,
  actor_user_id uuid REFERENCES users(id),
  action        text NOT NULL,
  resource_type text NOT NULL,
  resource_id   uuid,
  reason        text,
  request_id    text,
  source_ip     inet,
  metadata      jsonb NOT NULL DEFAULT '{}',
  occurred_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_time_idx ON audit_events (tenant_id, occurred_at DESC);

CREATE TABLE notification_jobs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  patient_id    uuid,
  channel       text NOT NULL CHECK (channel IN ('sms','email')),
  template_key  text NOT NULL,
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','dead')),
  attempts      int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id)
);

CREATE TABLE outbox_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  topic        text NOT NULL,
  payload      jsonb NOT NULL,          -- ids only, never patient data
  created_at   timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

------------------------------------------------------------------- integrity triggers
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['audit_events','sample_events','payments','refunds','commission_entries',
                           'encounter_addenda','patient_consents','critical_acknowledgements','report_results'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_change()',
                   t || '_append_only', t);
  END LOOP;
END $$;

-- Signed clinical documents and approved results never change.
CREATE FUNCTION freeze_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'prescriptions' AND TG_OP = 'UPDATE' AND OLD.status = 'signed' AND NEW.status = 'superseded'
     AND to_jsonb(NEW) - 'status' = to_jsonb(OLD) - 'status' THEN RETURN NEW; END IF;
  IF OLD.status = ANY (TG_ARGV) THEN RAISE EXCEPTION '% in status % is immutable', TG_TABLE_NAME, OLD.status; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER encounters_freeze    BEFORE UPDATE OR DELETE ON encounters    FOR EACH ROW EXECUTE FUNCTION freeze_final('signed');
CREATE TRIGGER prescriptions_freeze BEFORE UPDATE OR DELETE ON prescriptions FOR EACH ROW EXECUTE FUNCTION freeze_final('signed','superseded');
CREATE TRIGGER lab_results_freeze   BEFORE UPDATE OR DELETE ON lab_results   FOR EACH ROW EXECUTE FUNCTION freeze_final('approved');

-- Child rows are editable only while the parent is a draft.
-- args: parent table, fk column
CREATE FUNCTION children_of_draft_only() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r jsonb; st text;
BEGIN
  FOREACH r IN ARRAY CASE TG_OP WHEN 'INSERT' THEN ARRAY[to_jsonb(NEW)]
                                WHEN 'DELETE' THEN ARRAY[to_jsonb(OLD)]
                                ELSE ARRAY[to_jsonb(OLD), to_jsonb(NEW)] END LOOP
    EXECUTE format('SELECT status FROM %I WHERE id = $1 FOR UPDATE', TG_ARGV[0]) INTO st USING (r ->> TG_ARGV[1])::uuid;
    IF st IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION '% can only change while % is draft', TG_TABLE_NAME, TG_ARGV[0]; END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER lab_result_values_guard BEFORE INSERT OR UPDATE OR DELETE ON lab_result_values
  FOR EACH ROW EXECUTE FUNCTION children_of_draft_only('lab_results','result_id');
CREATE TRIGGER prescription_items_guard BEFORE INSERT OR UPDATE OR DELETE ON prescription_items
  FOR EACH ROW EXECUTE FUNCTION children_of_draft_only('prescriptions','prescription_id');
CREATE TRIGGER invoice_items_guard BEFORE INSERT OR UPDATE OR DELETE ON invoice_items
  FOR EACH ROW EXECUTE FUNCTION children_of_draft_only('invoices','invoice_id');

-- State machines. args: 'from>to' pairs.
CREATE FUNCTION check_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> OLD.status AND NOT (OLD.status || '>' || NEW.status) = ANY (TG_ARGV) THEN
    RAISE EXCEPTION '% cannot move from % to %', TG_TABLE_NAME, OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER appointments_flow BEFORE UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION check_transition(
  'booked>checked_in','booked>cancelled','booked>no_show','checked_in>in_consultation','checked_in>cancelled','in_consultation>completed');
CREATE TRIGGER samples_flow BEFORE UPDATE ON samples FOR EACH ROW EXECUTE FUNCTION check_transition(
  'pending>collected','collected>received','collected>rejected','received>rejected');
CREATE TRIGGER lab_results_flow BEFORE UPDATE ON lab_results FOR EACH ROW EXECUTE FUNCTION check_transition(
  'draft>submitted','submitted>draft','submitted>verified','verified>draft','verified>approved');
CREATE TRIGGER invoices_flow BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION check_transition(
  'draft>issued','draft>void','issued>void');
CREATE TRIGGER report_versions_flow BEFORE UPDATE ON report_versions FOR EACH ROW EXECUTE FUNCTION check_transition(
  'published>superseded','published>revoked');

-- A published report's content is fixed; only status and its reason may change.
CREATE FUNCTION freeze_report() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR to_jsonb(NEW) - '{status,status_reason}'::text[] <> to_jsonb(OLD) - '{status,status_reason}'::text[]
  THEN RAISE EXCEPTION 'published reports are immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER report_versions_freeze BEFORE UPDATE OR DELETE ON report_versions FOR EACH ROW EXECUTE FUNCTION freeze_report();

CREATE FUNCTION report_needs_approved_result() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM lab_results r
    JOIN lab_order_items i ON i.id = r.order_item_id
    JOIN report_versions v ON v.order_id = i.order_id AND v.id = NEW.report_id
    WHERE r.id = NEW.result_id AND r.status = 'approved')
  THEN RAISE EXCEPTION 'only approved results of the same order can be reported'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER report_results_approved BEFORE INSERT ON report_results FOR EACH ROW EXECUTE FUNCTION report_needs_approved_result();

-- Invoice: must start as draft, totals must match items when issued, money fields freeze after issue.
CREATE FUNCTION guard_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE items numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'invoices are never deleted; void them'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN RAISE EXCEPTION 'invoices start as draft'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'void' THEN RAISE EXCEPTION 'void invoices are immutable'; END IF;
  IF OLD.status = 'issued' AND
     to_jsonb(NEW) - '{status,void_reason,total}'::text[] <> to_jsonb(OLD) - '{status,void_reason,total}'::text[]
  THEN RAISE EXCEPTION 'issued invoices are immutable'; END IF;
  IF OLD.status = 'draft' AND NEW.status = 'issued' THEN
    SELECT COALESCE(sum(line_total), 0) INTO items FROM invoice_items WHERE invoice_id = NEW.id;
    IF items <> NEW.subtotal THEN RAISE EXCEPTION 'subtotal % does not match items %', NEW.subtotal, items; END IF;
  END IF;
  IF NEW.status = 'void' AND
     (SELECT COALESCE(sum(amount), 0) FROM payments WHERE invoice_id = NEW.id) <>
     (SELECT COALESCE(sum(f.amount), 0) FROM refunds f JOIN payments p ON p.id = f.payment_id WHERE p.invoice_id = NEW.id)
  THEN RAISE EXCEPTION 'refund all payments before voiding'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoices_guard BEFORE INSERT OR UPDATE OR DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION guard_invoice();

-- Both money triggers lock the invoice so parallel requests cannot overpay or over-refund.
CREATE FUNCTION guard_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE inv invoices; due numeric;
BEGIN
  SELECT * INTO inv FROM invoices WHERE id = NEW.invoice_id AND tenant_id = NEW.tenant_id FOR UPDATE;
  IF inv.status IS DISTINCT FROM 'issued' THEN RAISE EXCEPTION 'payments need an issued invoice'; END IF;
  IF inv.branch_id <> NEW.branch_id THEN RAISE EXCEPTION 'payment branch differs from invoice'; END IF;
  SELECT b.due INTO due FROM invoice_balances b WHERE b.invoice_id = inv.id;
  IF NEW.amount > due THEN RAISE EXCEPTION 'payment % exceeds due %', NEW.amount, due; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payments_guard BEFORE INSERT ON payments FOR EACH ROW EXECUTE FUNCTION guard_payment();

CREATE FUNCTION guard_refund() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pay payments; already numeric;
BEGIN
  SELECT * INTO pay FROM payments WHERE id = NEW.payment_id AND tenant_id = NEW.tenant_id;
  PERFORM 1 FROM invoices WHERE id = pay.invoice_id FOR UPDATE;
  IF pay.branch_id IS DISTINCT FROM NEW.branch_id THEN RAISE EXCEPTION 'refund branch differs from payment'; END IF;
  SELECT COALESCE(sum(amount), 0) INTO already FROM refunds WHERE payment_id = NEW.payment_id;
  IF already + NEW.amount > pay.amount THEN RAISE EXCEPTION 'refund exceeds payment'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refunds_guard BEFORE INSERT ON refunds FOR EACH ROW EXECUTE FUNCTION guard_refund();

------------------------------------------------------------------- grants and row level security
GRANT USAGE ON SCHEMA public TO medicore_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO medicore_app;
-- Deletes only where removing a row is a normal draft/configuration edit.
GRANT DELETE ON role_permissions, membership_branch_roles, branch_test_prices, test_package_items,
                lab_result_values, prescription_items, invoice_items, sample_order_items TO medicore_app;
REVOKE INSERT, UPDATE ON plans, permissions FROM medicore_app;
-- Tenant lifecycle and plans are changed by platform tooling, not by the tenant app.
REVOKE INSERT, UPDATE ON tenants, subscriptions FROM medicore_app;
GRANT UPDATE (name, locale, report_release_policy, updated_at) ON tenants TO medicore_app;
REVOKE INSERT, UPDATE ON invoice_balances FROM medicore_app;

REVOKE ALL ON FUNCTION auth_find_user(text), auth_my_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_user(text), auth_my_tenants() TO medicore_app;

-- Every table that has tenant_id gets forced isolation. Re-run this block's logic in any migration
-- that adds a table; db/tests/security.sql fails if one is missed.
DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT c.relname,
                  EXISTS (SELECT 1 FROM pg_attribute b WHERE b.attrelid = c.oid AND b.attname = 'branch_id') AS has_branch
           FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id'
           WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.relname);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t.relname);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = ctx_tenant()) WITH CHECK (tenant_id = ctx_tenant())', t.relname);
    -- Branch scope for rows owned by a branch. branches/audit/assignment tables stay organization-wide.
    IF t.has_branch AND t.relname NOT IN ('audit_events','membership_branch_roles') THEN
      EXECUTE format('CREATE POLICY branch_scope ON %I AS RESTRICTIVE USING (ctx_branch_allowed(branch_id)) WITH CHECK (ctx_branch_allowed(branch_id))', t.relname);
    END IF;
  END LOOP;
END $$;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_self ON tenants USING (id = ctx_tenant()) WITH CHECK (id = ctx_tenant());

-- Identity tables have no tenant_id: scope them to the signed-in user (or same-tenant colleagues).
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY users_read ON users FOR SELECT USING (
  id = ctx_user()
  OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id AND m.tenant_id = ctx_tenant())
  OR EXISTS (SELECT 1 FROM patient_user_links l WHERE l.user_id = users.id AND l.tenant_id = ctx_tenant()));
CREATE POLICY users_insert ON users FOR INSERT WITH CHECK (ctx_tenant() IS NOT NULL);
CREATE POLICY users_update_self ON users FOR UPDATE USING (id = ctx_user()) WITH CHECK (id = ctx_user());

ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_sessions ON user_sessions USING (user_id = ctx_user()) WITH CHECK (user_id = ctx_user());
ALTER TABLE auth_tokens ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_tokens ON auth_tokens USING (user_id = ctx_user()) WITH CHECK (user_id = ctx_user());

-- Prisma's bookkeeping table already exists here under `migrate deploy`; the app must not touch it.
DO $$ BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON public._prisma_migrations FROM medicore_app;
  END IF;
END $$;

COMMIT;
