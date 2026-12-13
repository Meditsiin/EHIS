# Maintaining the EHIS workflow guide

Edit the Estonian procedures under [workflows](workflows/). Help and chat read the same files. Keep [Kasutusjuhend](kasutusjuhend.md) for orientation and reference. The examples in [scenarios.md](workflows/scenarios.md) connect roles and handoffs across several procedures.

## Coverage by area

Task numbers follow the 26 September 2026 clinical test workbook, in the order of its 192 tasks (header excluded). The 11 functional requirements chapters supplied additional topics. The links show where to maintain each topic. An ID indicates a relevant guide, without certifying a demo result, every exception, or conformance to a requirement.

| Guide | Primary clinical task numbers | Functional requirements chapters |
| --- | --- | --- |
| [Registration and admission](workflows/admission.md) | 1–23, 159–162, 172–175, 183–188 | 1 Software, 3 User interface, 8 Emergency, 9 Administration |
| [Chart, nursing and teamwork](workflows/clinical.md) | 24–43, 76–84, 114–118, 140–145, 163–165, 189–192 | 3 User interface, 4 Observation and treatment, 5 Nursing, 6 Specialties |
| [Orders, medication and blood products](workflows/orders.md) | 44–75, 106–107 | 2 Interfaces, 4 Observation and treatment, 6 Specialties |
| [Specialties](workflows/specialties.md) | 85–105, 108–113, 119–122, 146–147, 166–171 | 2 Interfaces, 6 Specialties, 7 Theatre and intensive care |
| [Transfer, discharge and death](workflows/discharge.md) | 123–139 | 3 User interface, 8 Emergency, 9 Administration |
| [Portal, exchange, billing and administration](workflows/administration.md) | 148–158, 159–162, 172–182, 189–192 | 1 Software, 2 Interfaces, 9 Administration, 10 Billing, 11 IT |

Use the clinical, usability, complex case and lifecycle review reports to identify gaps. The hip fracture, dialysis and oncology simulations informed the cross-role examples. Check current forms, permissions and saved states before adding a step. Keep infrastructure controls and deployment procedures in the technical documentation.

## Adding a procedure

1. Choose one group under a `##` heading. Give the procedure a short, unique `###` heading.
2. On the next line write `<!-- 24,25 | new entry uus kanne -->` with the applicable task numbers and English and Estonian search terms. Use `-` for an additional example. Keep private workbook text, case details and review findings out of these files.
3. Write three to six numbered steps. Start with the actual entry point, use bold for controls, and identify any permission, confirmation, handoff or unsupported option that changes the outcome. Keep each procedure under 140 words.
4. Register new files in `server/ehr-workflows.mjs`. Restart the server to rebuild the chat index. Run `node --test tests/ehr-workflows.test.mjs tests/ehr-ops.test.mjs tests/ehr-ai.test.mjs tests/release-files.test.mjs`. Add representative questions for new or ambiguous tasks.
