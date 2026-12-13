# EHIS independent assessment and legal decision record

**Status — preparation only. Clinical use remains blocked.** No assessor has been appointed through this document. The security decision, controller decision and legal approvals are pending. Use fictional data in all environments and evidence. Keep completed forms, reports and sensitive details in the deploying organization's restricted records.

## Commissioning brief

The deploying organization seeks a written independent opinion on whether the proposed EHIS release and deployment meet the [security policy](security.md#1-policy), including every [single-hospital containment criterion](security.md#single-hospital-compromise-containment). Include clinical safety, authorized information sharing, operational independence, data protection and recovery. Account for all hospitals, operating roles and external processors in the proposed deployment.

The commissioning lead must name the sponsor, independent organization, named reviewers, clinical representative, data protection officer, legal contacts and decision owners. Record qualifications, independence, conflicts and their resolution. Agree on deliverables, dates, fees, confidentiality, evidence handling, escalation contacts and disposal of review materials before sharing anything. Provide only the minimum approved material.

**Scope record**

| Required item | Reference and status |
| --- | --- |
| Candidate commit, build identifier, release notes, configuration revision, assessment date | Pending |
| Deployment diagram, site roles, manual partners, expected data volume, staffing and support | Pending |
| Enabled features, external services, countries, vendors and operational dependencies | Pending |
| Clinical workflows, approved downtime procedures, acceptable isolation time, recovery time and data loss | Pending |
| Exclusions and their consequences, reason, approving owner and expiry | Pending |
| Reviewer's signed engagement, contacts, evidence location and disposal date | Pending |

An exclusion cannot waive required containment outcomes. A report for one version or arrangement needs a new scope decision if the proposed deployment changes.

## Material for the reviewer

| Topic | Starting point | Evidence the deployment owner must provide |
| --- | --- | --- |
| Release and change control | [Release checklist](security.md#3-change-release-and-incident-management), [software inventory](sbom.cdx.json), [cryptography inventory](cbom.json) | Commit-specific build, checks, review history, open decisions and expiry dates |
| Hospital governance | [Membership and removal](hospital-membership.md) | Agreements, authorized representatives, decision history, recovery ownership and controls for offline members |
| Independent operation | [Containment criteria](security.md#single-hospital-compromise-containment) and [hospital incident exercise](hospital-incident-response.md#three-hospital-tabletop-exercise) | Evidence for each required outcome and site role, including local care during isolation, clinical follow-up, notices and acknowledgement times |
| Recovery | [Recovery runbook](disaster-recovery.md) | Site-scale measurements, reconciliation, independent storage and key custody, evidence of restore without peer assistance |
| Data handling | [Privacy inventory and draft impact assessment](privacy-governance.md) | Completed processing records, data flows, patient notices, approved retention schedule, agreements, rights workflow, incident records and residual risk assessment |
| Usability and clinical ownership | [Feature guide](../ehr/README.md), [Estonian user manual](kasutusjuhend.md), [technical guide](tehniline-kirjeldus.md) | Clinical lead's review of source visibility, missing data warnings, recovery of pending tasks and communications to staff |

For the three-site continuity demonstration, use fictional hospitals A, B and C. Record which sites hold each role. Document the moment C is declared affected and when A and B independently acknowledge isolation. Include local care outcomes, exchanges between A and B, review of C's previously shared information, outstanding decisions and the readmission record. Repeat for applicable routing and membership arrangements. This demonstration supports the review. Only the independent assessor can issue the assessment decision.

## Required deliverables

1. A signed report naming the exact scope, exclusions, dates, reviewers, material considered, limitations, decisions, open issues and consequences for patients, staff and partner hospitals.
2. The completed [assessment record](security.md#single-hospital-compromise-containment) for each required outcome and applicable role. Include evidence references, measured results, target values and an explicit decision. Retain the original report with any subsequent reassessment.
3. A restricted action register. Assign each action to an owner with a due date. Track clinical impact, interim measures, completion evidence and the independent reviewer's closure decision.
4. A written disposition of all blocking findings, any remaining risk and the boundaries of the assessor's opinion. Missing, disputed or outdated evidence remains pending.

| Reference | Impact and affected scope | Owner and due date | Interim measure | Resolution and evidence | Independent reassessment and date |
| --- | --- | --- | --- | --- | --- |
| Pending review | Pending | Pending | Pending | Pending | Pending |

## Legal and deployment decisions

Complete a separate record for every responsible organization and applicable legal department. Legal reviewers should resolve the [privacy assessment](privacy-governance.md), the local and cross-border rules applicable to each use, professional confidentiality, patient rights, record-specific retention, contracts, incident reporting, data sharing, clinical responsibilities and regulatory classification of the proposed functions. Address optional AI, research, portal, exchange and backup arrangements individually.

| Decision | Named decision maker | Scope, conditions and expiry or review date | Signed reference and date | Result |
| --- | --- | --- | --- | --- |
| Independent security and containment assessment | Independent assessor | Pending | Pending | Pending |
| Clinical continuity and recovery objectives | Clinical and operations leads | Pending | Pending | Pending |
| Privacy impact assessment and outstanding consultations | Controller, recording DPO advice | Pending | Pending | Pending |
| Legal approval for each proposed use | Responsible legal department | Pending | Pending | Pending |
| Authorization to deploy the reviewed configuration | Deploying organization | Pending | Pending | Pending |

Record a refusal or a deferral explicitly. List any excluded sites, features, uses or delivery channels. Identify who verifies every condition and where the evidence is held. Only after independent acceptance, resolution of blockers, all required written approvals and the policy update in [section 1](security.md#1-policy) can the deploying organization authorize use within the approved scope. A release tag, local test result or signed contract cannot substitute for these decisions.

## Local evidence index

The following optional commands track references to existing restricted records. They run locally without contacting reviewers or hospitals. The first command prints a blank JSON index. Save it as UTF-8 in the restricted record location **outside the repository**. Use short fictional site codes and one `site:role` pair for every applicable role, including manual partnerships. Repeat a site code with another role as needed.

```sh
npm run --silent assessment -- template A:regional B:general C:general
npm run assessment -- check "<path-to-restricted-index.json>"
```

1. Reconcile `roster` with the signed scope. Enter the exact commit or build identifier in `release`, the configuration revision and a non-sensitive `scopeRef`. Start a new index when the scope changes. Keep earlier decisions and reassessments.
2. The template reads the outcome names from the [containment checklist](security.md#single-hospital-compromise-containment). For each site and role, enter the independent reviewer's result and `evidenceRef` pointing to the expected and observed results. Only a documented **Pass** counts. Leave unassessed rows pending.
3. Use seconds for each agreed limit and observed value. Record elapsed time to confirmed isolation, elapsed time to clinical resumption and the age of the last recoverable write at interruption. Link the [exercise record](disaster-recovery.md#restricted-exercise-record) and reconciliation of lost or pending work. Local test timings cannot establish site recovery performance.
4. For each site's decisions above, use `ownerRef` and `signedRef` to identify the responsible decision maker and signed record. If several departments, organizations or uses apply, reference the complete set of decisions. Use **Approved** only when all required decisions for that row are positive. Use the latest signature date and earliest review or expiration date in `YYYY-MM-DD` format. A decision due for review today remains open.

The checker reports gaps by site, role and checklist label. Exit code 1 means missing evidence, a pending decision or a missed target. Code 2 means invalid command or unreadable JSON. Code 0 means the supplied fields meet the local checks. The checker cannot determine whether the roster is complete, verify signatures or the content of linked reports, confirm that evidence still applies, or authorize clinical use. The restricted record and decisions above remain authoritative.
