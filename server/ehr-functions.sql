-- Clinical JSON remains text so the byte representation of signed records survives migration.
CREATE OR REPLACE FUNCTION ehr_text(doc text, field text) RETURNS text
  LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT doc::jsonb #>> string_to_array(trim(both '.' from replace(replace(substr(field,2), '[', '.'), ']', '')), '.')
$$;
CREATE OR REPLACE FUNCTION ehr_epoch(stamp text) RETURNS numeric
  LANGUAGE plpgsql STABLE STRICT AS $$
BEGIN
  RETURN extract(epoch FROM stamp::timestamptz);
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION ehr_protect_log() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'Log entries cannot be changed.'; END IF;
  IF OLD.id > coalesce((SELECT id FROM log_anchors WHERE tbl=TG_TABLE_NAME),0)
  THEN RAISE EXCEPTION 'Log entries cannot be deleted.'; END IF;
  RETURN OLD;
END $$;

CREATE OR REPLACE FUNCTION ehr_invalidate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO sequences(name,value) VALUES ('workspace_revision',1)
    ON CONFLICT(name) DO UPDATE SET value=sequences.value+1;
  RETURN NULL;
END $$;

-- Keys are arrays in primary-key order, including multi-column keys.
CREATE OR REPLACE FUNCTION ehr_exchange() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prior_id text; next_id text; prior_key text; next_key text;
  previous jsonb; current_row jsonb; current_epoch bigint;
BEGIN
  SELECT epoch INTO current_epoch FROM sync_state WHERE id=1 AND paused=0;
  IF current_epoch IS NULL THEN RETURN NULL; END IF;
  IF TG_OP <> 'INSERT' THEN
    previous := to_jsonb(OLD);
    prior_id := coalesce(previous->>TG_ARGV[0], ehr_text(OLD.data,'$.patientId'));
    IF TG_TABLE_NAME='notes' AND ehr_text(OLD.data,'$.audience')='author-and-named' THEN prior_id := NULL; END IF;
    SELECT '[' || string_agg((previous->col)::text, ',' ORDER BY pos) || ']' INTO prior_key
      FROM unnest(string_to_array(TG_ARGV[1],',')) WITH ORDINALITY AS keys(col,pos);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    current_row := to_jsonb(NEW);
    next_id := coalesce(current_row->>TG_ARGV[0], ehr_text(NEW.data,'$.patientId'));
    IF TG_TABLE_NAME='notes' AND ehr_text(NEW.data,'$.audience')='author-and-named' THEN next_id := NULL; END IF;
    SELECT '[' || string_agg((current_row->col)::text, ',' ORDER BY pos) || ']' INTO next_key
      FROM unnest(string_to_array(TG_ARGV[1],',')) WITH ORDINALITY AS keys(col,pos);
  END IF;
  IF prior_id IS NOT NULL AND (prior_id IS DISTINCT FROM next_id OR prior_key IS DISTINCT FROM next_key) THEN
    INSERT INTO sync_events(epoch,tbl,key,patient_id,data) VALUES(current_epoch,TG_TABLE_NAME,prior_key,prior_id,NULL);
  END IF;
  IF next_id IS NOT NULL AND (prior_id IS DISTINCT FROM next_id OR prior_key IS DISTINCT FROM next_key OR previous->'data' IS DISTINCT FROM current_row->'data') THEN
    INSERT INTO sync_events(epoch,tbl,key,patient_id,data) VALUES(current_epoch,TG_TABLE_NAME,next_key,next_id,NEW.data);
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION ehr_note_vector(doc text) RETURNS tsvector
LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT to_tsvector('simple', regexp_replace(normalize(
    coalesce(doc::jsonb->>'title','') || ' ' || regexp_replace(
      coalesce(doc::jsonb->>'body',''), '(?<!\\)(\*{1,2})([^*[:space:]](?:[^*]*[^*[:space:]])?)\1', '\2', 'g'),NFD),
    U&'[\0300-\036f]', '', 'g'))
$$;
