# EHR style guide

Every view of the EHR is built from the same small set of patterns in `style.css`. A new view uses these classes before it adds its own; a workstream stylesheet (for example `or-icu.css`, `patient-case.css`) only adds what is specific to its views.

## Design decisions

- **Uniform across modules.** The same kind of element looks and behaves the same in every module: an in-place edit is always the hoverable value with the pencil icon (`.inline-edit`), every Edit / Change / Correct / Amend button starts with the pencil icon, every Add button with the plus icon, every dialog has the same footer, error box and patient identity line.
- **Reuse, never duplicate.** A function that exists in one module is reused by the others, not copied. Building blocks live in `views.js` (`h`, `r`, `icon`, `field`, `select`, `footer`, `errorBox`, `showError`, `sectionHeader`, `actionMenu`, `menuItem`, `menuGroup`) and in the helpers `app.js` passes to each module (`openDialog`, `saveChange`, `patientIdentity(patient)`, `timeField`); a module keeps a local helper only when it does something the shared one does not, and then says why.
- **The main content gets the space.** The most important element of a view takes up most of the screen, and the whole data area is in view where it can be. Show as much as can be grasped at once: several entries side by side or one after another in full (for example 3–5 notes readable without opening each), not one item at a time behind a click.

## Tokens

Use the paired light and dark colours on `:root` in `style.css`. The staff profile sets the screen colour scheme. Print uses the light palette. Use `--page`, `--surface` and `--surface-alt` for backgrounds, `--text` and `--muted` for text, and `--line` for borders. Use `--accent` for links and focus, `--on-accent` for text on a solid accent, and `--accent-soft` with `--accent-border` for selections. Use the same `--chart-*` tokens for SVG series and their legends.

Pair status text with its corresponding background, such as `--danger` with `--danger-soft`. Keep text on every badge. Use `.badge.teal` for done or normal, `.badge.amber` for pending or attention, `.badge.neutral` for inactive or cancelled, and red (`.badge.red`, `.pc-chip.red`) for critical alerts.

Type is Inter or the system sans-serif. Sizes are in `rem`, so they follow the browser zoom and the operating-system scaling; the root size grows slightly on wide screens (`patient-case.css`) and icons (`.icon`) are sized in `rem` with it.

## Layout

- **Work area**: sidebar with work areas, a top bar with the selected patient (or the page title) and the signed-in user, then the view. The patient takes two rows: name, age and sex, code and location on the first; badges, alert icons and configured field chips on the second (on a phone that row scrolls sideways). The signed-in user stays on the first row.
- **View actions**: an action belongs in the header of the panel it acts on, not in a row above the view. Keep the few used on most visits visible; occasional ones (labels, history, export, calculators) go in the panel's **More** menu (`actionMenu`). The patient chart has one action row: the visit menu, the written summaries, Discharge and care transitions, and Add medical history on the left; New entry, New order and More on the right.
- **Menus**: every row has one look (`menuItem`): label on the left, its state on the right, an optional leading icon. Never mix links and buttons in a menu. Long menus are grouped under headings with `menuGroup`; don't nest a second More menu.
- **One way in**: when one entry point already covers an action (the unified New order catalogue has lab tests, imaging and consultations), don't add a second button for it.
- **Visit context**: choose the viewed visit in the main chart's visit menu. Patient tabs retain that selection without repeating a visit-selector toolbar.
- **Compact shared controls.** Use the shared panel header and action rows so titles and buttons wrap together. Patient tabs scroll within a single row at every screen width. Every tab or filter row that scrolls sideways (page tabs, patient tabs, segmented switches) fades on each side that hides more and shows no scrollbar; the shared rule is next to `.view-tabs` in `style.css`. Menus use the shared popover so a card cannot clip its actions. Empty states use one short line rather than a second padded body.
- **Card spacing**: cards on a page sit 12 px apart (8 px compact, 18 px spacious), whether they are in a `.stack` or placed straight in the workspace. Don't add per-view margins between cards.
- **Page heading and tabs**: a work area page has no heading row of its own.
  1. The page title takes the top bar's top-left place (`pageHeading` or `heading()`); there is no subtitle. In a patient chart the top bar shows the patient and the chart tabs name the view.
  2. A switch that changes the whole page, such as sections (Teamwork, Operations, Administration) or a page-wide scope (Tasks or Patient list: mine, ward, all), is one `viewTabs` bar directly below the top bar. It is left-aligned, as wide as its tabs and always one row with every tab visible: no overflow menu, no second row. Keep to about six tabs with labels of one or two words, so the row fits a 1280 px window in Estonian. When space is short the tabs squeeze evenly and their labels wrap onto two lines inside their tabs; only when that isn't enough (a phone) does the row scroll sideways, like the patient tabs, with the open tab in view and a fade on each side that hides more tabs. Every tab starts with an icon from the shared set in `views.js`, distinct within its bar; the same meaning keeps its icon across bars (person for mine, bed for the unit, list for all, chart for statistics). The icons hide below 1100 px. A page has at most one tab bar. A ward picker takes the same place.
  3. Page-level actions sit to the right of the tab bar, or alone on the right when the page has no tabs. They keep that place while the tabs squeeze, and move to the row below only when the tabs cannot squeeze further. An action for one tab only goes in that tab's panel header, so the tabs don't move when the user switches.
  4. A switch inside a panel, such as List/Day/Week, Graphic/Table, a time range or the ward layout or list, is a `.segmented` control in that panel's header or toolbar. When one tab holds two full views (Administration → Staff: Staff, Roles), their `.segmented` switch sits at the right of the tab row and the panels drop a title that would repeat it; never add a second bar under the tabs. Short related lists share one page instead (Administration → Patient safety: incidents and possible duplicates).
- **Side columns**: cards built with `sectionHeader(title, actions)`. Leave out an empty card unless it offers an action.
- **Overviews say what it means**: group values by what matters (worsening, improving) instead of showing a table the reader has to interpret. The full table is one click away.
- **Panels**: `.panel` with a `.panel-header` (an `h2` and an optional one-line `p`), then content. Lists inside panels use `.encounter-list` with `.encounter-item` rows (bold heading, one muted detail line) or `.work-task-list` with `.work-task` rows.
- **Tables**: inside `.table-scroll`; header cells are short nouns; actions are text buttons in the last column.

## Buttons

- Give every icon-only button a translated `aria-label`. Use `.icon-button` for standard actions. The shared tooltip shows the label on hover and keyboard focus. Set `title` for a more specific description or shortcut. Escape dismisses the tooltip. On touchscreens, aim for a 44 × 44 CSS pixel target while keeping the icon itself compact.

- Use `addButton(label, attributes)` for standalone actions that start an addition, including in panel headers, toolbars, empty states and dialogs. It renders a white outlined button with a leading plus. New entry uses this same button in the chart and Documentation. Specialty actions show just the record type and include the action in their accessible name.
- Use a filled blue `.primary-button` for the main action that completes the task (Save, Add, Confirm). Use at most one per dialog or form. Keep the plus off filled buttons, even when the final action is called Add.
- `.secondary-button`: other actions next to it (Cancel, Revision history, filters that toggle).
- Use `.text-button` for compact actions within a list, menu or field group. Inline add actions still start with a plus. `actionMenu` adds the downward chevron to More.
- `.segmented` with `aria-pressed`: switching between views of the same data (List / Day / Week).
- Destructive or irreversible actions ask for a reason or a confirmation in a dialog and are recorded in the revision history.

## Dialogs

Opening another card in the same context adds a back arrow to the sticky header. Back and Cancel restore the previous card, including its inputs and scroll position. The close icon dismisses the entire dialog. For a redraw such as a filter change, pass the same stable fifth argument to `openDialog` on each render (for example, the rendering function). Distinguish different records with their IDs. Close the dialog on save before opening a fresh record.

`openDialog(title, body, footer, eyebrow)` builds every dialog: an eyebrow naming the area, the title, the body, and a footer with the secondary actions first and the primary action last. Forms inside dialogs have an id and the submit button points at it with `form="…"`. Errors appear in a `.dialog-error` box (`role="alert"`) above the footer and keep the user's input. A dialog about one patient starts with the patient identity line only when the top bar does not already name that patient (Tasks, lists, boards, staff worklists). Always call `patientIdentity(patient)`: it leaves the line out by itself when the header shows the same patient.

## Forms

- `label.field` wraps the label text and its control, so labels are always fully visible and wrap instead of being cut off. Two or more short fields sit in a `.field-grid`.
- Selects are wrapped in `.select-wrap`. Checkboxes use `label.check-row`; multiple choices use `.choice-list`.
- Growing lists of rooms, locations, resources, encounters and catalogue entries use `searchableSelect` from `views.js`, or `data-searchable` on a native select. The shared search shows at most 20 matching results, supports keyboard selection and multiple-choice chips, and keeps the caller's eligible options and disabled states. The ordinary `select` helper also enables search for lists of 15 or more options. Small fixed enums stay native; existing specialized searches opt out with `data-native-select`.
- Staff and other search suggestions, including result counts and empty states, open in the shared anchored popup. Opening or filtering suggestions must not move neighboring controls or page content; popups stay visible outside scrollable dialogs and tables.
- Dates and times use the shared `date-input.js` picker buttons and support day-first typing (`pp.kk.aaaa tt:mm` in Estonian, `DD/MM/YYYY hh:mm` in English). Clock pickers always offer hours `00–23` and minutes `00–59`, independently of browser or system locale. Use `timeField` for date and time, `type="date"` with the `inputValue` reader for dates, and `type="time"` for clock times. Study scheduling uses `studyTimeFields`: it starts at the earliest free slot and its calendar greys out dates without free times. The enhancement preserves localized text and ISO values at the API boundary.
- Calendars reuse `calendarNavigation` and `handleCalendarNavigation` from `scheduling.js` for date entry, Today, period navigation and month jumps; `calendarDays` defines day, Monday–Sunday week and month ranges. Outpatient, radiology/procedure, operating-room, oncology, medication, bed and staff calendars keep their own records, resources, views and booking rules.
- Visual timetable views use `schedulingTimetable`: a time axis, resource or date columns, and booked, free and blocked entries. The outpatient week overview, booking/moving dialogs and study calendars share this renderer. `appointmentTimeFields` adds an inline month calendar, resource columns, clickable free cells and selected-time feedback; its hidden input retains the canonical value. Call `syncAppointmentTime` after programmatic selection changes. Free-time choices never use a dropdown. Timetables grow vertically with the page. Outpatient week and month views keep day columns wide enough for appointment actions and use a single sticky scrollbar above the table. The week view loads adjacent weeks as they enter the viewport. The mobile day strip follows the visible date. Month scrolling stays within the selected month.
- A date change keeps the booking draft and prefers the selected resource and clock time when available. Dragging an appointment to a free cell goes through the same domain checks, versioned save and history as Change time; warnings require confirmation before saving. Keep the explicit Change time action available for keyboard and touch use.
- Editable details are edited in place: the value is a button with a pencil icon (`.inline-edit`) that opens the row's editor, with Cancel and Save below it.
- Only one inline medication editor is active at a time; other changes wait until Save or Cancel. Editing a medicine search clears its selected medicine and dependent fields until a result is selected again.
- Patient search and selection use `patient-search.js` over the caller's eligible records. Reuse its search field/picker and identity labels instead of rebuilding name-only selects. Search accepts names, birth dates, identification codes and record/case numbers; filtering never expands access.
- Staff selection uses `staff-search.js` over the caller's eligible people: search by name or role, select one person or multiple named chips. Pass a filtered list to limit a field to physicians, nurses, a care team or any specific personnel subset; search and submitted values stay within that list. Reuse it for assignments, recipients, personnel filters and configured staff fields. The calendar owner is already assigned and is excluded from additional staff; only people who must also attend belong there.
- The browser checks a form before sending it with the same rule function the server uses, so a refusal reads the same in both places.

## Language

Every visible string is English in the source and passes through `t()` (interface) or `recordText()`/`r()` (record values); its Estonian text lives in an `ehr/locales-*.js` file. Text the user typed is shown as typed. `npm run test:ehr` fails on untranslated text.

## Narrative formatting

Long clinical narrative fields opt in with `data-rich-text` on their textarea. The shared editor offers Visual and Markdown modes; the original textarea remains the canonical Markdown value used by save handlers and validation. Normal text, headings, bold, italics and flat bullet/numbered lists are supported. Programmatic template or dictation updates assign the same textarea value. Short reasons, imports, code/configuration fields and read-only conflict source stay plain.

Render narrative values with `richText(value)` from `views.js`, in a block container. It delegates to the safe restricted Markdown renderer in `rich-text.js`; raw HTML, links and images are never interpreted. Use `plainText(value)` for search, snippets and plain external messages. JSON storage, audit revisions and conflict editing retain the exact Markdown. Never pass rich content through a general HTML escape helper and then parse it again, or replace `h()`/`r()` globally.
