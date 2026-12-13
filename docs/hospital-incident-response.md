# Responding to an incident at a partner hospital

**Use fictional data only.** This guide covers the hospital exchange in EHIS. For a suspected incident at your own installation, also follow the [local incident procedure](security.md#3-change-release-and-incident-management) and [recovery runbook](disaster-recovery.md).

**First action.** The site administrator opens **System → Hospital exchange**, checks the hospital name and ID, selects **Isolate hospital** and records the incident reference. Refresh and verify **Isolated**. Each affected installation makes this decision locally. Do not wait for a membership vote.

**Communications.** EHIS records local attestations. It does not send partner notices, collect replies, verify the referenced reports or decide whether a clinical assessment is complete. Use an agreed independent contact channel. In an exercise, role-play the calls and replies inside the exercise group. Never contact real hospitals for a drill.

## Who hands off what

| Responsibility | Action | Hand off to |
| --- | --- | --- |
| Incident lead | Assign one exercise or incident reference, record the affected hospital ID, suspected period, decision time in UTC and next update time. | Site administrators, communications lead, clinical lead and privacy lead |
| Site administrator | Isolate locally. Verify the status after refresh. Record the time, impact counts and any failure. | Incident lead and clinical lead |
| Communications lead | Contact each partner independently. Track who acknowledged receipt and separately who confirmed local isolation. | Administrator to record notice and receipt references, incident lead to follow up |
| Clinical lead | Assign affected charts, review outside information and local decisions, document outstanding work and clinical ownership. | Administrator to record the review reference, incident lead to track follow-up |
| Privacy lead | Assess affected disclosures and the need for separate notifications. | Controller and legal contacts under the [privacy workflow](privacy-governance.md#rights-and-incident-workflow) |
| Recovery and membership leads | Document the investigation decision. For confirmed incidents obtain independent recovery evidence and the approved replacement identity. | Each local administrator and the authority responsible for readmission |

Use the restricted incident record for details. EHIS accepts a reference of up to 120 characters per decision. Enter only non-sensitive references such as `DRILL-2026-03-A`. Keep patient information, contact details, reports, keys and credentials out of these fields. The dashboard shows Tallinn time. The suggested notice uses UTC. Record the time zone explicitly in handoffs.

## 1. Confirm local isolation

**Returning after an outage or restore.** Set `EHR_EXCHANGE_HOLD=1` before starting each EHIS server and maintenance process. Verify the hold under **System → Hospital exchange**. The hold stops partner exchange including shared backups while local care and isolation decisions continue. It is an optional startup setting, separate from the durable restrictions on individual hospitals. Reconcile decisions through the independent channel before restarting without it. It does not control unrelated external services.

1. Use an administrator account on the correct site. The shared `demo` environment is read-only for system tools. Use an isolated `test` installation for an interactive exercise.
2. Select **Refresh**. Match the affected hospital by name and ID. Check **Updated**, the last successful pull and the current roster. A failed pull describes an exchange problem. It cannot establish that isolation is active.
3. After **Isolate hospital**, confirm the roster status and the new case under **Open incidents**. The critical alert also appears under **System → Alerts**. Acknowledging that alert leaves partner receipts and the incident decision outstanding.
4. Report the local isolation time and any uncertainty to the incident lead. If the hospital is missing, a decision fails or status is unclear, record the failure, refresh and escalate. Keep partner exchange suspended under the site's downtime procedure until operations confirms the restriction.
5. Record the counts of cached charts and active subscriptions shown at isolation. These counts describe the local snapshot. They do not measure total disclosures or identify every affected patient. Keep the affected period and evidence references in the incident record.

**System → Hospital exchange** also shows open incidents, pending receipts, the last routing mode, recent decisions and the latest exchange security events. Use **Administration → Audit log** for the wider history. Check the updated time on every shift change.

**System → Status** and the monitoring metric `ehr_open_hospital_incidents` count unresolved cases. Acknowledging a system alert does not reduce this count.

## 2. Notify and track each hospital

1. In the case, open **Record notice** for each named hospital. Use the suggested text as a starting point. Identify the exercise or incident, affected organization, time and contact for follow-up. Send the message outside EHIS through the previously agreed channel before recording delivery.
2. Submit the independent delivery reference with **Record notice**. On receiving an actual acknowledgement, use **Record receipt** with its reference. Record the real event times in the incident record if entry into EHIS was delayed.
3. Record the partner's local isolation status separately. A reply that only confirms receipt does not establish containment. Compare the original case contacts with the current roster and track any additional affected parties separately.
4. If a partner cannot be reached, escalate to its nominated alternate and the incident lead. Leave the receipt pending. Never record a timeout as a reply. The case requires all listed receipts and a recorded clinical review before clearance or replacement approval.

## 3. Review clinical impact

The clinical lead uses local access, disclosure and care records to define the review list. Prioritize time-sensitive decisions. Assign each chart to an authorized clinician. Preserve the necessary history under the site's evidence rules before roster changes where feasible. Removing a peer can remove its cached rows. Urgent isolation takes priority.

1. In the patient's chart, open **Data exchange → Records from other hospitals**. Select **Check local status**. This view requires permission to exchange data.
2. Look for **Isolated**, stale or unavailable information and the last update check. Use **Review local copies** where available. Expand the relevant hospital and compare the source, source reference, record date and receipt time with the suspected period. The outside view is read-only and shows selected details. An empty list cannot establish that no information was shared.
3. Review local decisions that relied on this information. Identify any action requiring independent confirmation and assign a responsible clinician. Follow the local clinical escalation process. Continue local charting. **Request outside records** sends a new request to eligible listed hospitals and is unnecessary for reviewing existing copies.
4. Return a restricted review reference and outstanding follow-up list to the incident lead. The administrator chooses **Record clinical review** only after receiving the lead's documented assessment. If there are no affected decisions, document how the team reached that conclusion.

## 4. Decide whether exchange can resume

Classification is a recorded decision. Keep the case open while the investigation is inconclusive. Confirm the investigation reference and intended branch before submitting it.

- **False alarm.** Select **Rule out compromise** only after receiving that conclusion. Isolation remains active. Once all receipts and clinical review are recorded, verify the original identity is still current. Obtain separate clearance, then choose **Resume exchange** with the authorization reference.
- **Confirmed compromise.** Select **Confirm compromise**. The original identity stays isolated. Follow the [membership replacement procedure](hospital-membership.md#removal-and-key-replacement) or the applicable manual pairing procedure. Confirm the old identity is absent from the active roster and the intended replacement appears as **Awaiting readmission**. After all receipts and clinical review, match the replacement ID to the independent recovery report. Select **Record recovery review**, then **Approve replacement** only with a separate readmission decision for that same identity. Approval resumes local exchange with the replacement.

**Before any reconnection**, including after restart, restore or an offline period, have each site's operations lead check the current incident list through the independent channel while exchange remains suspended. Reconcile local isolation, current membership and outstanding restrictions. An offline site's last roster may be obsolete. If a restriction or identity cannot be confirmed, keep exchange suspended and escalate. Local clearance at one hospital cannot authorize another hospital's reconnection.

After an approved decision, refresh **Recent decisions** and the roster. Confirm expected exchange status separately. A cleared case alone does not demonstrate a successful pull. Record the outcome and send the decision to other sites through the independent channel. The incident lead tracks unresolved clinical, privacy and operational work after an EHIS case closes.

## Three-hospital tabletop exercise

For a repeatable application check, run `npm run test:exchange` with Microsoft Edge installed. It exercises temporary fictional sites, the incident register, continued charting, isolated recovery and both browser workflows. Use the results alongside a separate staff exercise to assess coordination and response times.

Use fictional hospitals A, B and C, a facilitator and named role players. Prepare a fictional chart with an earlier entry from C and a local decision that references it. Agree on an independent simulated contact channel and assign a timekeeper. If using the application, use separate test installations. Mark actions discussed without demonstration as **discussed only**.

**Proposed exercise targets only.** Allow 15 minutes from the facilitator's isolation decision to each online site's confirmed local isolation. Allow 30 minutes from each notice to that recipient's acknowledgement. Measure separately per site. Record actual times and missed targets, including unavailable sites. EHIS does not enforce these deadlines. Hospitals must agree on operational limits before [independent assessment](external-assessment.md).

| Facilitator prompt | Team response | Evidence to collect |
| --- | --- | --- |
| C is suspected of compromise. A shared membership decision is pending. | A and B independently isolate C and notify their respective contacts. | Decision and isolation times, IDs and local references from both sites |
| One contact has not acknowledged. A clinician needs outside information. | Escalate the outstanding receipt. Review existing information from C while A and B continue local care and permitted exchange with each other. | Contact attempts, source references, clinical owner, chart read and note or order saved locally, A–B exchange result |
| B was offline for an update. | B confirms active restrictions independently before reconnecting. Compare the last known and current decisions. | Handoff owner, restriction check, any discrepancy and resolution |
| The investigation clears C. | Complete receipts and clinical review, then follow the false-alarm branch. | Investigation and separate clearance references |
| In a **separate case**, compromise is confirmed. | Complete the confirmed branch using the reviewed replacement. Keep the original excluded. If evidence is unavailable, stop with the case open. | Independent review, replacement ID, readmission decision and status at each site |

At shift change, record the case reference, current status by site, last verified UTC time, pending contacts, clinical follow-up, privacy decisions, next action, owner and deadline. At debrief, assign a correction and retest date to each gap. Keep exercise evidence separate from the independent assessor's decision.

### Evidence handoff

Keep the candidate build and configuration, UTC exercise window, fictional site roles and results together in the restricted exercise record. Include the output of `npm run test:exchange` and the JSON from `npm run --silent ops:rehearse-recovery`. Record a failed or incomplete run and subsequent correction separately. The automated exercise deliberately excludes one later note when restoring the earlier backup. Document how the exercise team accounts for that gap before clinical resumption.

For each site and role, link its isolation confirmation, [independent restore and reconciliation](disaster-recovery.md#restricted-exercise-record) and clinical handoff to the [local evidence index](external-assessment.md#local-evidence-index). Keep application timings separate from observed team response, service recovery and actual loss. Leave independent results pending until the assessor reports them.
