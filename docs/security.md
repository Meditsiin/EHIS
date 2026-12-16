# EHIS information security

This policy covers the EHR (`ehr/`, `server/ehr-*.mjs`) in every environment. EHIS is being prepared for possible clinical use. Production settings can be exercised with fictional data today. Clinical use remains subject to the review and approval process in section 1.

## 1. Policy

1. **Fictional data only.** This applies to development, test, demo, preproduction and production. Use fictional patients, staff and organizations in databases, imports, backups, test copies, screenshots, recordings and AI requests. Do not use records derived from real patients, even with identifiers removed or replaced.
2. **Least privilege.** A person reads a chart only through a care relationship (care team, ward, booking, a responsible encounter, their own entries, a referral, their laboratory or imaging work) or after giving a logged reason. Rights come from roles, which administrators define. IT administrators and auditors manage the system and read logs without clinical values.
3. **Accountability.** Every change, chart opening, disclosure (print, export), sign-in, failed sign-in, refused request and server error is logged with the time, person, IP address and session. Logs cannot be changed through the application. A hash chain makes changes made around the application visible.
4. **Secure by default.** The server binds to loopback, answers only local host names and same-origin requests, sends strict security headers and rate-limits requests. It answers nothing about patients before sign-in.
5. **Review dependencies.** Prefer Node.js built-ins. For each new package, including optional packages, document the reason, licence and maintenance status in the pull request. Update the software bill of materials (SBOM) when the dependency list changes.
6. **Secrets stay out of the repository.** Keys and certificates are passed by environment variable or kept in files next to the database, which `.gitignore` excludes and the static server refuses to serve.
7. **Findings are fixed in priority order.** Security findings from review, scanning or tests block the release until fixed or accepted in writing (section 3).
8. **Contain a compromise at one hospital.** Each hospital must be able to protect its systems, preserve locally authored records and continue local care even if another hospital loses control of its entire installation. Independent confirmation of [single-hospital compromise containment](#single-hospital-compromise-containment) is mandatory before clinical use.

The owner of this policy is the repository maintainer. Review it at each round of the plan (`docs/emr-round2-plan.md`) and after any incident.

**Future clinical use.** Before processing any real patient information, the deploying organization must obtain an independent third-party security review of the proposed release and deployment, resolve the review's blocking findings and obtain written approval from the responsible legal departments. Record the reviewed version, configuration, approved uses, conditions, decision dates and references to the review and approvals in a restricted deployment record. Update this policy to identify the authorized scope before use. A release, a configuration change or a risk exception cannot grant that authorization.

## 2. Development lifecycle

| Stage | Security activity | Where |
| --- | --- | --- |
| Plan | Each workstream lists its requirements and threats (who could misuse the feature, which data it exposes). | `docs/emr-round2-plan.md` |
| Design | New data access goes through `canRead`/`readableBy` and `allows(user, right)`; new rights are added to `ehr/permissions.js`. | `server/ehr-api.mjs`, `ehr/permissions.js` |
| Build | Parameterised SQL only; inputs validated at the API with `fields()`, `text()` and module validators; output escaped with `h()`; no inline script in EHR pages (the content security policy forbids it). | all modules |
| Test | Unit and API tests for access refusals, sign-in lockout, two-factor sign-in, session expiry, log sealing, injection payloads and generic errors; browser tests in English and Estonian. | `tests/ehr-security.test.mjs`, `npm run test:ehr`, `npm run test:browser:ehr` |
| Review | Every pull request uses the template's security checklist; a second person reviews. Branch protection on `main` requires the CI checks. | `.github/pull_request_template.md` |
| Scan | CI runs the tests, CodeQL (SAST), `npm audit` (SCA), dependency review and a secret scan on every pull request. | `.github/workflows/ci.yml` |
| Release | See section 3. | |
| Operate | Logs forwarded by syslog; unusual-activity rules reviewed by administrators; log integrity checked. | Administration > Audit log |

## 3. Change, release and incident management

**Changes.** All changes go through a pull request to `main`. Changes to data fields, roles or settings that affect clinical work are requested in an issue, approved by the clinical owner, and tested in a test database before release. Organisation settings and role definitions changed in Administration are themselves audited (`settings.updated`, `role.created`, `role.updated`).

**Risk exceptions.** A finding blocks release until fixed or accepted in writing by the repository maintainer. For each exception, record the affected version, risk, justification, interim safeguards, remediation owner, approver, decision date and expiry date in a restricted issue. Link its reference in the release record. Missing or expired approvals block release until the finding is fixed or reassessed and approved again. Exceptions cannot waive the fictional-data policy or the clinical review and approval process.

**Release checklist.** Copy this checklist into the release record for the candidate commit. Record who performed each check, when, the outcome and a reference to the evidence. Keep sensitive reports and recovery material out of public issues and release notes.

- [ ] Confirm all environments and test inputs use fictional data. Document changes to data access, permissions, migrations and rollback in the reviewed pull request. Record clinical owner approval where required.
- [ ] Confirm continuous integration (CI) passed for the candidate, including tests, CodeQL, `npm audit` and the secret scan. Confirm dependency review passed on the pull request and the SBOM matches the lockfile.
- [ ] Run `npm run test:full` on a machine with Microsoft Edge. Record the unit, API and browser results, including checks in English and Estonian. CI runs `npm test` and a separate Windows job runs `npm run test:release` against the packaged frontend.
- [ ] Match the candidate commit and build ID in `test-results/release.json` with the reviewed revision and `dist/build.json`. Use a clean checkout. Retain the evidence in the restricted record before the CI artifact expires. A null commit, a failed check or a mismatch requires a new run. Review the [browser observations](browser-restore.md) separately for each supported device. A fresh document does not establish restored-page behavior.
- [ ] Record the manual security check from section 9 and the resolution or current exception for each open finding.
- [ ] Record whether this release is for fictional data only or is being submitted for clinical approval. For clinical approval, attach the independent [containment assessment](#single-hospital-compromise-containment) to the restricted deployment record. Any missing, failed or outdated result blocks clinical use. Section 1 still requires separate legal approval.
- [ ] Complete the backup and rollback preparation below for each existing installation being updated. For a fresh installation, record that there is no previous database.
- [ ] Tag the reviewed commit on `main` as `ehr-vYYYY.MM.N`. Include changes, migrations and security fixes in the release notes.
- [ ] After deployment, check `GET /api/ehr/health` and run **Check log integrity** in Administration > Audit log. Record both results before closing the release.

**Backup and rollback preparation**

1. Confirm the installation environment, PostgreSQL database, schema, key prefix (`EHR_DB_PATH`, default `.local-data/ehr`) and backup directory (`EHR_BACKUP_DIR`, default `backups` beside the prefix).
2. Pause writes and stop the server. With the same working directory, environment, paths and key configuration as the service, run `npm run ops:backup` and then `npm run ops:backup -- verify <name>` using the returned backup name. Stop the update if verification fails. Record the verified backup name and previous application tag.
3. Keep the verified backup and manifest. For a full rollback, preserve a consistent PostgreSQL backup together with the `.log-heads` checkpoint and `archive` directory. Here `<database>` means the key prefix.
4. Confirm separate, protected recovery copies of the keys from section 7. For file-backed keys the paths are `<database>.audit-key`, `<database>.sync-key`, `<database>.locator-key` and `<database>.backup-key` where used. For externally managed keys, confirm recovery of the matching versions. Keep recovery material available outside the installation's network for partner backup recovery.
5. If rollback is needed, stop the service and preserve the failed state. Restore the previous tag, matching offline snapshot and original key configuration. Application restore alone retains current settings and accounts. Keep hospital exchange suspended from the first restart with `EHR_EXCHANGE_HOLD=1`. If the older version cannot enforce the hold, keep it disconnected. Follow the [recovery runbook](disaster-recovery.md#recover-and-reconcile) to verify the hold, reconcile current membership, isolation and other restrictions against independent records, and repeat health and integrity checks. Record technical readiness and clinical approval to resume local work separately. Only after the operations lead authorizes reconnection, restart without the hold and verify the first exchange results and remaining restrictions.

**Incidents.** A suspected incident (data exposure, account misuse, broken log seal, vulnerability):

1. Contain: stop the server, or take the account's rights away (Administration > Staff: remove its rights and administrator access) and change its password; delete its rows from the `sessions` table to end its open sessions.
2. Preserve evidence: export the audit and security logs as JSON (the export carries the integrity check and a SHA-256 of its content) and copy the database and key file.
3. Assess: which records and people are affected (Access log, Security events, Unusual activity).
4. Notify: in production, the data protection officer within 24 hours and the supervisory authority within 72 hours where the GDPR requires it.
5. Fix and review: a pull request with the fix and a test; update this document.

**Suspected compromise at a partner hospital.** The incident lead must notify the affected hospitals through a previously agreed independent channel. Each hospital must confirm local isolation, record when it took effect and identify exchanges during the affected period. Ask the clinical lead to review decisions that relied on information from that hospital. Track sites that have yet to acknowledge the notice. Keep exchange suspended until the recovery and readmission criteria below are met. Follow the [membership procedure](hospital-membership.md#removal-and-key-replacement) separately for network decisions.

## 4. Architecture

```mermaid
flowchart LR
  subgraph Workstation
    B[Browser: ehr/ pages\nCSP, no inline script]
  end
  subgraph Host["Local host (loopback only)"]
    S[scripts/serve.mjs\nstatic files + headers\noptional HTTPS]
    A[server/ehr-api.mjs\nsession, rate limit, Host/Origin check,\naccess checks, validation]
    SEC[server/ehr-security.mjs\npasswords, TOTP, OCSP stand-in,\nlog seal, alerts, roles]
    DB[(PostgreSQL\naudit, chart_access, security_events\nsealed by HMAC chain)]
    K[[audit key\nEHR_AUDIT_KEY or .audit-key file]]
  end
  SIEM[(Syslog / SIEM\nEHR_SYSLOG, UDP RFC 5424)]
  B -- "HTTPS (EHR_TLS_CERT/KEY) or HTTP on 127.0.0.1\ncookie: HttpOnly, SameSite=Strict, Secure on HTTPS" --> S
  S --> A
  A --> SEC
  A --> DB
  SEC --> K
  SEC -- "log entries after each request" --> SIEM
```

**Network.** The server listens on `127.0.0.1` only. Requests whose `Host` is not a loopback name, or a name listed in `EHR_ALLOWED_HOSTS`, are refused (DNS rebinding); requests with a foreign `Origin` are refused (cross-site requests). Behind a reverse proxy or web application firewall, list the public name in `EHR_ALLOWED_HOSTS`.

**Production network (target).** Browser → WAF/reverse proxy (TLS termination with a CA certificate, request size and schema limits from the API's validators, IP allowlists per hospital network) → application in a private subnet → database in a separate subnet reachable only from the application. Outbound connections only to the national health information exchange (X-Road security server), PACS and the log collector.

**Zero trust.** Each request is authenticated and authorised on its own: the session is looked up by its token hash on every request, idle and absolute expiry are checked, and the patient-level check runs on every read and write. Nothing trusts the client's role header beyond choosing a workspace the account is allowed. In production, service-to-service calls (application to integration services) use mutual TLS with service certificates and short-lived OAuth 2.0 client-credential tokens, scoped per service.

**Database account.** Use a dedicated database and role for each environment. Startup creates schemas, functions, tables, indexes and triggers, so the role needs ownership of its objects. The local development role has elevated rights. Keep its credentials private and separate from hosted installations.

### Single-hospital compromise containment

**Status — required for clinical use, awaiting independent assessment.** These are acceptance criteria for the proposed deployment. The current prototype remains restricted to fictional data.

**Current implementation.** Administrators use **System → Hospital exchange** for local isolation, incident tracking, review and readmission. Clinicians use **Data exchange → Records from other hospitals** to check the source and status of outside information. Isolation applies at the site that recorded it. Staff coordinate notices through an independent channel and record the references in EHIS. The application cannot confirm delivery or independently validate a reviewer's decision.

Use the [incident response exercise](hospital-incident-response.md) and [independent recovery runbook](disaster-recovery.md) to collect local evidence. Include the [draft privacy assessment](privacy-governance.md) and [external assessment brief](external-assessment.md) in the deployment review. Reconcile incident decisions before reconnecting a site after an outage or an offline restore.

Assume one hospital loses control of its servers, administrator accounts, data and signing identity. The other hospitals must remain independently operable. A valid signature alone cannot establish that clinical information is correct or that a request is justified.

The independent reviewer must cover each hospital role in the proposed deployment, including a regional or central hospital where present. Cover normal exchange, isolation while a membership decision is pending, an offline hospital returning, and recovery. Include any manual partnerships in scope. Use fictional data throughout.

| Area | Required outcome at every unaffected hospital |
| --- | --- |
| Infrastructure | The affected hospital cannot run software on another site's systems, administer them, change local permissions or take control of its backups. |
| Patient privacy | Each recipient applies its own disclosure rules. Membership alone grants no access to clinical records. The recipient can identify what it disclosed, when and to whom. |
| Clinical records | Locally authored records remain intact. Clinicians can identify the source and date of outside information. Material from the affected period can be identified for review, including any local decisions based on it. Unverified information cannot silently replace a local entry. |
| Isolation | Each site can suspend inbound and outbound exchange with the affected hospital within its agreed response time, independently of a membership vote. Isolation persists across restart. A returning site confirms current restrictions before resuming exchange. |
| Continuity of care | Authorized staff can sign in locally, read local charts, document care and save orders while the partner is isolated. Missing or stale outside information is visible to staff. Unaffected hospitals can continue permitted exchanges with each other. |
| Notification | Each affected organization receives an incident notice through an independent channel. The incident record includes acknowledgements, follow-up for unreachable sites and the clinical lead's review of affected information. |
| Recovery | Each unaffected hospital can restore its own records and verify their integrity without the compromised hospital. Recovery meets the agreed limits for downtime and data loss. |
| Readmission | Exchange stays suspended until independent recovery verification, replacement of the compromised identity and explicit approval under the applicable membership or pairing procedure. The old identity remains excluded. |

**Assessment record.** Before assessment, the participating hospitals must agree on maximum isolation time, recovery time and acceptable data loss. Record those limits, the release commit, configuration, hospital roles and connections, assessor, date and signed report reference in the restricted deployment record. Copy the following row for each outcome and applicable role. Include measured results for time and data loss limits.

| Outcome and role | Expected result or limit | Observed result | Evidence reference | Independent decision | Remediation owner and reassessment date |
| --- | --- | --- | --- | --- | --- |
| | | | | Pending | |

**Decision rule.** The independent assessor must mark every required outcome **Pass** with evidence. A failed, pending or undocumented outcome blocks clinical use. A risk exception cannot waive this requirement. Reassess affected outcomes after remediation or any change to the software, deployment or membership arrangements that invalidates the evidence. Record the new decision before clinical use resumes.

## 5. Authentication and sessions

A new database defaults to `development`. Set `EHR_ENVIRONMENT` explicitly before creating a production or preproduction database. In those environments the shared password, demo account picker, simulated identity methods, patient portal sign-in, and simulated inbound interfaces are disabled. Set `EHR_ADMIN_PASSWORD` through the secret store for the initial administrator (at least 12 characters). The seed is used only if that account has no password. Remove it after setup. An administrator can disable accounts and issue replacement passwords. Password changes end other sessions.

The default staff session lifetime is one day with a seven-day maximum. The server applies both the absolute expiry and the configured inactivity limit. The portal has a separate cookie, a 15-minute inactivity limit and a one-hour lifetime. The staff and portal pages report user input separately. Routine workspace, status and clock reads leave the inactivity deadline unchanged.

Set `EHR_TRUSTED_PROXIES` to a comma-separated list of the proxies' socket addresses or ranges (for example `10.0.0.0/8` on a hosting platform whose proxy has no fixed address). List only proxies that append to or overwrite forwarding headers; an entry that is not an address or range stops the server. The client IP is the rightmost X-Forwarded-For address that is not itself a trusted proxy, and X-Forwarded-Proto supplies the HTTPS indication. Without this setting every visitor behind a proxy shares the proxy's address, so one visitor's failed sign-ins lock sign-in for all and the request limit is shared. After the first deployment, confirm in the security log that sign-ins record the visitors' own addresses.

The shared `demo` environment lists its accounts on the sign-in page but accepts only password sign-in: the card and phone stand-ins are refused, and the page neither shows nor fills in the shared password. Set `EHR_DEMO_PASSWORD` (at least 8 characters) on a hosted demo; the default `ehr-demo` is public. Nobody can change settings there, so an API key in the environment (`ANTHROPIC_API_KEY` or `OPENAI_API_KEY`) turns the AI assistant on. Everyone who has the demo password can then use it at the key owner's cost: set a spending limit with the provider.

- **Password sign-in.** User name and password. Passwords are hashed with scrypt; the stored value names the algorithm and its parameters (`scrypt$N$r$p$salt$hash`), so the parameters can be raised and old hashes are upgraded at the next sign-in. Unknown accounts and wrong passwords get the same answer. After the configured number of failures (default 5) within 15 minutes, the account and client address pair is locked for that window. One address is locked after ten times as many failures.
- **Demo password.** Preset accounts without their own password sign in with `ehr-demo`, shown on the sign-in page. This is a demo convenience. Production accounts come from the identity provider (below) or are created with a one-time password that must be changed.
- **Two-factor sign-in.** TOTP (RFC 6238) after the password, for administrators or everyone (organisation setting). **Demo:** the "Demo authenticator" box shows the current code after the password is right, standing in for the person's phone app; the secret is also shown for a real app.
- **ID-card sign-in (Demo).** A local stand-in for certificate authentication with a real-time OCSP check: the server checks the account's demo certificate status before every sign-in; Kai Tamm's certificate is revoked and refused. Production: the TLS client certificate from the Estonian ID-card, validated against SK's OCSP responder, which gives eIDAS level "high".
- **Identity provider (target).** OpenID Connect (authorisation code flow with PKCE) to the hospital's identity provider (Entra ID or TARA), mapping the `groups` claim to roles through each role's **Directory group** field. The local password sign-in remains as the documented fallback when the identity provider is unavailable.
- **Sessions.** The server stores only the SHA-256 hash of each random 32-byte token. The staff cookie is `HttpOnly; SameSite=Strict; Path=/api/ehr` and `Secure` over HTTPS. The default inactivity limit is 30 minutes. A role or a person can have their own value. The IT administrator default is 15 minutes.

### Browser history and shared workstations

Back and Forward stay available. The HTML pages and API responses use `Cache-Control: no-store`. Staff can compare charts in two visible windows. Returning to a tab or switching windows checks access in the background. During that check, previously displayed data can remain visible until the server responds. If verification fails or the local session deadline passes, the workspace is covered. Sign-out and confirmed loss of access clear the previous workspace.

Leaving the page covers the staff workspace before browser history restoration. Restoring a browser snapshot or traversing history requires a fresh server response before the view is shown. The portal removes its view when hidden or left. Staff access changes can require a fresh workspace, which can discard an unsaved form.

An unfocused window or its taskbar preview may still show patient data. The server checks the existing session, so anyone at an unlocked workstation can return to a still-authorized session.

Staff chart history uses page-local selections. History entries carry opaque labels and a position. Tab titles omit patient names. Local chart launch links can briefly include an internal patient ID in the fragment. External launch links use HTTPS without patient placeholders. Staff note recovery uses tab storage for up to 30 minutes in the same session. Sign-out, detected expiry and account changes clear temporary drafts. Save important work to the server before leaving.

Staff and portal tabs signal sign-out and account changes separately within the same browser origin. A session label lets the server reject requests from an older tab. Only the cookie authenticates the request. Visible staff tabs check session status about every 15 seconds, including access to the open chart when applicable. Network delays, offline tabs and suspended browsers can delay detection of a remote change. If server sign-out cannot be confirmed, keep the workstation locked until it is confirmed. Always use the operating system lock when stepping away. The application cannot erase screenshots, browser previews, downloaded files or operating system snapshots.

Navigation never resubmits an order or prescription. The open form prevents a second submission while the first is pending or its result is uncertain. Check the latest record before starting a new order. Separate forms and tabs can still create duplicate requests.

Run `node --test tests/ehr-session-lifecycle.test.mjs` and `npm run test:browser:ehr:session-privacy` with fictional records. Include shared-workstation and browser-specific restore checks in the independent review before considering real data.

## 6. TLS and certificates

Start with HTTPS by giving a certificate and key in PEM files:

```sh
EHR_TLS_CERT=cert.pem EHR_TLS_KEY=key.pem npm run dev
```

The server then accepts TLS 1.2 and 1.3 only, with AEAD cipher suites (AES-GCM, ChaCha20-Poly1305) and forward-secret key exchange, preferring the hybrid post-quantum group `X25519MLKEM768` where the OpenSSL build supports it, then X25519 and P-256. For a local certificate, `mkcert 127.0.0.1 localhost` or `openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -days 90 -nodes -subj /CN=localhost -keyout key.pem -out cert.pem`.

Certificate management (production): certificates from the hospital CA or ACME, 90-day validity, automatic renewal 30 days before expiry, the expiry date exported to monitoring (the health endpoint, workstream r2), private keys readable only by the service account. Without TLS the demo serves plain HTTP on loopback only; this is an accepted exception for a single-workstation demo.

## 7. Secrets and keys

| Secret | Where | Rotation |
| --- | --- | --- |
| Audit seal key (HMAC-SHA256) | `EHR_AUDIT_KEY`, else `<database>.audit-key` (created at first start, mode 600, never served) | Minimum 32 characters. Do not change the key without migrating encrypted secrets and the audit chain. |
| Change log signing key (Ed25519 private key, PEM) | `EHR_SYNC_KEY`, else `<database>.sync-key` | Also signs membership votes and derives the private X25519 key for locator delivery. [Membership replacement](hospital-membership.md) requires majority approval. Changing the local file alone breaks continuity with previous signatures and does not enrol the new key. |
| Locator key (HMAC-SHA256) | Enrolled hospitals open their encrypted envelopes from the signed membership log. Manual pairing uses `EHR_LOCATOR_KEY` or `<database>.locator-key`. | Removal or replacement generates a fresh network key. Keep the signing key and membership database recoverable. The standalone locator file cannot recover a network key. Anyone holding the current key can test personal codes against the index. |
| Backup key (AES-256-GCM, at least 32 characters) | `EHR_BACKUP_KEY`, else `<database>.backup-key` (created at first start, mode 600, never served) | Protects local backups, archive extracts and copies sent to partners. Never share it with a partner. A copy sealed with an old key opens only with that key, so keep old keys as long as their copies. |
| TLS private key | `EHR_TLS_KEY` file | With the certificate. |
| TOTP secrets | AES-256-GCM in profiles, bound to the account using a key derived from the audit key | Preserve the audit key for recovery. |
| Session tokens | Only SHA-256 hashes stored | Per sign-in. |

In production, secrets come from a key vault (Azure Key Vault or HashiCorp Vault) into the environment at start-up; nothing is written to the repository. The database itself is not encrypted by the demo; production stores it on an encrypted volume (BitLocker, LUKS or the cloud provider's disk encryption) with keys in the vault, including PostgreSQL temporary files. Restrict this folder to the service account. New key files use owner-only permissions (an explicit ACL on Windows). Check existing files separately. The `<database>.log-heads` checkpoint file records the latest sealed positions. Retain it alongside the database.

## 8. Cryptography inventory and post-quantum roadmap

`docs/cbom.json` lists the cryptographic algorithms, protocols and keys (CycloneDX CBOM). When preparing a version, review each use, source and storage entry, then update the component name, version and review timestamp. Run `npm run sbom` to regenerate `docs/sbom.cdx.json` from `package-lock.json`, including optional and development packages. Commit both reviewed inventories with release changes. The packaged checks compare both identities to `package.json` and software components to the lockfile.

Post-quantum roadmap:

1. **Now:** hybrid key exchange `X25519MLKEM768` in TLS where the runtime supports it (Node.js with OpenSSL 3.5+). Symmetric algorithms use 256-bit keys (HMAC-SHA256, AES-256-GCM preferred).
2. **When CA support exists:** ML-DSA or hybrid certificates for service-to-service TLS.
3. **Always:** algorithm identifiers stored with every hash (passwords) and in the CBOM, so an algorithm can be replaced without a data migration.

## 9. Vulnerability and dependency management

- The staff page loads the locally packaged [ZXing JS](https://github.com/zxing-js/library) decoder only for camera scans, including on browsers without native barcode detection. The project is in maintenance mode. Version 0.21.3 supports the repository's Node 22 minimum. Its npm metadata reports MIT while its [distributed licence](../vendor/zxing-license.md) contains Apache 2.0 and third-party notices. Preserve the full file and review this discrepancy before redistribution. The bundle uses [ts-custom-error](../vendor/ts-custom-error-license.md) (MIT, stable helper). Optional `@zxing/text-encoding` (Unlicense or Apache 2.0) is a legacy compatibility dependency. Review both transitive packages with ZXing updates.

- Core EHR functions use Node.js built-ins. The optional runtime package `@anthropic-ai/sdk` is loaded when the AI assistant uses the Anthropic API. Playwright is a development dependency for browser tests and PDF generation.
- CI runs `npm audit --audit-level=high`, GitHub dependency review on pull requests, and CodeQL for JavaScript. Dependabot alerts should be enabled on the repository.
- Node.js itself is the main dependency: follow the Node.js security release announcements and update to each security release within 14 days (critical within 3 days). The `engines` field in `package.json` sets the minimum version.
- Dynamic testing (DAST): before a release, run OWASP ZAP baseline against `npm run dev` (manual in this demo).

## 10. Web protections

| Threat (OWASP) | Control |
| --- | --- |
| Broken access control | Sign-in before any patient data; care-relationship check on every read and write; rights per role; logged break-glass. |
| Injection | Parameterised SQL only; JSON validated field by field; tests store injection payloads verbatim. |
| Cross-site scripting | Escaping with `h()`; `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'`. |
| Clickjacking | `frame-ancestors 'none'`, `X-Frame-Options: DENY`. |
| Cross-site request forgery | `SameSite=Strict` cookie; foreign `Origin` refused. |
| Sensitive data exposure | `Cache-Control: no-store`; `Referrer-Policy: no-referrer`; generic message for unexpected errors (details go to the security log only). |
| Brute force and denial of service | Sign-in lockout; per-address rate limit (`EHR_RATE_LIMIT`, default 1,200 requests a minute); request body limit (413). |
| Requests from other hospitals | Under `/api/ehr/sync`, the identity endpoint is public. Subscriptions, events, locator pages and backup access require an active peer's signed request. The membership endpoint also lets former members obtain decisions through their own removal. Administrators manage manual pairs outside a network. Enrolled sites take the peer list from the verified chain. Request signatures bind the method, path, time and body. Patient requests include the clinician and access reason and are logged at the holder. Use TLS between hospitals for confidentiality. |
| Security misconfiguration | `X-Content-Type-Options: nosniff` and `Cross-Origin-Opener-Policy: same-origin`. `Permissions-Policy` disables location and restricts camera access to the staff page's own origin for barcode scanning and attachment photos. Microphone access is limited to the EHR's own origin for dictation. Both require browser permission. Scans are decoded locally and photos are uploaded only on Attach. |

**Dictation is for fictional data only.** The browser records audio with `MediaRecorder` and sends it to the EHIS server, which forwards it to the OpenAI API speech model chosen in the organisation settings (`/v1/audio/transcriptions`, language `et` or `en` from the interface). The Dictate button appears only while the AI assistant is on, a speech model is chosen and an OpenAI key is saved; the browser's own `SpeechRecognition` service is no longer used. A recording whose editor closes is discarded, not sent. Where the field has a document type, the text model also checks whether the transcript is a clinician–patient conversation; if so the server returns only a visit draft under the document's headings, never the raw transcript, and the browser inserts it only after the clinician ticks that the patient agreed to the recording; otherwise it is discarded. **Live translation** sends short phrases at pauses or after 3.5 seconds of continuous speech. The server checks chart access, processing restrictions and recording consent for each phrase. It returns the transcript as soon as it is ready, then the translation between the clinician’s language and the patient’s (Russian, English, Ukrainian or detected). OpenAI text models can stream partial translations. Up to two phrases for the same chart can be in flight per user. Only completed turns enter the visit draft, in speaking order, under the same consent step. EHIS does not store audio. Closing the panel discards queued clips and stops listening. It cannot retract audio already sent. EHIS does not configure a processing region or a clinical processing agreement with OpenAI, and the transcript is inserted as returned. Real clinical use needs an approved processing agreement and validation with Estonian clinical dictation.

## 11. Logs

| Log | Table | Content | Readers |
| --- | --- | --- | --- |
| Business and audit log | `audit` | Every saved change with before and after values, user, role, time, IP address, session id and reason for change | Administrators, auditors (without clinical values), the patient's clinicians (revision history) |
| Access log | `chart_access` | Chart openings with the reason, prints and exports with the recipient | Administrators, auditors |
| Security and technical log | `security_events` | Sign-ins, failures, locks, sign-outs, inactivity sign-outs, refused requests (401/403/429), server errors with their cause, browser errors, log exports, password changes | Administrators, auditors |

Each row is sealed: `hash = HMAC-SHA256(key, previous hash | id | scope | data)`, set by an `AFTER INSERT` trigger; `BEFORE UPDATE` and `BEFORE DELETE` triggers refuse changes. **Check log integrity** (or `GET /api/ehr/admin/audit/verify`) recomputes the chains and names the first changed row. Logs can be exported as CSV or JSON. Optional UDP syslog forwarding sends the action, table, row number, seal and transport metadata only. Use a protected collector network.

Unusual-activity rules (thresholds in Administration > Settings > Security monitoring): many charts opened with a reason by one person in an hour; repeated emergency access; one patient opened by many people in a day; repeated failed sign-ins per account; failed sign-ins for several accounts from one address; many refused requests by one person.

## 12. Environments

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | Listening port | 4173 |
| `EHR_ENVIRONMENT` | Deployment mode (`development`, `test`, `demo`, `preproduction` or `production`) | `development` |
| `EHR_EXCHANGE_HOLD` | Set to `1` before starting a returning site to suspend all partner exchange while reconciling local restrictions. Restart without the setting after review. | off |
| `EHR_POSTGRES_URL` | PostgreSQL connection URI | local `.local-data/postgres.url` |
| `EHR_DB_PATH` | Key prefix and schema selector | `.local-data/ehr` |
| `EHR_BACKUP_DIR` | Local backup directory | `backups` beside the configured database |
| `EHR_TLS_CERT`, `EHR_TLS_KEY` | HTTPS | off (HTTP on loopback) |
| `EHR_ALLOWED_HOSTS` | Extra host names (reverse proxy) | none |
| `HOST` | Listening address; `0.0.0.0` behind a hosting platform's TLS proxy | `127.0.0.1` |
| `EHR_TRUSTED_PROXIES` | Proxy addresses or ranges whose forwarding headers are believed | none |
| `EHR_DEMO_PASSWORD` | Shared password of the preset accounts (at least 8 characters) | `ehr-demo` |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | API keys used when none is saved in the organisation settings. In `demo`, where nobody can change settings, a key here also turns that AI service on (with both keys Anthropic writes text and OpenAI only dictates). Elsewhere an administrator turns the service on, which the audit log records. | none |
| `EHR_AI_MODEL` | Model of the AI service in `demo` | Claude Opus 5.5, or the cheapest OpenAI model |
| `EHR_RATE_LIMIT` | Requests per minute per address | 1200 |
| `EHR_AUDIT_KEY` | Log seal key | key file next to the database |
| `EHR_SYNC_KEY` | Change log signing key (PEM) | key file next to the database |
| `EHR_LOCATOR_KEY` | Shared locator key for manual pairing only | key file next to the database |
| `EHR_BACKUP_KEY` | Key for local backups, archives and partner copies | key file next to the database |
| `EHR_BACKUP_COPIES` | To how many partner hospitals each backup is sent; `0` turns it off | 2 |
| `EHR_PARTNER_BACKUP_MAX_MB` | Largest backup copy kept for a partner | 2048 |
| `EHR_SYNC_INTERVAL` | Seconds between pulls from partner hospitals; `0` turns the pull off | 60 |
| `EHR_SYSLOG` | Syslog collector `host:port` | off |

Use separate databases, keys and certificates for each environment. Use only fictional source data, including for the test-copy tool. The tool creates new cases from structured data with fresh identifiers, shifted dates and redacted note placeholders. It excludes contact information, identity documents, attachments and outbox messages. Only the default language is copied by `--config`. Repeated copies create separate cases. The identity-preserving option is disabled.

## Storage and disclosure limits

Application backups use `.pgbackup` filenames but contain AES-256-GCM ciphertext. Verification requires a signed manifest and checks the decrypted logical snapshot. Restore preserves the current profiles, permissions, organisation settings, AI keys and staff sessions. Portal sessions are cleared. New archives are encrypted files with random filenames. Existing files are left untouched by default. The `migrate-legacy` command previews unencrypted logical snapshots with matching manifests and registered archive extracts. An explicit `--apply` replaces verified files. A matching legacy checksum cannot prove origin. Use only trusted sources. The current implementation processes a full local copy in memory.

The server logs the first delivery of each accessible chart in a workspace session separately from explicit chart openings. A temporary access grant lasts at most 168 hours. Access entries distinguish history, FHIR, CDA, HL7, raw messages, attachments, downtime snapshots, research datasets and AI features. The client confirms recording permission before opening the microphone. The API requires a patient, chart access and that confirmation for audio. Audio, notes, transcripts and prompts can contain identifiers. The access log records the destination and feature, without the content. Each provider call is logged before dispatch, so an entry can also represent an unsuccessful attempt. Each saved AI draft is scoped to one reader, the applicable document and field permissions, and the notes they may still read. The server stops reusing it after 24 hours. The portal JSON download contains the released portal view. Requests for the complete record, restriction, correction or deletion still need staff review. Portal restrictions block optional AI and research processing. Study datasets require affirmative consent and enrolled or completed status. Case exports are pseudonymous and may contain identifiable free text.

Maintenance applies the configured access-log horizon to security events, the clinical horizon to audit history and review counts for completed encounters, and the alert horizon to notifications. The latest dated AI draft and its cited excerpts are retained per reader, permission profile, visit and language until refreshed or erased with the chart. The server checks access to all notes in the original prompt before returning it. Legacy drafts without note identifiers expire after a day. Expired portal sessions are removed. Clinical records remain intact until an administrator with chart access reviews an eligible completed encounter. A hold blocks erasure and restore. Staff must release the hold separately, enter a decision reference and type the patient and encounter identifiers before erasing a held case. The system records the decision, removes directly scoped rows and archive files, and reapplies the decision on restore. This is encounter-level removal. It cannot remove references in unrelated clinical narratives, existing backup files, independently retained logs, or another hospital's database.

The daily job retires sealed partner change payloads after the 30-day subscription window, except for held records and events still needed by a live subscription. Signed retirement markers retain the original hashes. A partner can still check a previously witnessed log head. The patient's portal request opens a staff review. Recording the outcome is separate from changing a chart or delivering a copy.
