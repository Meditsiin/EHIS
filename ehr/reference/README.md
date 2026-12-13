# Estonian clinical reference data

Open **Help → Reference data** or **Administration → Catalogues → Reference data**. In Estonian, look for **Koodiloendid**. Select a code system and search by code, abbreviation or words in the term. The link above the results opens the source. Your search goes to the EHIS server. Publishers receive no search requests.

Each server process uses one reference source. Sample mode uses five small lists and fictional medicine packages. Full mode uses the imported snapshot for lab, imaging, procedure, surgery and tariff pickers. Configured forms, order sets and existing records can still refer to local identifiers. The optional full snapshot from 12 December 2026 contained 80,969 entries across 102 lists. The count includes headings and categories. These are reference entries, and only some are used for orders. Patient records, staff, hospitals and their schedules remain fictional. The demo has no connection to live patient services.

| Source | Coverage and use |
|---|---|
| [TEHIK RHK-10 11.0.0](https://teabekeskus.tehik.ee/et/loendid/rhk10/11.0.0) | 37,494 active entries. The diagnosis, surgery and prescription searches offer 37,205 codes after excluding ranges. Try `A009` or `klassikaline koolera`. Retired entries such as A90 are excluded. |
| [TEHIK NCSP 11.0.0](https://teabekeskus.tehik.ee/et/terminoloogiastandardid/ncsp) | 8,955 active entries including 7,722 five-character procedure codes. Operation notes accept multiple secondary codes. Z qualifiers are secondary only. An NCSP code alone does not determine a price. |
| [TEHIK RFK 1.0.0](https://teabekeskus.tehik.ee/et/terminoloogiastandardid/rfk) | 1,614 active entries. Shared rehabilitation plans accept functioning categories such as d450 alongside the written assessment. |
| [Ravimiregister human ATC](https://www.ravimiregister.ee/?pv=PublicDownloads) | 5,898 categories and substances. The allergy editor suggests coded terms while retaining free text. Prescribing still uses the configured formulary. |
| [ELHR](https://elhr.digilugu.ee/data/algandmedList.html) | 6,184 entries. 4,459 include a LOINC identifier with a common or short name. Entries without that pair use an ELHR identifier. The reference browser retains every entry. Both order searches accept names, aliases and codes. In full mode the ELHR list supplies orderable tests, with structured forms for mapped entries including 25 antibody screens. Unmapped entries use a separate demo order and a text report with no inferred specimen, units or intervals. FHIR observations carry LOINC only for rows with a LOINC identifier. Quantities retain their original values and units alongside known UCUM codes. |
| [Other TEHIK lists](https://teabekeskus.tehik.ee/et/loendid) | 97 further lists include imaging, specialties, service codes, medicines, oncology, laboratory units, nursing, patient safety, administration and geographic classifications. See [the pinned releases](../../scripts/tehik-releases.json). |

The [SNOMED CT](https://teabekeskus.tehik.ee/et/terminoloogiastandardid/snomed-ct) view appears when an authorised subset is configured. The default list is empty. The server uses a saved hospital catalogue first, then the optional private file.

## Automatic tariff matching

In full mode, the billing screen and invoice service use the same crosswalk. Matched rows retain the clinical name and show the tariff description alongside the code and amount. The price comes from the TORU entry in force on the service date. A missing match or an out-of-date price leaves the row uncoded. The default billing rules block an invoice with an active uncoded row. A coder can use **Recode service** or **Void service** with a reason. Changes after invoicing use the existing correction workflow.

- **Labs** use exact ELHR or LOINC identifiers. The [SYNLAB Eesti provider table](https://synlab.ee/arstile/hinnakiri/?show=all) supplied 730 unambiguous links in the December 2026 private import. Without it, unmatched services need coding review. Additional explicitly named services include glucose and complete blood counts. For example, ELHR-4493 and ELHR-3174 identify the ANA and ANCA immunofluorescence panels. An unspecified antibody screen still needs review. Choose one of CBC, CBC-5Diff or CBC-5Diff-Ret. Searching by Hb or WBC finds the panels. The last choice replaces the previous count while retaining other tests. CBC and CBC-5Diff each generate one fee. CBC-5Diff-Ret adds one reticulocyte fee. Creatinine and eGFR share one order and one assay fee. Other eGFR formulas remain in the reference browser. Urine creatinine remains separate.
- **Imaging** uses the TEHIK exam or the documented local protocol. At reporting, enter the view count for a standard radiograph or the work units for a standard single-coil MRI. MRI also uses the recorded scanner strength. Leave the field blank for other protocols. Multi-region, supplemental and ambiguous charges need review.
- **Procedures** ordered by TORU code use that service directly. ECG, haemodialysis, spirography, gastroscopy and colonoscopy have links from local order IDs.
- **Operations** use the recorded primary and secondary NCSP codes, excluding qualifiers. The crosswalk limits matches to unique identical descriptions and explicit pairs. The clinical code stays on the operation. Explicit local HIF codes, direct tariffs and manual billing corrections take precedence.

These associations are demo assumptions. They do not establish national reimbursement eligibility. Local sample mode and research sponsor contracts retain their configured rates. Existing demo events without a source identifier retain the previous demo coding behaviour.

With permission to use the provider data, save the full table as HTML outside Git and run `python scripts/import-lab-tariffs.py path/to/table.html` with the full EHIS snapshot present. Check the generated `.local-data/ehis-lab-tariffs.json` against the source release and restart EHIS. The importer skips conflicting, composite and unknown identifiers. It stores no provider names of tests, patient data or prices. Run `npm run test:fast -- tests/ehr-tariff-links.test.mjs` in full mode before deployment.

## Local labels and versions

TEHIK supplies Estonian terms and only some English designations. The demo retains its familiar bilingual labels and nine additional scenario codes outside this RHK release. The reference browser shows the national wording. The chart uses the local entry when configured, including its release and validity dates. A validity gap blocks that code. Removing a local override exposes the national entry again if present. Saved diagnoses retain their recorded names and release. Note suggestions still use the small reviewed set of phrases.

## Refreshing the data

Follow the [import instructions](../../THIRD_PARTY_DATA.md#local-use). The command `npm run references:refresh` downloads all lists, tariffs and medicines into a single ignored file in `.local-data/`. Set `EHR_CATALOGUES=full` before starting the server or running the full catalogue tests. Full mode keeps the snapshot on the server and returns only matching pages and the entries used by the current workspace.

Review new versions in `scripts/tehik-releases.json` alongside the dates in `scripts/import-demo-catalogues.py`, retired concepts, lab mappings and local overrides. Run `node --test tests/ehr-terminology.test.mjs tests/ehr-diagnoses.test.mjs tests/ehr-demo-catalogues.test.mjs tests/ehr-orders.test.mjs` before deployment.

## Data notices

These extracts retain their respective publishers' terms. Review those terms before redistribution. The application code licence does not grant additional rights in the source classifications.

ATC attribution goes to the [WHO Collaborating Centre for Drug Statistics Methodology, Oslo, Norway](https://atcddd.fhi.no/copyright_disclaimer/). RHK-10 and RFK are Estonian editions of [WHO classifications](https://www.who.int/about/policies/publishing/copyright) distributed by TEHIK. Review the [data sources and terms](../../THIRD_PARTY_DATA.md#sources-and-notices) before enabling full access.

This material contains content from LOINC (http://loinc.org). LOINC is copyright © Regenstrief Institute, Inc. and the Logical Observation Identifiers Names and Codes (LOINC) Committee and is available at no cost under the license at http://loinc.org/license. LOINC® is a registered United States trademark of Regenstrief Institute, Inc.

UCUM codes are provided by Regenstrief Institute, Inc. and the Unified Code for Units of Measure Organization. See the [UCUM specification and licence](https://ucum.org/).
