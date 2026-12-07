-- A retried "create order" must not bill the patient twice. Payments and refunds already have this.
BEGIN;

ALTER TABLE lab_orders ADD COLUMN idempotency_key text;
ALTER TABLE lab_orders ADD CONSTRAINT lab_orders_idempotency_key UNIQUE (tenant_id, idempotency_key);

COMMIT;
