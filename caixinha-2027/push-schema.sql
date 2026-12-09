-- Notifications for 2027 only; no changes to accounting tables or their records.
CREATE TABLE IF NOT EXISTS cx27.admin_push_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 admin_email text NOT NULL,
 endpoint text NOT NULL UNIQUE,
 subscription jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cx27.admin_push_queue (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 receipt_id uuid NOT NULL REFERENCES cx27.receipts(id),
 device_id uuid NOT NULL REFERENCES cx27.admin_push_devices(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 next_attempt timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sent','failed','cancelled'))
);
CREATE INDEX IF NOT EXISTS cx27_push_queue_pending ON cx27.admin_push_queue(next_attempt) WHERE state='pending';
REVOKE ALL ON cx27.admin_push_devices,cx27.admin_push_queue FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON cx27.admin_push_devices,cx27.admin_push_queue TO caixinha27_api;
CREATE OR REPLACE FUNCTION cx27.enqueue_admin_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='pending' THEN
  IF TG_OP='INSERT' THEN
   INSERT INTO cx27.admin_push_queue(receipt_id,device_id) SELECT NEW.id,id FROM cx27.admin_push_devices;
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
   INSERT INTO cx27.admin_push_queue(receipt_id,device_id) SELECT NEW.id,id FROM cx27.admin_push_devices;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER cx27_receipt_push AFTER INSERT OR UPDATE OF status ON cx27.receipts FOR EACH ROW EXECUTE FUNCTION cx27.enqueue_admin_push();