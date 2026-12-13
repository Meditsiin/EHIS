# EHIS independent recovery runbook

**Fictional data only.** This exercise checks whether one site can restore its own data without another hospital. [Clinical acceptance](security.md#single-hospital-compromise-containment) requires independent evidence for the actual deployment and separate legal approval.

## Objectives and ownership

The following are proposed practice limits for a small teaching installation. The deploying hospital's clinical lead and operations lead must agree on limits for each service, including emergency care, before assessment. Record downtime procedures and the maximum safe duration of each with the clinical lead. A technical recovery time alone cannot establish clinical safety.

| Measure | Proposed exercise limit | How to measure |
| --- | --- | --- |
| Recovery time objective (RTO) | 4 hours | From the first loss of local service until staff can sign in, read charts, save orders and notes, and the clinical lead permits resumption. Include staff response and infrastructure setup. |
| Recovery point objective (RPO) | 1 hour | From the latest confirmed recoverable write to the interruption. Report the actual missing transactions as well as elapsed time. |
| Isolation of a partner | 15 minutes for the fictional exercise | From the incident decision to confirmation that exchange has stopped at each site. Agree on operational limits separately. See the [incident exercise](hospital-incident-response.md#three-hospital-tabletop-exercise). |

Operations owns the backup schedule, storage and verification results. A separate designated custodian must be able to recover the matching key versions. The incident lead coordinates the outage and communications. The clinical lead owns reconciliation and permission to resume care. Record named deputies and independent contact methods outside EHIS.

## Run the automated exercise

From the repository root, with the supported Node.js version installed, run the following command.

```sh
npm run --silent ops:rehearse-recovery
```

The command takes no options or paths. It uses `EHR_POSTGRES_URL` or the local PostgreSQL connection. All other installation settings are cleared. The script creates two isolated schemas, binds to loopback and has no peers. It stops the source installation and stages an offline copy of all tables and fixture files. Recovery then uses only that copy. The script removes the schemas and temporary files on normal completion or a handled failure. An interrupted process may leave a temporary directory and test schemas. The script includes generated fixture keys in its temporary copy only for this simulated exercise. Real recovery materials require separate custody.

1. A fictional clinician saves an entry, makes a verified encrypted backup, then saves a second entry.
2. The recovered installation opens the stopped site's snapshot. It must show the second entry. The exercise then deliberately chooses the earlier backup to check point-in-time recovery.
3. EHIS verifies the backup, restores the first entry and excludes the second. The exercise also verifies the safety copy of the newer state.
4. The clinician saves a new entry. After another restart the exercise reads it back and checks health and the integrity of the audit, chart access, security and synchronization logs.

Success produces JSON and exit status 0. A failed check exits with a nonzero status. Keep the report with the commit and host specification in the restricted exercise record. The report contains timings in milliseconds, encrypted bytes and check results. `recoveryPointAgeMs` measures age since the chosen backup began. `recoveryMs` measures local copying, startup, verification, restore, clinical read/write, restart and checks. Neither value certifies the operational RPO or RTO. No staff mobilization, external key recovery, hardware replacement, archive retrieval, clinical authorization or integration with other hospitals is simulated. The second entry is intentionally excluded from the restored state.

## Prepare independent recovery

- Identify the exact site, release, environment, database, backup directory and archive store using the [release checklist](security.md#3-change-release-and-incident-management). Confirm capacity for the database, backups, safety copy, temporary files and in-memory processing.
- The default hourly backup schedule leaves no margin for failures against a one-hour objective. Track the age of the latest verified copy in independent storage. Agree on a shorter effective interval or an alternative recovery mechanism before claiming the objective. Confirm coverage of both the clinical data and any separately retained state required to resume service.
- Keep a protected copy of the application version, a consistent stopped-site snapshot, archives, checkpoints and verified backups with their manifests outside the site's normal failure domain. Keep independent access to the matching key versions. Retain the versions needed by every recoverable copy. Treat copies held by partner hospitals as supplemental.
- Rehearse on separate infrastructure with representative generated volume before deployment, after changes to storage or identity management, and on an agreed schedule. Verify that staff can reach downtime forms and emergency contacts while EHIS is unavailable.

## Recover and reconcile

Start each recovering EHIS process with `EHR_EXCHANGE_HOLD=1` before it connects to partners. Check **System → Hospital exchange** for the hold. Local records remain available. Confirm outstanding incident decisions through the independent channel, apply local isolation where required and check them against the current membership record. Only restart without the hold after the operations lead authorizes reconnection. Check the first exchange results and outstanding restrictions. This option covers hospital exchange only. Manage other integrations separately.

1. **Declare the interruption.** Record the last confirmed write and the time service failed. Start the agreed downtime workflow and identify a person responsible for reconciling paper or queued entries. Preserve the affected state for review.
2. **Choose the recovery point.** Identify the latest trusted copy, its matching manifest, release and recovery materials. Record all known transactions after the cutoff. Escalate immediately if a limit is likely to be exceeded.
3. **Prepare the recovery site.** Keep exchange suspended. Stop the original writer before starting a replacement. For loss of a site or version rollback, restore a consistent PostgreSQL backup of the stopped site in an isolated environment, including its archive files and matching configuration. Follow the [backup and rollback instructions](security.md#3-change-release-and-incident-management). If the earlier release cannot enforce the exchange hold, keep the installation disconnected until operations can confirm all restrictions. The application backup alone does not recreate current permissions, audit history, holds or network membership.
4. **Choose whether to restore clinical data.** If the full snapshot is correct, leave it intact. For a required point-in-time change, use the same site configuration and paths on the isolated installation. List copies with `npm run ops:backup -- list`, then use `npm run ops:backup -- verify <name>`. Stop on any mismatch, unresolved hold or missing material. Only after approval of the overwrite and expected data loss, use `npm run ops:backup -- restore <name>`. Verify the resulting safety copy and retain its reference. See [restore semantics](security.md#storage-and-disclosure-limits).
5. **Validate locally.** Confirm the health endpoint, database integrity, log integrity, administrator settings, account status, consent, retention decisions, holds and archives. Check that the restored state respects all later restrictions using independent records. Resolve discrepancies before reopening. Have authorized staff validate sign-in, chart reads, order entry, note saving and persistence after restart with fictional cases. Record the technical readiness time.
6. **Reconcile and resume local work.** Compare the last verified recovered write with the interruption time to measure the recovery point. Review missing and duplicated entries with the clinical lead. Assign every discrepancy, including pending orders and results, to a responsible reviewer. Record the time the lead approves local resumption. Measure downtime from the interruption until local service is ready and clinically authorized.
7. **Authorize exchange separately.** Recheck the roster and isolation decisions before reconnecting. Complete any required [membership and readmission decisions](hospital-membership.md#removal-and-key-replacement). Record the operations lead's authorization, the time exchange resumed, the first exchange results and any continuing restrictions. Keep exchange suspended while a decision is pending.

### Restricted exercise record

Record the site, service, candidate version, dataset size, infrastructure and agreed limits. Use UTC for all times. Repeat the record for each service with its own objectives.

| Milestone | Time or measured result | Evidence and owner |
| --- | --- | --- |
| Outage started and last confirmed write before interruption | Pending | Pending |
| Latest recovered write and measured data-loss window against RPO | Pending | Pending |
| Missing or duplicate transactions and reconciliation | Pending | Pending |
| Local technical checks completed | Pending | Pending |
| Clinical lead authorized local service and measured downtime against RTO | Pending | Pending |
| Operations authorized reconnection after hold and restriction review | Pending | Pending |
| Exchange resumed, first results and continuing restrictions verified | Pending | Pending |

Record the operator, observers, copy and manifest references, verification results, failed checks, follow-up owner and retest date. Keep the record separate from patient data and recovery keys. A missed objective or missing confirmation stays open for [independent review](external-assessment.md).
