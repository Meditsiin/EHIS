## What and why

<!-- What changes, which requirement or issue it serves. -->

- [ ] I have authority to submit my contribution under PolyForm Noncommercial 1.0.0 with the EHIS Professional Services permissions described in [CONTRIBUTING.md](https://github.com/Meditsiin/EHIS/blob/main/CONTRIBUTING.md).

## Risk

<!-- Data exposed or changed, rights affected, migrations, how to roll back. Low / medium / high. -->

<!-- Reference the clinical owner's decision for changes to clinical work. For open findings, reference the restricted exception record and expiry date under docs/security.md section 3. Keep sensitive details out of this PR. -->

## Security checklist

- [ ] New reads and writes of patient data go through the care-relationship check (`canRead`) and a right from `ehr/permissions.js`.
- [ ] Inputs are validated at the API (`fields`, `text`, module validators); SQL is parameterised; output is escaped with `h()`.
- [ ] No inline script, `eval` or new external resource (the content security policy forbids them).
- [ ] Changes to saved data are audited; disclosures (print, export, transfer) are logged with the recipient.
- [ ] Error messages shown to people contain no internal details.
- [ ] All environments, tests and examples use fictional data only. The change contains no secrets, keys, certificates or real personal data.
- [ ] I checked whether this change affects single-hospital compromise containment (docs/security.md, section 4). I listed any affected outcomes and required reassessment under Risk.
- [ ] New dependencies have a documented reason, licence and maintenance status. For dependency changes, I regenerated the inventory with `npm run sbom`.
- [ ] Visible text is in English and Estonian.
- [ ] Tests cover the refusal paths, not only the happy path.

## Tests

<!-- List commands and results. For a release, link the completed checklist from docs/security.md section 3, including npm run test:full and manual review evidence. -->
