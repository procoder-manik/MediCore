-- Cash close and the commission ledger. No new tables: 0001 already isolates all of these by tenant.
BEGIN;

-- A session starts open, only closing changes it, and the expected cash is what its records add up to.
CREATE FUNCTION guard_cash_session() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.closed_at IS NOT NULL THEN RAISE EXCEPTION 'cash sessions start open'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.closed_at IS NOT NULL THEN RAISE EXCEPTION 'a closed cash session is immutable'; END IF;
  IF to_jsonb(NEW) - '{closed_at,expected_cash,counted_cash,variance_reason}'::text[]
     <> to_jsonb(OLD) - '{closed_at,expected_cash,counted_cash,variance_reason}'::text[]
  THEN RAISE EXCEPTION 'an open cash session can only be closed'; END IF;
  IF NEW.closed_at IS NOT NULL THEN
    SELECT OLD.opening_float
         + (SELECT COALESCE(sum(amount), 0) FROM payments WHERE cash_session_id = OLD.id)
         - (SELECT COALESCE(sum(amount), 0) FROM refunds WHERE cash_session_id = OLD.id)
      INTO expected;
    IF NEW.expected_cash IS DISTINCT FROM expected THEN RAISE EXCEPTION 'expected cash is %', expected; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cash_sessions_guard BEFORE INSERT OR UPDATE ON cash_sessions
  FOR EACH ROW EXECUTE FUNCTION guard_cash_session();

-- Only cash enters a session: the open one, of this branch, belonging to whoever handles the money.
-- The share lock makes a close wait for money that is still being written.
CREATE FUNCTION guard_session_money() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s cash_sessions; r jsonb := to_jsonb(NEW); method text;
BEGIN
  IF NEW.cash_session_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO s FROM cash_sessions WHERE id = NEW.cash_session_id AND tenant_id = NEW.tenant_id FOR SHARE;
  IF s.id IS NULL OR s.closed_at IS NOT NULL THEN RAISE EXCEPTION 'cash session is not open'; END IF;
  IF s.branch_id <> NEW.branch_id THEN RAISE EXCEPTION 'cash session belongs to another branch'; END IF;
  IF s.cashier_id IS DISTINCT FROM COALESCE(r ->> 'received_by', r ->> 'approved_by')::uuid
  THEN RAISE EXCEPTION 'cash session belongs to another person'; END IF;
  IF TG_TABLE_NAME = 'payments' THEN method := r ->> 'method';
  ELSE SELECT p.method INTO method FROM payments p WHERE p.id = (r ->> 'payment_id')::uuid;
  END IF;
  IF method IS DISTINCT FROM 'cash' THEN RAISE EXCEPTION 'only cash belongs to a cash session'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payments_session BEFORE INSERT ON payments FOR EACH ROW EXECUTE FUNCTION guard_session_money();
CREATE TRIGGER refunds_session  BEFORE INSERT ON refunds  FOR EACH ROW EXECUTE FUNCTION guard_session_money();

-- A changed rate is a new rule, so an old entry can always be explained.
CREATE TRIGGER commission_rules_append_only BEFORE UPDATE OR DELETE ON commission_rules
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE UNIQUE INDEX commission_rules_one_per_day
  ON commission_rules (tenant_id, referrer_id, department_id, effective_from) NULLS NOT DISTINCT;

-- Commission belongs to the order's referrer and reversals never exceed what was earned.
CREATE FUNCTION guard_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM lab_order_items i JOIN lab_orders o ON o.id = i.order_id
                 WHERE i.id = NEW.order_item_id AND i.tenant_id = NEW.tenant_id AND o.referrer_id = NEW.referrer_id)
  THEN RAISE EXCEPTION 'commission referrer differs from the order'; END IF;
  IF NEW.amount + (SELECT COALESCE(sum(amount), 0) FROM commission_entries WHERE order_item_id = NEW.order_item_id) < 0
  THEN RAISE EXCEPTION 'commission reversal exceeds what was earned'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER commission_entries_guard BEFORE INSERT ON commission_entries
  FOR EACH ROW EXECUTE FUNCTION guard_commission();

COMMIT;
