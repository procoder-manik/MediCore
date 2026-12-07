-- Run after the migrations on a throwaway database. Any failed check stops psql with an error.
\set ON_ERROR_STOP on
\set QUIET on

CREATE FUNCTION public.must_fail(stmt text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'PASS %  [%]', label, SQLERRM; RETURN;
  END;
  RAISE EXCEPTION 'FAIL % (statement was allowed)', label;
END $$;

CREATE FUNCTION public.must_equal(stmt text, expected bigint, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got bigint;
BEGIN
  EXECUTE stmt INTO got;
  IF got IS DISTINCT FROM expected THEN RAISE EXCEPTION 'FAIL %: expected %, got %', label, expected, got; END IF;
  RAISE NOTICE 'PASS %', label;
END $$;

SELECT must_equal($q$
  SELECT count(*) FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='tenant_id'
  WHERE c.relkind='r' AND c.relnamespace='public'::regnamespace
    AND NOT (c.relrowsecurity AND c.relforcerowsecurity) $q$, 0, 'every tenant table has forced RLS');

-- Fixtures (synthetic), created by the owner/superuser.
INSERT INTO tenants (id,name,slug,organization_type) VALUES
 ('a0000000-0000-0000-0000-000000000000','Alpha','alpha','both'),
 ('b0000000-0000-0000-0000-000000000000','Beta','beta','both');
INSERT INTO users (id,email,full_name,status) VALUES
 ('a0000000-0000-0000-0000-000000000001','a@example.test','Staff A','active'),
 ('b0000000-0000-0000-0000-000000000001','b@example.test','Staff B','active');
INSERT INTO memberships (tenant_id,user_id) VALUES
 ('a0000000-0000-0000-0000-000000000000','a0000000-0000-0000-0000-000000000001'),
 ('b0000000-0000-0000-0000-000000000000','b0000000-0000-0000-0000-000000000001');
INSERT INTO branches (id,tenant_id,code,name) VALUES
 ('a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-000000000000','A1','Alpha One'),
 ('a0000000-0000-0000-0000-0000000000b2','a0000000-0000-0000-0000-000000000000','A2','Alpha Two'),
 ('b0000000-0000-0000-0000-0000000000b1','b0000000-0000-0000-0000-000000000000','B1','Beta One');
INSERT INTO patients (id,tenant_id,patient_number,name_en) VALUES
 ('a0000000-0000-0000-0000-0000000000a1','a0000000-0000-0000-0000-000000000000','P-1','Test A'),
 ('a0000000-0000-0000-0000-0000000000a2','a0000000-0000-0000-0000-000000000000','P-2','Test A2'),
 ('b0000000-0000-0000-0000-0000000000a1','b0000000-0000-0000-0000-000000000000','P-1','Test B');
INSERT INTO invoices (id,tenant_id,branch_id,patient_id,invoice_number,subtotal) VALUES
 ('b0000000-0000-0000-0000-0000000000f1','b0000000-0000-0000-0000-000000000000',
  'b0000000-0000-0000-0000-0000000000b1','b0000000-0000-0000-0000-0000000000a1','INV-B',100);

SET ROLE medicore_app;

SELECT must_equal('SELECT count(*) FROM patients', 0, 'no context shows no patients');
SELECT must_equal('SELECT count(*) FROM tenants', 0, 'no context shows no tenants');

SET app.tenant_id = 'a0000000-0000-0000-0000-000000000000';
SET app.user_id   = 'a0000000-0000-0000-0000-000000000001';
SET app.branch_ids = '*';

SELECT must_equal('SELECT count(*) FROM patients', 2, 'tenant A sees only its patients');
SELECT must_equal('SELECT count(*) FROM tenants', 1, 'tenant A sees only itself');
SELECT must_equal('SELECT count(*) FROM users', 1, 'tenant A cannot list tenant B users');
SELECT must_equal('SELECT count(*) FROM invoices', 0, 'tenant A cannot read tenant B invoice');
SELECT must_equal('SELECT count(*) FROM invoice_balances', 0, 'balance view respects RLS');
SELECT must_equal($q$ WITH x AS (UPDATE invoices SET subtotal=0 WHERE invoice_number='INV-B' RETURNING 1)
  SELECT count(*) FROM x $q$, 0, 'tenant A cannot update tenant B invoice');
SELECT must_fail($q$ INSERT INTO patients (tenant_id,patient_number,name_en)
  VALUES ('b0000000-0000-0000-0000-000000000000','X','x') $q$, 'cannot insert into another tenant');
SELECT must_fail($q$ INSERT INTO invoices (tenant_id,branch_id,patient_id,invoice_number)
  VALUES ('a0000000-0000-0000-0000-000000000000','a0000000-0000-0000-0000-0000000000b1',
          'b0000000-0000-0000-0000-0000000000a1','X') $q$, 'cannot reference another tenant''s patient');
SELECT must_fail($q$ UPDATE tenants SET status='active' $q$, 'tenant cannot change own subscription status');

-- Money
SELECT must_fail($q$ INSERT INTO invoices (tenant_id,branch_id,patient_id,invoice_number,subtotal,discount,discount_by,discount_reason)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-0000000000a1','NEG',100,500,ctx_user(),'x') $q$,
  'discount larger than subtotal is rejected');
INSERT INTO invoices (id,tenant_id,branch_id,patient_id,invoice_number,subtotal) VALUES
 ('a0000000-0000-0000-0000-0000000000f1',ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1',
  'a0000000-0000-0000-0000-0000000000a1','INV-A',500);
SELECT must_fail($q$ UPDATE invoices SET status='issued' WHERE invoice_number='INV-A' $q$, 'cannot issue when items do not match');
INSERT INTO invoice_items (tenant_id,invoice_id,description,unit_price)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000f1','CBC',500);
UPDATE invoices SET status='issued' WHERE invoice_number='INV-A';
SELECT must_fail($q$ UPDATE invoices SET subtotal=1 WHERE invoice_number='INV-A' $q$, 'issued invoice is immutable');
SELECT must_fail($q$ DELETE FROM invoice_items WHERE invoice_id='a0000000-0000-0000-0000-0000000000f1' $q$, 'issued items are immutable');
INSERT INTO payments (id,tenant_id,branch_id,invoice_id,method,amount,idempotency_key) VALUES
 ('a0000000-0000-0000-0000-0000000000e1',ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1',
  'a0000000-0000-0000-0000-0000000000f1','cash',300,'k1');
SELECT must_fail($q$ INSERT INTO payments (tenant_id,branch_id,invoice_id,method,amount,idempotency_key)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-0000000000f1','cash',1,'k1') $q$,
  'same idempotency key cannot pay twice');
SELECT must_fail($q$ INSERT INTO payments (tenant_id,branch_id,invoice_id,method,amount,idempotency_key)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-0000000000f1','cash',201,'k2') $q$,
  'overpayment is rejected');
SELECT must_equal($q$ SELECT due::bigint FROM invoice_balances WHERE invoice_id='a0000000-0000-0000-0000-0000000000f1' $q$, 200, 'due is derived correctly');
SELECT must_fail($q$ INSERT INTO refunds (tenant_id,branch_id,payment_id,amount,reason,approved_by,idempotency_key)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-0000000000e1',301,'x',ctx_user(),'r1') $q$,
  'refund above payment is rejected');
SELECT must_fail($q$ UPDATE payments SET amount=1 $q$, 'payments are append-only');
SELECT must_fail($q$ UPDATE invoices SET status='void', void_reason='x' WHERE invoice_number='INV-A' $q$, 'cannot void with unrefunded money');

-- Lab flow
INSERT INTO departments (id,tenant_id,code,name_en) VALUES ('a0000000-0000-0000-0000-0000000000d1',ctx_tenant(),'HEM','Haematology');
INSERT INTO tests (id,tenant_id,department_id,code,name_en,specimen,price) VALUES
 ('a0000000-0000-0000-0000-000000000071',ctx_tenant(),'a0000000-0000-0000-0000-0000000000d1','CBC','CBC','blood',500);
INSERT INTO test_parameters (id,tenant_id,test_id,code,name,value_type,unit) VALUES
 ('a0000000-0000-0000-0000-000000000072',ctx_tenant(),'a0000000-0000-0000-0000-000000000071','HB','Haemoglobin','numeric','g/dL');
INSERT INTO lab_orders (id,tenant_id,branch_id,patient_id,order_number) VALUES
 ('a0000000-0000-0000-0000-000000000081',ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-0000000000a1','ORD-1');
UPDATE lab_orders SET idempotency_key = 'k-order' WHERE id = 'a0000000-0000-0000-0000-000000000081';
SELECT must_fail($q$ INSERT INTO lab_orders (tenant_id,branch_id,patient_id,order_number,idempotency_key) VALUES
 (ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-0000000000a1','ORD-2','k-order') $q$,
  'same idempotency key cannot create two orders');
INSERT INTO lab_order_items (id,tenant_id,order_id,test_id,test_code,test_name,price) VALUES
 ('a0000000-0000-0000-0000-000000000082',ctx_tenant(),'a0000000-0000-0000-0000-000000000081','a0000000-0000-0000-0000-000000000071','CBC','CBC',500);
INSERT INTO lab_results (id,tenant_id,order_item_id,entered_by) VALUES
 ('a0000000-0000-0000-0000-000000000083',ctx_tenant(),'a0000000-0000-0000-0000-000000000082',ctx_user());
INSERT INTO lab_result_values (tenant_id,result_id,parameter_id,parameter_name,value_numeric,unit)
 VALUES (ctx_tenant(),'a0000000-0000-0000-0000-000000000083','a0000000-0000-0000-0000-000000000072','Haemoglobin',13.2,'g/dL');
INSERT INTO files (id,tenant_id,object_key,mime_type,size_bytes,sha256) VALUES
 ('a0000000-0000-0000-0000-000000000084',ctx_tenant(),'a/r1.pdf','application/pdf',1,'x');
INSERT INTO report_versions (id,tenant_id,branch_id,order_id,version,report_number,file_id,published_by) VALUES
 ('a0000000-0000-0000-0000-000000000085',ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-000000000081',1,'R-1','a0000000-0000-0000-0000-000000000084',ctx_user());
SELECT must_fail($q$ INSERT INTO report_results VALUES (ctx_tenant(),'a0000000-0000-0000-0000-000000000085','a0000000-0000-0000-0000-000000000083') $q$,
  'unapproved result cannot be reported');
SELECT must_fail($q$ UPDATE lab_results SET status='approved', approved_by=ctx_user(), approved_at=now() $q$, 'cannot skip verification');
UPDATE lab_results SET status='submitted';
SELECT must_fail($q$ UPDATE lab_result_values SET value_numeric=1 $q$, 'submitted values are locked');
UPDATE lab_results SET status='verified', verified_by=ctx_user();
UPDATE lab_results SET status='approved', approved_by=ctx_user(), approved_at=now();
INSERT INTO report_results VALUES (ctx_tenant(),'a0000000-0000-0000-0000-000000000085','a0000000-0000-0000-0000-000000000083');
SELECT must_fail($q$ UPDATE lab_results SET amendment_reason='x' $q$, 'approved result is immutable');
SELECT must_fail($q$ UPDATE report_versions SET report_number='R-2' $q$, 'published report is immutable');
INSERT INTO report_releases (tenant_id,report_id,reason,released_by) VALUES
 (ctx_tenant(),'a0000000-0000-0000-0000-000000000085','test',ctx_user());
SELECT must_fail($q$ UPDATE report_releases SET reason='x' $q$, 'a release record cannot be edited');
SET app.tenant_id = 'b0000000-0000-0000-0000-000000000000';
SELECT must_equal('SELECT count(*) FROM report_releases', 0, 'releases are tenant isolated');
SET app.tenant_id = 'a0000000-0000-0000-0000-000000000000';

-- Serial queue
INSERT INTO doctors (id,tenant_id,name) VALUES ('a0000000-0000-0000-0000-000000000091',ctx_tenant(),'Dr Test');
INSERT INTO doctor_sessions (id,tenant_id,branch_id,doctor_id,session_date,starts_at,ends_at,capacity) VALUES
 ('a0000000-0000-0000-0000-000000000092',ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-000000000091',
  current_date,now(),now()+interval '2 hours',1);
INSERT INTO appointments (tenant_id,branch_id,session_id,patient_id) VALUES
 (ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-000000000092','a0000000-0000-0000-0000-0000000000a1');
SELECT must_fail($q$ INSERT INTO appointments (tenant_id,branch_id,session_id,patient_id)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-000000000092','a0000000-0000-0000-0000-0000000000a2') $q$,
  'full session rejects another serial');

-- Consultation: signed records cannot change
INSERT INTO encounters (id,tenant_id,branch_id,patient_id,doctor_id,chief_complaint) VALUES
 ('a0000000-0000-0000-0000-0000000000c1',ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-0000000000a1',
  'a0000000-0000-0000-0000-000000000091','test');
SELECT must_fail($q$ INSERT INTO encounter_addenda (tenant_id,encounter_id,note,reason,created_by)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000c1','x','x',ctx_user()) $q$, 'no addendum on a draft');
INSERT INTO prescriptions (id,tenant_id,encounter_id) VALUES
 ('a0000000-0000-0000-0000-0000000000c2',ctx_tenant(),'a0000000-0000-0000-0000-0000000000c1');
INSERT INTO prescription_items (tenant_id,prescription_id,medicine,dose,frequency,duration)
 VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000c2','Test','1','1','1');
UPDATE encounters SET status='signed', signed_by=ctx_user(), signed_at=now();
UPDATE prescriptions SET status='signed', signed_by=ctx_user(), signed_at=now();
SELECT must_fail($q$ UPDATE encounters SET chief_complaint='y' $q$, 'signed consultation is immutable');
SELECT must_fail($q$ UPDATE prescriptions SET advice='y' $q$, 'signed prescription is immutable');
SELECT must_fail($q$ UPDATE prescriptions SET status='draft' $q$, 'signed prescription cannot return to draft');
SELECT must_fail($q$ UPDATE prescription_items SET dose='2' $q$, 'signed medicines are immutable');
SELECT must_fail($q$ DELETE FROM prescription_items $q$, 'signed medicines cannot be removed');
INSERT INTO encounter_addenda (tenant_id,encounter_id,note,reason,created_by)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000c1','x','x',ctx_user());
SELECT must_fail($q$ UPDATE encounter_addenda SET note='y' $q$, 'an addendum cannot be edited');

SELECT must_equal($q$ SELECT next_number('patient') + next_number('patient') $q$, 3, 'business numbers increase');

-- Cash session and commission
INSERT INTO cash_sessions (id,tenant_id,branch_id,cashier_id,opening_float) VALUES
 ('a0000000-0000-0000-0000-0000000000c5',ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1',ctx_user(),100);
SELECT must_fail($q$ INSERT INTO payments (tenant_id,branch_id,invoice_id,cash_session_id,method,amount,idempotency_key,received_by)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-0000000000f1',
  'a0000000-0000-0000-0000-0000000000c5','card',1,'k3',ctx_user()) $q$, 'a card payment is not drawer cash');
INSERT INTO payments (tenant_id,branch_id,invoice_id,cash_session_id,method,amount,idempotency_key,received_by)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-0000000000f1',
  'a0000000-0000-0000-0000-0000000000c5','cash',50,'k4',ctx_user());
SELECT must_fail($q$ UPDATE cash_sessions SET closed_at=now(), expected_cash=100, counted_cash=100 $q$,
  'expected cash must match the records');
SELECT must_fail($q$ UPDATE cash_sessions SET closed_at=now(), expected_cash=150, counted_cash=140 $q$, 'a difference needs a reason');
SELECT must_fail($q$ UPDATE cash_sessions SET opening_float=0 $q$, 'the opening float cannot change');
UPDATE cash_sessions SET closed_at=now(), expected_cash=150, counted_cash=150;
SELECT must_fail($q$ UPDATE cash_sessions SET counted_cash=1, variance_reason='x' $q$, 'a closed session is immutable');
SELECT must_fail($q$ INSERT INTO payments (tenant_id,branch_id,invoice_id,cash_session_id,method,amount,idempotency_key,received_by)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-0000000000f1',
  'a0000000-0000-0000-0000-0000000000c5','cash',1,'k5',ctx_user()) $q$, 'a closed session takes no money');
INSERT INTO referrers (id,tenant_id,kind,name) VALUES ('a0000000-0000-0000-0000-0000000000c6',ctx_tenant(),'agent','Test referrer');
INSERT INTO commission_rules (tenant_id,referrer_id,percent,effective_from,approved_by)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000c6',10,current_date,ctx_user());
SELECT must_fail($q$ UPDATE commission_rules SET percent=90 $q$, 'a commission rule cannot be edited');
SELECT must_fail($q$ INSERT INTO commission_entries (tenant_id,referrer_id,order_item_id,amount)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000c6','a0000000-0000-0000-0000-000000000082',10) $q$,
  'commission only for the order''s referrer');

-- Branch scope
SET app.branch_ids = 'a0000000-0000-0000-0000-0000000000b2';
SELECT must_equal('SELECT count(*) FROM invoices', 0, 'other branch cannot see invoices');
SELECT must_equal('SELECT count(*) FROM lab_orders', 0, 'other branch cannot see orders');
SELECT must_equal('SELECT count(*) FROM encounters', 0, 'other branch cannot see consultations');
SELECT must_equal('SELECT count(*) FROM cash_sessions', 0, 'other branch cannot see cash sessions');
SELECT must_fail($q$ INSERT INTO lab_orders (tenant_id,branch_id,patient_id,order_number)
  VALUES (ctx_tenant(),'a0000000-0000-0000-0000-0000000000b1','a0000000-0000-0000-0000-0000000000a1','ORD-2') $q$,
  'cannot write into an unassigned branch');

-- Signed in, no tenant chosen yet: only own memberships and tenants.
RESET app.tenant_id;
SELECT must_equal('SELECT count(*) FROM memberships', 1, 'without tenant only own membership');
SELECT must_equal('SELECT count(*) FROM tenants', 1, 'without tenant only own tenants');
SELECT must_equal($q$ WITH x AS (UPDATE memberships SET status='active', is_owner=true RETURNING 1) SELECT count(*) FROM x $q$,
  0, 'cannot self-modify an active membership');

RESET ROLE;
\echo ALL CHECKS PASSED
