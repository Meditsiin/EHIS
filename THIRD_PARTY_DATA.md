# Reference data and the hosted demo

EHIS ships with a small set of teaching examples. Use **Help → Reference data** to see which lists are loaded. The examples include real identifiers for interoperability and simulated products, prices and orders. All patient records must be fictional.

The code licence covers EHIS code. Each publisher retains its rights in the terminology, translations and database extracts. Confirm that your intended use, audience, hosting location and display of individual results are permitted. A public download, a password and an attribution are each insufficient on their own to establish permission.

## Render

Create a [Blueprint](https://render.com/docs/blueprint-spec) from this repository using [render.yaml](render.yaml). It uses a free Node web service and a private PostgreSQL 17 database in Frankfurt. Each startup uses a fresh fictional schema (`EHR_DB_PATH=:memory:`). Changes to demo records disappear from the next session after a server restart. The catalogue snapshot is part of the build and returns on wake-up.

[Free Render Postgres expires after 30 days](https://render.com/docs/free#free-postgres) and each workspace can have one free database. For a longer deployment, use a dedicated existing PostgreSQL database by removing the `databases` block and replacing the `fromDatabase` block under `EHR_POSTGRES_URL` with `sync: false`. Enter the connection string in Render when prompted. Keep real records out of the demo.

Set these values when creating the service.

| Setting | Value |
|---|---|
| `EHR_CATALOGUES` | Choose `sample` for the public teaching version or `full` for authorised use of the imported data. |
| `EHR_DEMO_PASSWORD` | Choose a unique password of at least eight characters for the fictional staff accounts. |
| `EHR_CATALOGUE_PASSWORD` | Optional in a hosted demo with a private staff password. Set a separate password of at least 12 characters to add a site-wide browser prompt in full mode. |

For **full** mode, share the staff password only with approved participants. With `EHR_ENVIRONMENT=demo` and a private `EHR_DEMO_PASSWORD`, visitors can sign in directly to EHIS over HTTPS. Catalogue searches require a signed-in staff session. Patients and signed-out visitors receive no catalogue search results. The full snapshot stays on the server.

If you set `EHR_CATALOGUE_PASSWORD`, the browser first asks for username `demo` and that password. The prompt covers the entire site, including the patient portal, except `/healthz`. To switch an existing shared demo to one sign-in, remove this variable and redeploy after updating the server. Review who can reach the sign-in page and portal before removing the prompt.

### What the browser receives

The reference browser requests list names and source links, then pages of up to 25 rows. Medicine searches return up to 12 product groups per page. The unified order search returns at most 40 entries per page. Pickers request short lists of matches. Existing charts and orders can include the terms and configuration needed to reopen them. Hospital settings and the small teaching lists remain part of the application.

Queries go to `POST /api/ehr/catalogues/search` on this EHIS server. Query text is sent in the request body. Searches use the server's validated snapshot and never contact the publishers. Users can still copy visible results, so publisher terms continue to apply.

### Downloads and refreshes

The server reads the built snapshot from outside `dist/`. Startups, wake-ups, health checks, sign-ins and searches make **zero catalogue requests to publishers**. Opening a source link or an SPC visits the publisher directly.

| Event | Publisher traffic |
|---|---|
| Sample build | None |
| First full build or empty build cache | 100 pinned TEHIK lists, one workbook and three rolling exports. The human ATC export takes two requests. Requests run one at a time, at least one second apart, without automatic retries. |
| Normal full rebuild with a warm cache | None. The importer validates the cached inputs again. |
| Change one TEHIK release | Only the new version is fetched if the other entries are cached. |
| Change `EHR_CATALOGUE_REVISION` to a new value in `render.yaml` and redeploy | Refreshes the unversioned ATC, ELHR and package exports. Pinned sources remain cached. |

Render's [build cache](https://render.com/docs/deploy-nextjs-app#speed-up-builds-with-cache) stores compressed source files under `$XDG_CACHE_HOME/ehis-reference-v1`. Reuse depends on cache availability. Avoid **Clear build cache & deploy** for routine updates. No scheduled refresh runs. Changing modes requires a new build and deploy. An unavailable required source or failed validation stops the build. Check the build log and retry after the source recovers, or select `sample` and redeploy.

### Switching Render to sample mode

Set `EHR_CATALOGUES=sample` and deploy the latest commit. Both `--render-build` and `--render-start` skip the import when the mode is `sample` or unset. No publisher downloads or medicines archive are required. The commands below for a sample-only service also skip Python installation.

| Render setting | Command |
|---|---|
| Build Command | `npm ci --omit=dev && npm run build` |
| Start Command | `node scripts/serve.mjs --dist` |

Switching modes leaves existing caches, private files and saved administration data in place. The optional SNOMED CT subset can still be loaded in either mode.

### Render with a private Ravimiregister archive

If the registry declines requests from Render, use an authorised local export. This option expects `ravimiregister.b64`, a base64-encoded tar.xz containing the two gzip cache entries for revision 1 (human ATC and detailed packages v2). Keep it outside Git. Pin the SHA-256 of the decoded archive. Use the same reference date as the package importer.

On the **web service**, add the file under **Environment → Secret Files**. Keep `EHR_CATALOGUES=full`. Render [mounts secret files at runtime](https://render.com/docs/configure-environment-variables#secret-files). The build prepares the other sources in a private intermediate file without reading the archive or contacting Ravimiregister.

**Build Command**

```sh
npm ci --omit=dev && python3 -m pip install --target .local-data/python openpyxl==3.1.5 && PYTHONPATH="$PWD/.local-data/python" npm run references:refresh -- --render-build && npm run build
```

**Start Command** (replace `ARCHIVE_SHA256` with the 64 hexadecimal digits)

```sh
node scripts/refresh-references.mjs --render-start ARCHIVE_SHA256 && exec node scripts/serve.mjs --dist
```

Startup uses Python 3 and tar with xz support. It verifies the archive, imports both CSVs offline and validates the combined snapshot before serving requests. Expect `Prepared 101 catalogues` at build time and `Validated 102 catalogues` at startup for the current release. To refresh the medicines, replace the secret file and update the digest. To return to direct downloads, restore both commands from `render.yaml` and rebuild.

## Local use

Set `EHR_POSTGRES_URL` to a dedicated PostgreSQL database for local runs and browser checks. The user must be able to create temporary schemas. On loopback, `npm run dev` and `Start-Local.ps1` use the local snapshot under `.local-data/` if present and otherwise start with samples. Neither command downloads data. An explicit `EHR_CATALOGUES=sample` or `EHR_CATALOGUES=full` overrides this choice. Hosted and packaged launches still default to samples. To create or update one, install Python 3 and run the following from the project root.

```sh
python3 -m pip install openpyxl==3.1.5
npm run references:refresh
EHR_CATALOGUES=full npm run dev
```

On Windows use `python -m pip install openpyxl==3.1.5`, then `npm run references:refresh`, then `$env:EHR_CATALOGUES='full'` and `npm run dev` in PowerShell. Use `$env:EHR_CATALOGUES='sample'` to switch back before restarting. The importer accepts a `PYTHON` executable override. Loopback-only local previews can omit the catalogue password. Network deployments in full mode require HTTPS and either the shared demo settings above or the separate catalogue password.

`npm run references:refresh` refreshes the rolling exports and reuses pinned sources. Add `-- --cached` to reuse all cached inputs, as Render does. Add `-- --cached --check` to validate without replacing the snapshot. On success a normal refresh replaces `.local-data/ehis-catalogues.json`. Restart the server and reload open tabs. Use a separate demo database when switching to smaller lists because previously saved orders may refer to absent codes.

## Optional private catalogues

Keep these JSON files in `.local-data/` locally or in the web service’s **Secret Files** on Render. Restart the service after changes. If `EHR_PRIVATE_CATALOGUE_DIR` is set, EHIS reads both files only from that directory. Otherwise `/etc/secrets/` takes priority over `.local-data/`. Missing files are optional. Invalid files stop startup when loaded.

| File | Scope and format | Without the file |
|---|---|---|
| `ehis-lab-tariffs.json` | Full mode only. Run `python scripts/import-lab-tariffs.py path/to/authorised-table.html` with a full local snapshot. The output maps a five-digit tariff to a space-separated list of ELHR or LOINC IDs. | Direct mappings remain. Unmatched tests need coding review before invoicing. |
| `ehis-snomed.json` | Optional in either mode. Supply a JSON array of records with `conceptId` (string), `label`, `et`, `hierarchy` and optional `validFrom` and `validTo`. Use the same values as Administration → Catalogues. | The initial list is empty. Administrators can import an authorised subset in EHIS where editing is enabled. |

The browser bundle excludes both files. Signed-in staff receive the configured SNOMED CT subset in the workspace. Use only a subset approved for that audience. A saved administration catalogue overrides the file, including after a restart. Removing a file leaves saved versions, audit records, reports and backups intact. Previous commits may also contain earlier data. Treat any cleanup of those copies as a separate review.

## Sources and notices

### Hosting review

Before enabling hosted access, record which publisher terms cover each edition, language, audience and deployment region. A private file controls the delivery of the data. A dynamic download still creates a copy and serving search results is a separate use.

- The full build reads 100 pinned TEHIK CodeSystems, ELHR and the TORU workbook. The two medicine exports come from the registry or the runtime archive. The December 2026 TEHIK inputs identify the publisher but contain no top-level licence or copyright fields. Review the underlying classifications individually, including NCSP.
- The [WHO digital ICF agreement](https://icd.who.int/en/docs/ICD11-license.pdf) addresses credit, unchanged content, code, title and URI. The importer retains the [TEHIK foundationURI](https://teabekeskus.tehik.ee/et/terminoloogiastandardid/rfk) where supplied. Of 1,614 active RFK rows examined, 507 lacked it. Confirm how those rows, the Estonian edition and recorded codes are covered before hosting. Rebuild older snapshots to retain available URIs.
- The default browser package still contains teaching examples, 133 local bilingual diagnosis entries in `ehr/icd10.js`, selected lab identifiers and unit mappings. Review the shortened diagnosis labels and translations separately from the full download. FHIR output also uses selected SNOMED CT laterality codes. Review embedded assessment instruments separately, including the [Braden scale](https://www.bradenscale.com/).
- Check [LOINC section 10](https://loinc.org/kb/license) for identifiers, display names and any additional notices associated with individual terms. UCUM is copyright © Regenstrief Institute, Inc. See the [UCUM licence and warranty disclaimer](https://ucum.org/license).

This material contains content from LOINC (http://loinc.org). LOINC is copyright © Regenstrief Institute, Inc. and the Logical Observation Identifiers Names and Codes (LOINC) Committee and is available at no cost under the license at http://loinc.org/license. LOINC® is a registered United States trademark of Regenstrief Institute, Inc.

### Publisher links

| Source | Data and handling |
|---|---|
| [TEHIK](https://teabekeskus.tehik.ee/et/loendid) | [Pinned versions](scripts/tehik-releases.json) of 100 CodeSystems. The importer selects active codes, labels and search terms. The imaging list also supplies order aliases. Verify reuse of each underlying classification and translation. |
| [WHO ICD-10](https://cdn.who.int/media/docs/default-source/publishing-policies/copyright/who-faq-licensing-icd-10.pdf) and [ICF](https://icd.who.int/en/docs/ICD11-license.pdf) | Check the Estonian RHK-10 and RFK editions with their publishers. WHO's digital ICF terms include attribution, no adaptations and retaining codes, titles and URIs. The compact search rows omit some source metadata. Confirm coverage for this format before hosting. |
| [Ravimiregister](https://www.ravimiregister.ee/?pv=PublicDownloads) | Human ATC list and detailed package CSV v2. The importer filters authorisations for 12 December 2026 and groups related packages. SPC documents remain on the publisher's site. Check reuse of the product register separately from ATC. |
| [WHO Collaborating Centre for Drug Statistics Methodology, Oslo, Norway](https://atcddd.fhi.no/copyright_disclaimer/) | The Centre's ATC notice requires attribution and restricts changes and commercial distribution. Check which terms cover the Estonian export. |
| [SNOMED CT in Estonia](https://teabekeskus.tehik.ee/et/terminoloogiastandardid/snomed-ct) | Register the applicable licence. Check [territorial and distribution terms](https://www.snomed.org/licensing) for hosted access and translations. |
| [SYNLAB Eesti](https://synlab.ee/arstile/hinnakiri/?show=all) | Provider-specific lab-to-tariff identifier pairs for the full demo. The [reference guide](ehr/reference/README.md#automatic-tariff-matching) documents scope and refresh. Check permission to extract and reuse these associations, including any [database rights](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:31996L0009). |
| [ELHR](https://elhr.digilugu.ee/data/algandmedList.html) | Estonian lab names, aliases, units and identifiers. See the [LOINC and UCUM notices](ehr/reference/README.md#data-notices). |
| [Tervisekassa](https://tervisekassa.ee/sites/default/files/toru_2026jul_1.xlsx) | Service names, codes and prices from the Teenused sheet, filtered by the same reference date. |

The [reference guide](ehr/reference/README.md) records the historical counts. Ravimiregister and ELHR exports change in place. The application does not certify clinical currency or completeness.

## Release checks

Run `npm run build` and `npm run build:check`. The release excludes generated files even if old copies remain under `ehr/`. For a packaged browser check with Microsoft Edge installed, use `node scripts/browser-ehr-catalogues.mjs` and, with the snapshot available, `node scripts/browser-ehr-catalogues.mjs --full`. Add `--prompt` to the full check to exercise the optional browser prompt.
