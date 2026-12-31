-- Sync merges a patient's record field by field, so each field needs the time it last changed.
-- A change made here is later than the value it was made over, whatever the two clocks say.
CREATE FUNCTION app.stamp_field_times() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  old_row jsonb := to_jsonb(OLD) - ARRAY['field_times', 'updated_at'];
  new_row jsonb := to_jsonb(NEW) - ARRAY['field_times', 'updated_at'];
  now_us bigint := (extract(epoch FROM clock_timestamp()) * 1000000)::bigint;
  times jsonb := OLD.field_times;
  field text;
BEGIN
  -- Received changes bring their own times.
  IF coalesce(current_setting('app.sync_applying', true), '') = 'on' THEN RETURN NEW; END IF;
  FOR field IN SELECT key FROM jsonb_each(new_row) WHERE value IS DISTINCT FROM old_row -> key LOOP
    times := times || jsonb_build_object(
      field, greatest(now_us, coalesce((times ->> field)::bigint, 0) + 1));
  END LOOP;
  NEW.field_times := times;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER stamp_field_times BEFORE UPDATE ON public.patients
FOR EACH ROW EXECUTE FUNCTION app.stamp_field_times();
