# EHIS — Estonian Health Information System

EHIS is an electronic health record prototype for clinical teaching and workflow demonstrations, with English and Estonian interfaces. It covers patient charts, documentation, medications, laboratory and imaging workflows, nursing care, scheduling, emergency care, operating rooms, intensive care, administration and a patient portal.

**Use fictional data only in every environment**, including `preproduction` and `production`. All patients, staff and organizations are fictional. Do not import real records, even with identifiers replaced.

EHIS is being prepared for possible future clinical use. Before any real patient information is processed, the proposed deployment must undergo an independent third-party security review and receive written approval from the responsible legal departments. The [security policy](docs/security.md#1-policy) describes how to record that decision. Selecting a deployment mode or passing release checks grants no such approval.

The independent review must confirm [single-hospital compromise containment](docs/security.md#single-hospital-compromise-containment). If one hospital loses control of its systems, other hospitals must retain control of their infrastructure, preserve their own records and continue local care. This requirement awaits independent verification.

Repository: [Meditsiin/EHIS](https://github.com/Meditsiin/EHIS).

## Run locally

Install Node.js **22.13 or newer** and PostgreSQL 17. Put the PostgreSQL bin directory on PATH or set `PG_BIN` to its absolute path. Alternatively set `EHR_POSTGRES_URL` to a dedicated PostgreSQL database and skip the local PostgreSQL start command. The [Render setup](THIRD_PARTY_DATA.md#render) provisions a database automatically.

```sh
git clone https://github.com/Meditsiin/EHIS.git
cd EHIS
npm ci
npm run postgres:start
npm run dev
```

EHIS uses PostgreSQL only. Before upgrading an existing PostgreSQL installation, stop writers and preserve an offline copy of the database, keys and archives. Keep the same database connection and `EHR_DB_PATH` when restarting. See the [backup and rollback instructions](docs/security.md#3-change-release-and-incident-management).

The local helper creates a loopback-only server on port 54840 with private configuration under `.local-data/`. After initial setup, `npm run dev` can restart this cluster on loopback if its port refuses connections. It leaves an explicit `EHR_POSTGRES_URL` alone. Use `npm run postgres:stop` to stop it. On Windows x64 the helper also accepts the binaries installed by `npm install --ignore-scripts --prefix .tools/pg @embedded-postgres/windows-x64@17.12.0-beta.19`.

Open **http://127.0.0.1:4173/**. The same server provides the frontend and `/api/ehr/` API. On Windows, `./Start-Local.ps1` also starts the local server. Press Ctrl+C to stop it.

The patient portal is at **http://127.0.0.1:4173/portal/**. Clinical dates use **Europe/Tallinn**. Administrators can choose live time or a fixed demonstration clock in the application settings.

The server uses `pg` for PostgreSQL connections. The optional `@anthropic-ai/sdk` loads only for the Anthropic API. The OpenAI API uses HTTPS. Local data is created under `.local-data/`, which is excluded from Git and static file serving. Configuration and operational commands are described in the [technical guide](docs/tehniline-kirjeldus.md).

## Testing a larger synthetic workload

PostgreSQL stores clinical data, sessions, permissions, search indexes, operational state and logs. All workers use the same schema and signing keys. The application creates schemas, tables, functions and triggers on startup. The Node test suite creates and drops a disposable database. Use `EHR_TEST_POSTGRES_URL` for a separate test server with database creation privileges.

```sh
npm run start:cluster        # Four Node processes sharing PostgreSQL
npm run test:browser:scale   # Check the cluster, paging and access prompt in Edge
npm run test:capacity        # Disposable hospital workload with latency and database profiling
npm run ops:mixed            # Two minutes, 2,000 staff sessions, 3,000 generated patients
npm run test:fast -- scripts/ehr-directory-scale.test.mjs  # Disposable million-patient directory
```

Set `EHR_CAPACITY=directory` before `npm run test:capacity` to exercise 16 through 256 client loops on a million-patient directory. See [the benchmark profiles and storage requirements](docs/storage-capacity.md#repeatable-hospital-benchmark) before using a larger fixture.

Set `EHR_SUSTAINED=1` for the four-worker directory test with 5,000 authenticated users, 16 concurrent request loops and over ten million visits. See [storage and capacity](docs/storage-capacity.md) for the results and limits.

The clustered server uses one HTTP listener and `EHR_INSTANCES` clinical worker threads (2–16, default 4). It sends each API request to a worker with the fewest outstanding requests and rotates ties. Local development defaults to one clinical worker. `EHR_POOL_SIZE` caps PostgreSQL connections per worker (default 4). Allow room for all pools and administrative connections. The cluster divides the per-address request budget across workers. Only the first worker schedules jobs. Run behind a supervisor that restarts the group if a worker fails. Use a single instance for maintenance, restore and configuration changes.

The mixed test creates a private PostgreSQL schema. It uses simulated ID-card sign-in, a raised loopback request budget and 32 concurrent client loops. It uses a fixed clinical clock and measures API response time including JSON transfer and parsing. Login setup is outside the timing window. It runs chart access plus retrieval, patient ID searches, note creation and session checks while an online backup runs. The test exits unsuccessfully if the p95 reaches 500 ms for opens, 250 ms for searches or 1,000 ms for saves. Adjust the test with `--users`, `--patients`, `--instances`, `--concurrency` and `--seconds` after `npm run ops:mixed --`. Compare runs on similar hardware with similar host utilization.

### Local synthetic measurements

Two-minute runs on the same development machine used PostgreSQL 17, 2,000 signed-in staff accounts, 3,000 generated patients, 32 concurrent client loops and one online backup. Each run accessed 2,000 distinct patient charts. The two-worker baseline predates the 25 ms lock queue limit. To repeat the workload with two workers use `npm run ops:mixed -- --instances 2`.

| Workers | Host busy | Chart open p95 | Search p95 | Note save p95 | Session check p95 | Backup |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | 52% | 338 ms | 338 ms | 373 ms | 352 ms | 7.8 s |
| 4 | 80% | 236 ms | 219 ms | 276 ms | 241 ms | 9.3 s |

The four-worker run completed 33,619 timed operations. Its longest request took 1.92 seconds. These results cover a fixed clock, ID searches and a particular workload mix. They do not establish capacity for 2,000 simultaneous requests, remote database latency or sustained clinical workloads.

Authenticated clients can use `GET /api/ehr/patients?q=...&limit=25&offset=0` and follow `nextOffset`. The limit is 1–100. For a readable chart, `GET /api/ehr/patients/:id/chart` returns the scoped record and its version. Send the version in `X-EHR-Chart-Version` to skip unchanged content. Chart opening still uses the access log and requires a reason outside the care relationship. Send `X-EHR-Chart-Only: 1` on `POST /api/ehr/patients/:id/access` to receive the chart in the same response. Send `X-EHR-Chart-Only: 1` on a standalone `POST /api/ehr/notes` to receive the updated chart. The clustered server also returns `workspaceTag`. Pass it to `GET /api/ehr/workspace` in `X-EHR-Workspace-Version` when polling. The server checks the current session, role, access expiry and data changes before returning `unchanged`. Referral responses and other workflows return the working set. Above 100 registrations, use directory search and `GET /api/ehr/workspace?patient=ID` to include a historical chart subject to access checks.

## Reference data and Render

The standard local workspace (`npm run dev` or `Start-Local.ps1`) and the hosted demo start with the same 12 fictional cases in **ED patients**. Sign in as Mari Kask or Toomas Lepp. The board lists 11 active visits including an expected ambulance arrival, with one additional patient awaiting a ward bed. Try the overdue filter, review the pending blood count and head CT, or complete a discharge. Reopening the local workspace keeps practice edits. **Reset demo** clears practice edits and restores the cases relative to the demo clock. The Render Blueprint starts a fresh workspace on each restart.

The hosted demo defaults to small teaching samples. On loopback, `npm run dev` and `Start-Local.ps1` use the imported snapshot when present unless you set `EHR_CATALOGUES=sample`. Open **Help → Reference data** to browse the available lists. The [Render Blueprint](render.yaml) supports samples and a password-protected full demo. Full mode loads the catalogues on the server at build time. Signed-in staff search them through the EHIS API, which returns small pages of results. Provider lab mappings and the SNOMED CT subset require separate private files or, for SNOMED CT, an administrator import. Review the [configuration, source terms and deployment instructions](THIRD_PARTY_DATA.md) before enabling it.

## Development and checks

```sh
npm test                     # EHIS unit and API tests
npm run test:fast            # Skip the long-running checks
npm run test:browser:ehr     # Browser smoke test using installed Microsoft Edge
npm run test:exchange        # Hospital isolation, local care, recovery and both Edge checks
npm run ops:rehearse-recovery # Restore and verify a temporary fictional database
npm run build                # Package the frontend and public guides in dist/
npm run build:check          # Verify the packaged files against the source and API
npm run test:release         # Build and run the packaged privacy checks in Edge
```

Browser checks use isolated temporary servers and databases. `npm run test:full` runs the unit and API suite, the release browser checks and the packaged privacy checks. Playwright is a development dependency. The browser scripts use Microsoft Edge.

To serve a build with its matching API, run `node scripts/serve.mjs --dist` from the same checkout. Startup verifies the file hashes in `dist/build.json`. A changed build preserves the previous output under `.local-preview/`. Keep that local copy outside all deployments. Static hosting alone cannot provide the database-backed workflows.

Run `npm run test:release` in a clean checkout to record the commit, build fingerprint, check results and [browser restoration observations](docs/browser-restore.md) in `test-results/release.json`. A missing commit means the results are local development evidence only. The [release checklist](docs/security.md#3-change-release-and-incident-management) lists the separate approvals and exercises.

## Project layout

- `ehr/` — frontend, clinical model, translations and patient portal.
- `server/` — API, PostgreSQL storage, security and operations.
- `scripts/` — local server, build, browser checks and operational tools.
- `tests/` — EHIS unit and API tests.
- `docs/` — user, technical, security and database documentation.
- `artifacts/` — locally generated screenshots and review evidence, excluded from Git.

## Documentation

- [Feature guide](ehr/README.md)
- [User manual (Estonian)](docs/kasutusjuhend.md)
- [Technical guide (Estonian)](docs/tehniline-kirjeldus.md)
- [Database description](docs/ehr-database.md)
- [Security](docs/security.md)
- [Hospital membership](docs/hospital-membership.md) and [incident response exercise](docs/hospital-incident-response.md)
- [Independent recovery runbook](docs/disaster-recovery.md)
- [Privacy inventory and draft impact assessment](docs/privacy-governance.md)
- [Independent assessment brief and legal decision record](docs/external-assessment.md)
- [Interface patterns](ehr/STYLE.md)
- [Release notes](CHANGELOG.md)

## License

Copyright (c) 2026 Descolada

EHIS is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). The [EHIS Professional Services License 1.0](LICENSE-SERVICES.md) grants additional permissions automatically and free of charge.

- Public and private healthcare providers may use EHIS for their own operations. The **fictional data only** policy above still applies.
- Vendors may charge for installation, maintenance, integration, custom development, support, training and consulting. Customers who receive a modified installation also receive its EHIS source code and may switch vendors.
- The additional permissions exclude resale, paid hosted access and mandatory subscriptions to keep using EHIS. They leave existing PolyForm rights intact.

See [Contributing to EHIS](CONTRIBUTING.md) for the terms that apply to contributions.
