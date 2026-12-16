# EHIS storage and capacity

The design target is 5,000 working staff, one million patients, 1–100 visits per patient and hundreds of chart accesses per patient. EHIS is a teaching prototype. The tests below exercise specific workflows with fictional records. Simultaneous clinical activity by 5,000 staff remains unverified.

## Diagnosing a slow staff page

Record a reload in the browser's Performance panel. The Timings track includes these marks without user or patient details.

| Mark | Meaning |
| --- | --- |
| `ehis-session-request` | The browser starts checking the session while it loads the application. |
| `ehis-modules-ready` | The application can start. Check script downloads and main-thread work before this mark. |
| `ehis-session-ready` | The application has read the session response. The Network panel shows how much of the request overlapped script loading. |
| `ehis-workspace-received` | A returning user’s workspace has arrived and the browser has parsed it. Check the workspace request against server timings. |
| `ehis-screen-ready` | The application has built the sign-in form or the signed-in view. Check the next paint for the visible result. |

Compare first visits with reloads separately. A slow-request alert measures server handling only. Keep network captures local because they can contain session credentials and chart contents.

## Storage and indexes

Use one workspace per institution. A patient, visit, result or access adds rows in shared tables. The number of databases, schemas and tables stays fixed as the patient population grows. PostgreSQL manages physical files, including table segments and the write-ahead log. Use the npm test runners so generated work is removed with its disposable database or test site.

Keep visits, notes, results, imaging reports and access events separate. A single patient document would require rewriting unrelated history on each addition. Combining clinical and security logs would also mix permissions, integrity chains and retention policies.

The primary keys on `audit`, `chart_access`, `security_events` and `sync_events` already define their signed order. Startup removes four legacy unique indexes on `rowid` in the current schema. Backups preserve the identity values and use the signed order for these tables. Other unique row IDs still serve ordered reads, keyset paging or restore. Partial indexes on open work and inpatient stays, patient lookups and a full-text index on current attachment metadata add storage and write costs. The total index count can rise. Plan index builds and constraint changes in a maintenance window before starting workers against a large installation.

At 200 openings per patient the access log alone has 200 million events. Assuming 512 bytes per event including indexes, that would take about 95 GiB before backups and replication. Measure real row and index sizes on representative fictional data. Estimate visits, results, notes, revisions, attachments and exchange copies independently.

## Request paths

* Exact registration ID and whole personal code lookups use indexes. Directory entries contain identifiers, names and initials. Clinical matches are checked against the viewer's permissions.
* With over 100 stored registrations the browser loads seeded cases, recent registrations and openings, assignments, active or planned visits and selected open work. This includes pending transport, draft documents, notes awaiting signature, unacknowledged referral replies and local discharges awaiting a signed summary. The discharge list keeps dates and identifiers for older stays while the narratives remain deferred. Chart access checks still apply.
* All patients can page through directory matches without adding their histories to the workspace. Select a field for indexed partial names, complete birth dates or exact visit numbers. A registration number or personal code also works under All fields. Opening a match rechecks chart access. Filters that depend on clinical data still load the requested records. Empty searches and local pickers see the loaded set, so a historical list can be incomplete.
* Booking and service entry check hospital-wide volume limits across patient batches. Ordinary visit checks use an encounter start index. Bed-day checks use inpatient stays. Other limits and custom service mappings can require a full scan during the write transaction.
* My unit uses a ward cursor on inpatient units in a paged directory. Bed occupancy and emergency workflows retain their own census. The clinician chart opens with recent entries. Documentation pages through 25 visible notes in clinical time order with a stable row identity for ties. Searches, visit and type filters and charts with addenda load the authorized history to keep matches and linked entries together.
* PostgreSQL reduces older notes, closed visits and released imaging reports to the metadata needed for visibility, care relationships, links and ordering. The summary query selects recent lab panels and keeps critical findings, the kidney trend, blood group information and key comparisons. The lab calculation uses collection times and the clinical clock. A request to expand labs and visits still leaves older narrative bodies in PostgreSQL. Large worklists, clinical exceptions, ordering the history in SQL and transferring permission metadata still have costs that grow with history size.
* The HTTP listener dispatches requests to isolated clinical workers. Routine chart reads and openings fetch input rows asynchronously, assemble a chart without database calls and read current permissions, care history, access decisions and staff profiles together. An opening records the user's navigation, session activity, intentional opening and first delivery in one transaction on a pooled connection. The database worker signs each distinct entry in Node, verifies the session, access time and revision after waiting for locks, then commits and updates the external checkpoint. The signing key stays outside PostgreSQL. If another edit wins, the opening rolls back and rechecks the chart inside the transaction path.
* Each worker caches raw inputs separately for each set of expanded sections, up to 128 entries and an estimated 32 MiB. It shares concurrent reads of the same inputs. Visibility decisions, personalized results and permissions stay outside that cache. The existing sequence table holds a revision per changed patient and a shared revision for configuration, calendars and teams. A move invalidates both owners. Note inserts use the patient's latest note identity. Restore advances both shared revisions. The workspace revision remains separate for lists and full workspace responses.
* Chart rules that need to create work, including some medication reviews, restart in a pinned transaction. Pinned writes, legacy reads and maintenance can still block a clinical worker. The HTTP listener stays asynchronous. With at least two connections per worker, lock acquisition for ordinary writes reserves a client asynchronously. With one connection the worker retries short lock attempts.
* Standalone notes, addenda, routine laboratory orders, observations, home medication changes and draft discharge documents use the shared gate and serialize on the same patient. The server verifies the owner of ID-based edits after locking and checks the revision again before using prepared input. Other writes, including transfers and signed discharge changes, retain exclusive coordination. ID allocation, the fixed simulation clock, shared workspace invalidation and signed appends can still serialize unrelated requests.
* The operations status response exposes per-worker averages in `requests.groups[].perRequest`. Prometheus metrics at `/api/ehr/metrics` include `ehr_request_*` totals by method and route template. Inspect database calls, asynchronous calls, pool wait, SQL, locks, chart assembly, serialization, response bytes and chart input cache hits and misses. Timings overlap. For example, lock wait includes SQL time. Route labels exclude query strings and record IDs. For chart openings, call counts include the individual database worker round trips for staging, inserting signed events, committing and checkpointing. A round trip may contain several SQL statements. The opening lock timer covers the entire staging query.
* Report totals, distinct patients and Tallinn time buckets are computed in PostgreSQL. Clinical reports page through inpatient candidates. Full-text search checks care relationships for matching patients in batches. Broad searches can still hold many candidate IDs. Unfiltered exports, administrative resets and cohort searches may visit the entire population in batches. Full backups intentionally include all rows.

## Repeat the checks

Use PostgreSQL 17 and several GiB of free space. The script checks the disposable database name. It suspends user triggers for bulk fixture inserts and restores them in the same transaction before clients connect. Import throughput and the change history of bulk rows are outside this test.

Run `npm run test:fast -- scripts/ehr-directory-scale.test.mjs` for one API worker, 5,000 signed-in users, one million stored patients, 1,001,980 visits and eight concurrent request loops. Twenty charts have 100 visits, 200 notes, 100 lab results and 100 imaging reports each.

For the sustained test in PowerShell, run

```powershell
$env:EHR_SUSTAINED = '1'
try {
    npm run test:fast -- scripts/ehr-directory-scale.test.mjs
} finally {
    Remove-Item Env:EHR_SUSTAINED
}
```

This mode loads 10,001,800 visits, 104,000 notes, 102,000 lab results and 102,000 imaging reports. The timed charts have ten visits and eight of each history type before new saves. Four local API workers share PostgreSQL. The test signs in 5,000 simulated doctors in groups of 16 with a raised loopback rate limit. Sixteen concurrent request loops rotate workers and run for at least two minutes and until each user has searched by exact ID, opened a chart and checked their session. Half the loops save notes. Selected saves are checked again on a different worker. Setup, a restricted chart check, a 100-visit chart and 200 distinct openings on a single chart are outside the timed mix. The test checks the access, audit and security log chains.

## Local measurements on 15 December 2026

On Windows with PostgreSQL 17, the sustained run completed 18,409 timed requests in 133.655 seconds (137.7 requests/s). All response assertions passed. The first workspace delivered 99 records in 875 ms. All 200 distinct openings were recorded and the three checked log chains verified.

| Operation | Requests | Median | p95 | p99 | Earlier run p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Exact patient ID | 5,303 | 83 ms | 254 ms | 350 ms | 605 ms |
| Chart open with access check | 5,303 | 118 ms | 303 ms | 408 ms | 729 ms |
| Note creation | 2,500 | 107 ms | 295 ms | 380 ms | 688 ms |
| Session status | 5,303 | 77 ms | 225 ms | 323 ms | 517 ms |

The earlier run preceded batching of chart reads. It completed 17,500 requests in 286.098 seconds (61.2 requests/s). Both runs used the same fixture size and concurrency. The minimum run duration allowed some loops to repeat in the faster run. Host load varied and work on other routes continued between runs, so these observations cannot isolate the effect of any single change. Search exceeded the separate mixed workload's 250 ms p95 target by 4 ms.

On the large fixture, PostgreSQL planned index scans for exact patient ID, patient visits, notes, lab results and imaging reports, and a backward index-only scan for the most recent access by patient. Query plans can change as record distributions change.

The separate `tests/ehr-reports.test.mjs` volume check used 10,000 patients, 20,000 encounters and 100,000 notes. The ten-parameter evaluations took 3.18 seconds for a day, 4.09 seconds for a month and 13.33 seconds for a year. Full-text search returned 5,420 matches in 2.61 seconds. The aggregate clinical report took 417 ms. These timings are for a single requester.

## Repeatable hospital benchmark

Run `npm run test:capacity` for a disposable smoke test on PostgreSQL 17. The runner creates a fresh database, checks its name, creates a temporary application directory and removes both after the test. The developer workspace stays separate. All generated patients, staff, tests and log events are fictional.

Use PowerShell to select a longer profile. For a strict run also set `EHR_ENFORCE_LATENCY=1` in the environment. Every run checks responses, error counts, deadlocks, operation coverage and three signed log chains. The default reports misses without failing on elapsed time. Strict mode fails when a measured p95 meets or exceeds its target.

```powershell
$env:EHR_CAPACITY = 'directory'
try {
    npm run test:capacity
} finally {
    Remove-Item Env:EHR_CAPACITY
}
```

| Profile | Base patients | Staff | Workers | Client loops | Seconds per stage | Average pause | Prior openings |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: |
| `smoke` | 1,000 | 100 | 2 | 4, 8 | 5 | 20 ms | 1,000 |
| `clinic` | 20,000 | 5,000 | 4 | 16, 32, 64 | 20 | 300 ms | 10,000 |
| `rehearsal` | 1,000 | 100 | 2 | 4, 8 | 10 | 150 ms | 200,000 |
| `directory` | 1,000,000 | 5,000 | 4 | 16, 32, 64, 128, 256 | 60 | 300 ms | 100,000 |
| `hospital` | 1,000,000 | 5,000 | 4 | 16, 32, 64, 128, 256 | 120 | 1 s | 200,000,000 |

Each profile adds one extra seven-digit registration per staff account so routine orders can be placed on distinct cases. The directory profile starts with 10,001,800 visits, 104,000 notes, 102,000 lab panels and 102,000 imaging reports. The hospital profile expands the same history to 30 million visits, 50 million notes, 100 million lab results and five million imaging reports. Bulk fixture inserts skip application triggers inside setup transactions. Access history uses the application signing function. Very large imports and verification may take many hours.

The storage checks require 1, 4, 14, 20 and 360 GiB free respectively on a local PostgreSQL volume. The largest profile also rechecks free space between batches. These thresholds allow for indexes, write-ahead logging and temporary files. Actual needs vary with the text, configuration, tablespaces and workload. Use a dedicated test host for the largest profile and monitor all volumes there.

The benchmark runs isolated HTTP processes and applies the same least-busy dispatcher in the driver. This measures the selection policy and excludes the production listener thread messaging overhead. Five of every ten accounts are doctors, three are nurses, one is a laboratory user and one is an administrator. Doctors and nurses search and open charts and write notes. Doctors place routine lab orders. Nurses read a page of a 40-patient ward, laboratory users review the chart of an ordered test and administrators browse the access log. Users check their sessions. Each loop includes short deterministic pauses, so the instantaneous requests in flight can be lower than the configured number of loops. The pauses deliberately compress clinical thinking time. The lab and administrator flows cover reads only. Sign-in and a short series of field searches and note page probes precede the timed stages.

JSON reports include successful request counts, errors, median, p95 and p99 end-to-end times, peak requests in flight, worker utilization and sampled peak resident memory, host CPU, database size and growth, cluster-wide WAL movement, deadlocks and samples of PostgreSQL lock waits. Database call times include the JavaScript worker and queueing. Asynchronous times can overlap. They cannot be treated as database execution time. A sample every 250 ms can miss short waits. Worker memory sums per-process peaks and excludes PostgreSQL and the load driver.

### Bounded API reads

* `GET /api/ehr/patients?field=name&q=fragment` accepts a literal name fragment of three or more characters. The GIN index finds candidate triples and the query confirms the substring. Use `field=dob` for a complete date or `field=encounter` for an exact visit ID. The latter two recheck chart permissions. Whole personal codes use the existing indexed `q` lookup. The broad multi-field and wildcard search remains available.
* `GET /api/ehr/wards/4b/patients?limit=20` checks the ward and each chart. Continue with the returned `nextAfter` as `after`. The response contains identifiers, names, initials and bed numbers.
* `GET /api/ehr/patients/ID/notes?limit=20` returns the latest visible notes in reverse insertion order. Pass `nextBefore` as `before` to read earlier entries. Both endpoints accept 1 through 100 rows per page. Large patient lists use the dedicated search fields and ward cursor where applicable. Unfiltered Documentation uses `order=event` for authorized bodies and adds `view=references` if it already holds all the narratives.
* Send `X-EHR-Chart-Sections: summary` with a workspace or chart request to defer older entries. Initial limits are 12 notes, 10 closed visits, 25 released lab results and 12 released imaging reports. Drafts, pending signatures, open visits, critical results, blood group, creatinine and recent values for key tests can add entries. Each chart's `deferredHistory` identifies omitted sections and reports total counts. Request a comma-separated selection from `notes,labs,imaging,visits` on `GET /api/ehr/patients/ID/chart` to replace the chart with those sections expanded. Include previously expanded sections to keep them. Omit the header for the complete authorized chart.
* `X-EHR-Chart-Only: 1` on a routine `POST /api/ehr/orders` returns the updated chart and the patient's orders. The staff client uses this shortcut for routine orders on the selected chart. Same-sample requests keep the workflow update. The existing note and chart opening shortcuts remain available.

### Signed history and retention

Each page delivered to an account still records first delivery for every patient in the session. A ward page allocates IDs and inserts its signed entries together under the same chain lock. Verification traverses 1,000 rows per query with a consistent database snapshot. Complete verification still takes time proportional to the number of events.

The smoke, clinic, rehearsal and directory tests compare the existing access log to a transaction-local copy split into four ID ranges. The comparison uses a patient history lookup and a latest-ID lookup. The temporary partitions are rolled back. ID ranges follow insertion order. Retention dates can differ from insertion order. Keep the existing sealed anchor and retention checks. A production partition change would need a verified retained boundary, signed backup and restore, and a test of concurrent appends across a boundary.

### Hospital measurements on 15 December 2026

On the eight-logical-CPU Windows development machine, the directory workload used four EHIS server processes and 5,000 signed-in accounts. It rotated through 4,655 accounts during the five timed stages. The following p95 values are milliseconds for successful responses. Failures are counted separately.

| Client loops | Successful requests | Failed | Successes/s | ID search | Chart open | Note save | Ward page | Session | Order | Worker MiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Target | | | | <150 | <300 | <300 | <300 | <100 | <500 | |
| 16 | 2,323 | 0 | 37.7 | 323 | 494 | 458 | 505 | 395 | 793 | 672 |
| 32 | 2,440 | 0 | 39.4 | 1,156 | 1,276 | 1,428 | 1,547 | 1,274 | 1,778 | 768 |
| 64 | 3,337 | 0 | 51.6 | 2,697 | 2,847 | 3,653 | 2,691 | 2,813 | 6,190 | 839 |
| 128 | 2,395 | 2 | 37.1 | 7,368 | 8,113 | 10,477 | 7,940 | 8,036 | 11,234 | 857 |
| 256 | 3,298 | 10 | 45.8 | 12,775 | 15,244 | 18,622 | 11,472 | 10,571 | 24,849 | 880 |

Each stage drew signed-in accounts from a rotating list. With 300 ms average pauses and time to finish outstanding workflows, the five stages took 325 seconds. The 12 failures were HTTP 503 responses on writes. No deadlocks were reported. The server averaged about 35 to 37 database calls per successful request across these stages. The first stage alone missed every latency target. No safe production concurrency limit can be inferred from this run.

The preflight for these stages read five pages of a 200-note chart and issued five of each field lookup. The short single-client checks establish coverage. They do not measure simultaneous field search load.

These runs reused a disposable fixture across experiments. Previous notes and access events remained, sessions were recreated and fresh registrations were used for each order series. Repeated chart openings can coalesce. The first trial used a test HTTP server with a shorter idle timeout and experimental asynchronous session reads. That trial had 173 failures across its probes and five stages. In a separate four-round comparison at 32 clients, asynchronous session reads had p95s of 857 and 979 ms. The two intervening synchronous rounds measured 477 and 286 ms. The benchmark now uses the normal EHIS HTTP server and a single session query including leadership. Host utilization varied, so the comparison does not isolate a causal speedup. One Windows checkpoint replacement failed during sign-in. Every final head matched its latest signed row. The three chains verified. The retry window for a transient Windows replacement lock was subsequently extended.

### Storage findings

The local sample occupied 70,729,728 bytes for 102,072 access rows and indexes, about 693 bytes per opening. Extrapolating the measured ratios from the synthetic tables gives roughly 129 GiB for 200 million events and about 195 GiB for the target visits, notes, results, imaging reports and accesses together. Additional directory indexes, WAL, temporary space, backups, larger narratives and binary attachments increase that requirement. The volume had about 132 GiB free during the preflight. The hospital profile stopped before bulk loading. The rehearsal profile exercised the same expansion and signing code at one-thousandth of the target population.

The rehearsal on this machine loaded 1,000 historical patients, 100 additional order cases, 30,000 visits, 50,000 notes, 100,000 lab results, 5,000 imaging reports and 200,000 prior access events. Both small stages met the six latency targets. All 200,648 final access entries verified. The unpartitioned and partitioned history queries each touched 53 buffer blocks for a patient with hundreds of openings.

With about 120,000 access events the unpartitioned patient lookup used a single index scan. The range-partitioned copy needed an append across partitions. The recent-ID query could prune to one partition. Retain the single shared table for now. Compare a larger history and actual retention windows on adequately sized storage before changing the layout.

### Follow-up on queued writes

At this stage ordinary notes serialized on the same patient and other clinical changes retained their exclusive gate. The revised writer waited up to 125 ms per clinical lock attempt instead of 25 ms. This gives PostgreSQL longer to serve an existing waiter before the JavaScript worker has to schedule a retry. The overall retry budget remains ten seconds. Access-log operations and background probes keep their shorter wait.

The 128- and 256-client stages were repeated after that change and the Windows retry change. The existing disposable database held additional work from the first runs. All 9,689 timed requests and 25 preflight requests succeeded. Each checkpoint file entry matched the latest row. Verification covered 153,235 access entries, 20,512 security events and 4,671 audit entries. The database reported zero deadlocks.

| Clients | Requests | Successes/s | ID search p95 | Chart open p95 | Note save p95 | Ward page p95 | Session p95 | Order p95 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 128 | 4,720 | 74.1 | 3,917 ms | 4,039 ms | 4,234 ms | 4,310 ms | 3,964 ms | 3,903 ms |
| 256 | 4,969 | 73.6 | 6,836 ms | 8,741 ms | 6,998 ms | 7,156 ms | 6,923 ms | 7,347 ms |

Throughput was similar at both loads while latency grew. The workers still made about 35 database calls per successful request.

### After batching and asynchronous chart reads, 16 December 2026

The directory profile ran again with a fresh disposable database, 1,000,000 historical registrations, 10,001,800 visits, 104,000 notes, 102,000 lab results, 102,000 imaging reports and 100,000 prior access events. Four workers served 5,000 signed-in accounts. The table shows timed requests and p95 milliseconds. Each stage ran for 60 seconds plus outstanding requests.

| Clients | Requests | Requests/s | DB calls/request | ID search | Chart open | Note save | Ward page | Session | Order |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 16 | 2,617 | 42.7 | 17.2 | 64 | 303 | 279 | 287 | 123 | 247 |
| 32 | 5,117 | 83.2 | 17.3 | 188 | 371 | 361 | 332 | 205 | 307 |
| 64 | 6,097 | 98.1 | 17.5 | 847 | 1,555 | 1,424 | 1,155 | 925 | 1,491 |
| 128 | 7,204 | 113.7 | 14.9 | 1,979 | 3,067 | 3,017 | 2,186 | 2,045 | 3,011 |
| 256 | 7,686 | 115.8 | 14.5 | 4,024 | 6,111 | 6,400 | 4,008 | 4,077 | 6,121 |

All 28,721 timed requests and 25 probes succeeded. PostgreSQL reported zero deadlocks. Signed logs and checkpoints verified, including 130,722 access events. Database calls fell by about 59% at 256 clients relative to the preceding high-load run. The host was shared and the earlier run reused its fixture, so the timings are observations from separate runs. Every stage missed at least one latency target. The workload mixes operations and pauses between requests. It does not demonstrate 5,000 simultaneous active users or the storage and service cost of 200 million access events.

### Incremental charts and least-busy dispatch, 16 December 2026

The clinic profile used 20,000 historical patients, 5,000 order cases, 201,800 historical visits, 36,000 notes, 34,000 lab results and 34,000 imaging reports. A chart with 100 visits and 200 notes used 59,701 bytes on opening and 329,334 bytes expanded, an 81.9% reduction for the serialized record and results. These sizes exclude the rest of the response.

The 5,000 signed-in accounts supplied a rotating pool of users. All 6,122 timed requests and 25 probes succeeded. PostgreSQL reported zero deadlocks. Signed logs and checkpoints verified, including 18,977 access events. Times below are p95 milliseconds.

| Clients | Distinct users | Requests | Requests/s | ID search | Chart open | Note save | Ward page | Session | Order | Worker utilization |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 16 | 280 | 838 | 39.4 | 577 | 880 | 378 | 411 | 90 | 339 | 38-42% |
| 32 | 545 | 1,614 | 74.8 | 742 | 559 | 454 | 378 | 196 | 726 | 53-56% |
| 64 | 1,244 | 3,670 | 168.4 | 148 | 202 | 203 | 187 | 98 | 204 | 75-78% |

Only the last stage met all six targets. The short stages on a shared host do not establish sustainable throughput. At 64 clients the average was 15.6 database calls per request, including 4 for patient search, 35.4 for chart opening, 28.6 for note creation and 34.2 for orders. Chart opening averaged 11.4 ms waiting for a write reservation. Access requests to distinct charts saw no cache hits.

A subsequent smoke run after moving clock and field lookups to asynchronous reads passed all six latency targets at four and eight clients. All 920 timed requests and 25 probes succeeded. These smaller fixtures cannot establish performance at one million patients or 5,000 active users.

### Patient revisions and asynchronous openings

Use the `clinic` profile for a four-worker comparison with the preceding 5,000-account run. For a shorter check, use `smoke`. The two-worker regression in `tests/ehr-patient-pages.test.mjs` also checks the following conditions.

* Opening a routine chart uses only asynchronous database calls and stays within ten calls. A change while the opening is queued invalidates the response. A different patient's update leaves cached inputs intact.
* Two users editing the same home medication or draft discharge document get one successful save and one version conflict even while another patient's lock is held.
* Of 45 released fictional lab panels, the summary query returns 27 rows including one older critical panel and one key comparison. Expanding the section returns all 45. Older visit narratives and notes stay out of query results until requested.

The 16 December follow-up ran the same clinic profile with 5,000 signed-in accounts, four workers and 20-second stages. All 5,566 timed requests and 25 probes succeeded. PostgreSQL reported zero deadlocks. Signed logs and checkpoints verified, including 18,697 access rows. The p95 columns are milliseconds.

| Clients | Distinct users | Requests | Requests/s | DB calls/request | Chart open p95 | Previous open p95 | Search p95 | Ward p95 | Note p95 | Session p95 | Order p95 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 16 | 299 | 884 | 41.0 | 9.4 | 479 | 880 | 113 | 220 | 173 | 44 | 257 |
| 32 | 518 | 1,514 | 70.0 | 9.5 | 650 | 559 | 303 | 1,183 | 390 | 197 | 538 |
| 64 | 1,077 | 3,168 | 146.4 | 9.5 | 429 | 202 | 358 | 857 | 428 | 233 | 389 |

All 1,212 chart openings averaged ten calls, all asynchronous. At 64 clients the previous mean was 35.4. The overall average fell from 15.6 to 9.5. Chart open p95 exceeded the 300 ms target at every stage. At 64 clients throughput fell from 168.4 to 146.4 requests/s and worker utilization was 68-71%. Host load and user mix varied, and the short runs cannot separate the effects of scheduling, caching and query changes. The test did not demonstrate a consistent latency improvement.

At 64 clients the opening profile attributed an average 111.3 ms to waiting for database calls, including 36.7 ms in driver queries and 0.8 ms waiting for pool connections. This also includes dispatch, data transfer and waiting for the clinical worker to process replies. Synchronous work remains significant on other paths. Note creation used 27 calls, including four asynchronous calls. Orders used 29, including four asynchronous calls. Further profiling should isolate these waits under sustained load on a dedicated host.

### Concurrent clinical edits

Home medicine edits, stops, holds, resumes and confirmations require the displayed item's positive integer `expectedVersion`. Existing rows start at version 1. Changes and reversals advance the revision. Hospital prescription replacements use a new prescription ID and retain the old record. An edit targeting the old ID receives a conflict. For a hospital prescription PUT, send the displayed `expectedStatus` and `expectedHoldCount` (the length of `holds`, default 0). A pause or a completed pause and resume invalidates a stale edit even when the prescription ID stays the same. Draft discharge documents use the version the editor opened. Different sections can be combined after review, and overlapping edits require an explicit choice. A changed version during review causes another conflict. A signed document cannot be returned to draft through this flow.

### Reusing conflict review

For versioned edits, check access before returning a 409 with `code: 'version_conflict'` and an authorized `current` record. Compare the expected revision inside the write transaction. The common `saveChange` handler keeps the form open and shows a read-only comparison of submitted fields shared with the current record when there is no specialized handler. It never resubmits automatically.

Use `versionedEditor` from `ehr/conflict-review.js` for editable records, as in diagnoses and discharge documents. Bind one editor to each form when it opens. Supply the original record, a comparison panel, translated field labels, a function to read the form, a projection of the saved record onto those fields and a writer for accepted changes. Check `canApply` for closed or signed states. Block saves while `editor.pending`, send `editor.current.version` and pass `editor.review` as `onConflict`. Workspace refreshes must preserve the editor's baseline.

Review keeps local-only edits, incorporates separate saved changes and requires a choice for each overlap. Lists are compared as a unit unless projected into separate fields. Applying updates only the form. A subsequent save rechecks permissions, workflow rules and the revision. Notes, medicines and oncology pathway steps use the same `showConflictReview` panel with workflow-specific controls. Medication changes require manual reconciliation. Never replay a clinical command from the comparison.

Run `npm run test:fast -- tests/ehr-patient-pages.test.mjs tests/ehr-conflict-review.test.mjs` to exercise two API instances and the comparison rules. Run `npm run test:browser:ehr:concurrent-edits` and `npm run test:browser:ehr:note-composer` for Edge checks. Unsaved changes generally remain in the open form. Only workflows with separate draft storage can recover work after closing or reloading a page.

## Capacity limits

The sustained test checks correctness and reports latency. It does not enforce latency thresholds. Compare with the separate `npm run ops:mixed` targets cautiously because that test uses different data, concurrency and backup traffic.

Before sizing a deployment, measure larger active censuses, broad name and accession searches, concurrent sign-ins, lab releases, imaging, background work, backups and recovery. The current worklist can grow with the number of open cases. A broad cohort report can still scan substantial history. Test realistic pauses between user actions and measure memory, disk, lock waits and log growth at higher concurrency. A 200-million-event access history and 5,000 simultaneous requests remain untested.
