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

-- Private cache markers share the existing sequence table. The dashboard
-- watermark remains independent. Transfers invalidate both owners.
CREATE OR REPLACE FUNCTION ehr_chart_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prior text; owner_id text; target text;
BEGIN
  IF TG_LEVEL='STATEMENT' THEN
    INSERT INTO sequences(name,value) VALUES ('charts',1)
      ON CONFLICT(name) DO UPDATE SET value=sequences.value+1;
    RETURN NULL;
  END IF;
  IF TG_ARGV[0]='column' THEN
    prior := OLD.patient_id;
    owner_id := NEW.patient_id;
  ELSIF TG_ARGV[0]='patient' THEN
    prior := OLD.id;
    owner_id := NEW.id;
  ELSE
    prior := ehr_text(OLD.data,'$.patientId');
    owner_id := ehr_text(NEW.data,'$.patientId');
  END IF;
  -- Shared teamwork rows have no patient. A merged patient is also an
  -- input of its destination chart.
  FOR target IN SELECT DISTINCT k FROM unnest(ARRAY[
    CASE WHEN TG_OP <> 'INSERT' THEN coalesce('chart:' || prior,'charts') END,
    CASE WHEN TG_OP <> 'DELETE' THEN coalesce('chart:' || owner_id,'charts') END,
    CASE WHEN TG_ARGV[0]='patient' AND TG_OP <> 'INSERT' THEN 'chart:' || ehr_text(OLD.data,'$.mergedInto') END,
    CASE WHEN TG_ARGV[0]='patient' AND TG_OP <> 'DELETE' THEN 'chart:' || ehr_text(NEW.data,'$.mergedInto') END
  ]) k WHERE k IS NOT NULL ORDER BY k LOOP
    INSERT INTO sequences(name,value) VALUES (target,1)
      ON CONFLICT(name) DO UPDATE SET value=sequences.value+1;
  END LOOP;
  RETURN NULL;
END $$;

-- VOLATILE is intentional. After waiting for another opener or log writer,
-- read the committed row in a fresh statement, never the pre-lock snapshot.
CREATE OR REPLACE FUNCTION ehr_stage_opening(
  account text, patient text, hospital text, label text, token text, touched bigint,
  opening boolean, delivery boolean, prior_id bigint, repeated boolean, fixed boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  n int := 0; last_tick bigint; previous text; ids bigint[];
BEGIN
  IF opening THEN
    PERFORM pg_advisory_xact_lock(hashtext(account),hashtext(patient));
    UPDATE sessions SET last_seen=greatest(last_seen,touched) WHERE token_hash=token AND user_id=account;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF prior_id IS DISTINCT FROM (SELECT id FROM chart_access WHERE patient_id=patient
        AND ehr_text(data,'$.userId')=account AND ehr_text(data,'$.action')='chart.opened' ORDER BY id DESC LIMIT 1)
      THEN RETURN NULL; END IF;
    IF hospital IS NOT NULL THEN
      INSERT INTO recent_charts(user_id,hospital_id,patient_ids) VALUES(account,hospital,ARRAY[patient])
        ON CONFLICT(user_id,hospital_id) DO UPDATE SET patient_ids =
          (array_prepend(patient,array_remove(recent_charts.patient_ids,patient)))[1:100];
    END IF;
    IF NOT repeated THEN n := 1; END IF;
  END IF;
  IF delivery THEN
    PERFORM pg_advisory_xact_lock(hashtext(current_schema()),hashtext('delivery:' || label));
    IF NOT EXISTS (SELECT 1 FROM chart_access WHERE patient_id=patient
        AND ehr_text(data,'$.action')='record.workspace' AND ehr_text(data,'$.after.sessionId')=label)
      THEN n := n+1; END IF;
  END IF;
  IF n=0 THEN RETURN '{}'::jsonb; END IF;
  IF fixed THEN
    INSERT INTO sequences(name,value) VALUES ('clock',n)
      ON CONFLICT(name) DO UPDATE SET value=sequences.value+excluded.value RETURNING value INTO last_tick;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(current_schema()),hashtext('chart_access'));
  SELECT coalesce((SELECT hash FROM chart_access ORDER BY id DESC LIMIT 1),
    (SELECT hash FROM log_anchors WHERE tbl='chart_access')) INTO previous;
  SELECT ARRAY(SELECT nextval(pg_get_serial_sequence('chart_access','id')) FROM generate_series(1,n)) INTO ids;
  RETURN jsonb_build_object('previous',previous,'ids',ids,'tick',last_tick);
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

-- Use the same word boundaries as the record search, including punctuation
-- inside a PDF result or a keyword. Binary content lives in attachment_files.
CREATE OR REPLACE FUNCTION ehr_attachment_vector(doc text) RETURNS tsvector
LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT to_tsvector('simple', regexp_replace(regexp_replace(normalize(
    coalesce(doc::jsonb->>'title','') || ' ' || coalesce(doc::jsonb->>'category','') || ' ' ||
    coalesce(doc::jsonb->>'keywords','') || ' ' || coalesce(doc::jsonb#>>'{extracted,text}',''), NFD)
    COLLATE "pg_c_utf8", U&'[\0300-\036f]', '', 'g'), '[^[:alnum:]]+', ' ', 'g'))
$$;
