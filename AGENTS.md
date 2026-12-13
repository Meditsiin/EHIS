# Working on EHIS

EHIS is a bilingual electronic health record prototype for teaching and workflow demonstrations.
**Use fictional data only in every environment.** This includes imports, dictation, fixtures,
screenshots and examples. Never use real records, even with identifiers replaced. Keep credentials,
keys, database files and local configuration out of Git.

## Local development

- Use Node.js 22.13 or newer (CI uses 24) and PostgreSQL 17. Run `npm ci` on a fresh checkout.
- Run `npm run postgres:start` for local PostgreSQL, or set `EHR_POSTGRES_URL` to a dedicated database.
  See the [README](README.md) for Windows setup and upgrades.
- Run `npm run dev` and open <http://127.0.0.1:4173/> for staff or `/portal/` for patients.
- Edit source files in `ehr/` and `server/`. The build generates `dist/`. Preserve local state in `.local-data/`.

## Changing a workflow

- Start with the matching feature module in `ehr/`, its API handling in `server/ehr-api.mjs`
  and `server/ehr-*.mjs`, and the corresponding tests in `tests/`.
- Follow the [UI style guide](ehr/STYLE.md). Reuse helpers in `ehr/views.js`, dialog and save
  helpers from `ehr/app.js`, and shared styles in `ehr/style.css`.
- Write interface text in English with `t()` and add Estonian translations in `ehr/locales-*.js`.
  Use `recordText()` or `r()` for record labels and values. Preserve user-entered text as typed.
- Keep clinical dates in `Europe/Tallinn` and respect the shared live or fixed demo clock.
- Check patient access on the server with `canRead` and the relevant right from `ehr/permissions.js`.
  Audit saved changes and log the recipient of each print, export or transfer.
- Validate inputs at the API, parameterize SQL and escape plain text with `h()` when rendering HTML.
  Use `richText()` for formatted narratives. Avoid inline scripts, `eval` and external page resources.

## Design and usability

Design for a busy clinician comparing information and acting on it. Maximize useful information
per screen and minimize clicks and scrolling for common tasks. When a shared interaction is awkward,
fix the shared component and check its other uses. Aim for a complete, usable workflow.

### Layout and navigation

- Give the records most of the space. Show several notes in full in Documentation. Keep the event
  timeline compact and let users expand entries in place. Use available width and height before
  adding scrollbars. Let lab tables and flowsheets grow vertically to avoid scrolling on both axes.
- Remove repeated headings, counts, patient details, obvious instructions and empty status messages.
  Keep important warnings visible. Show brief, dismissible feedback for routine saves.
- Keep the patient header compact and stable, aiming for two rows on desktop. Keep vitals, NEWS
  and kidney function in predictable positions. Put conditional indicators after them, with details
  available on demand. Keep patient tabs on one line and sticky on desktop and tablet.
- In the sidebar, scroll only the navigation items. Keep the hospital and collapse control visible.
  Use short, specific names and distinct icons. Keep technical tools out of routine clinical views.
- Align labels, fields, buttons and icons. Leave enough space between them and check long Estonian
  labels for clipping, overflow and awkward wrapping. Use 24-hour time and decimal commas in Estonian.

### Actions and editing

- Give controls with the same purpose the same appearance, icon placement and behavior across modules.
  Reuse the shared icons and button helpers in `ehr/views.js`.
  - Start every Add or New button with a plus (`+`). Use `addButton` for outlined add actions.
  - End every button that opens a dropdown or menu with a downward chevron (`chevronDown`).
    Use `actionMenu` for More (`Veel`).
  - Start Edit, Change, Correct and Amend buttons with a pencil.
  - Use a chevron that changes direction to expand or collapse content. Reserve the plus for adding.
- Group related actions with the data they affect. Keep frequent actions visible and put occasional
  ones under More. Avoid repeated “Uus:” prefixes and duplicate ways to start the same task.
- Default to the signed-in user's role, unit and selected visit where appropriate. Choose the visit
  once on the main chart. Show dependent fields only when relevant. Reuse structured records when
  preparing summaries so users don't maintain a second copy of the same data.
- Support drafts for work that spans sessions. Let administrators test forms and scores before
  publishing. Avoid extra confirmation steps when saving already expresses the user's decision.
  Keep safeguards for destructive or irreversible actions.
- For inline edits, replace the value with its editor without moving adjacent fields or scrolling
  to the top. Use one set of Save and Cancel controls. Cancel in a subdialog returns to its parent.
- Keep the close icon visible as a dialog scrolls. Support outside-click dismissal for read-only
  cards and prevent scrolling the page behind them. Protect unsaved work. When access is revalidated
  successfully, preserve the current view, focus, scroll position and drafts.
- Reuse visual timetables across specialties while keeping each service's rules. Show availability
  before users choose a date. Let them change or cancel a booking where they see it, with a keyboard
  alternative to dragging.

### Search and selection

- Use the shared `ehr/patient-search.js` and `ehr/staff-search.js` controls with eligible records only.
  Use `searchableSelect` for other growing lists and native selects for short, fixed choices.
- Use placeholders for hints. Anchor suggestions to the field. Typing, loading, result counts and
  empty states must never resize a dialog, shift nearby controls or reset scrolling. In pickers,
  Tab or Enter selects the highlighted result or the first eligible match.
- For large catalogues, search on the server and load more results as users scroll until all matches
  are reachable. Keep filter headers visible. Support browsing by meaningful categories as well as
  searching by name or code.

### AI assistance

- Generate chart summaries on request. Focus on the clinical course, significant changes and open
  problems in one or two paragraphs. Use unobtrusive superscript references. Show the generation
  time and a refresh action. Let generation finish in the background and notify the user when ready.
- Keep chat open across view changes and make answers specific to the current view and user role.
  Give concrete steps using the actual UI labels. Require confirmation before taking actions that
  access another chart or change a record.

## Checking your work

Use the npm test scripts so the Node suite creates and drops a disposable PostgreSQL database.
The test account needs database creation privileges. Set `EHR_TEST_POSTGRES_URL` to use a separate test server.

- Add regression tests for changed behavior, including denied access and invalid input where relevant.
  Run focused checks with e.g. `npm run test:fast -- tests/ehr-i18n.test.mjs tests/ehr-i18n-coverage.test.mjs`.
- `npm run test:fast` skips slow cases. `npm test` runs the full unit and API suite.
- For UI changes, check English and Estonian on desktop and mobile. Use `npm run test:browser:ehr`
  for a smoke test or choose a feature script from [package.json](package.json). Browser checks use Microsoft Edge.
- Walk through the task in the UI as the intended role, including on tablet when layout changes.
  Try realistic volumes such as a busy ward, a long chart or hundreds of staff. Check what the role
  can see, how easily users can find the next action, and whether switching tabs loses work.
  Keep [workflow guides](docs/workflows/) concise and current when steps change.
- For dependency changes, document the reason, license and maintenance status and run `npm run sbom`.
- Report checks run, results and any gaps. Follow [CONTRIBUTING.md](CONTRIBUTING.md) and the
  [PR checklist](.github/pull_request_template.md). For releases, run `npm run test:full` and follow
  the [release checklist](docs/security.md#3-change-release-and-incident-management).
