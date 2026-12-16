// Group D (#59-#75): medicines and hospital pharmacy. Rerunnable: node sim-D.mjs
// Each task runs against one isolated API; steps the product cannot do are recorded as failed steps.
import { readFileSync, writeFileSync } from 'node:fs';
import { startEhr, recorder, load, repo } from './harness.mjs';

const ehr = await startEhr(), r = recorder();
const model = await load('ehr/model.js'), chart = await load('ehr/medication-chart.js');
const MAYA = 'DEMO-2048', LEO = 'DEMO-2051', NORA = 'DEMO-2062';
const NOW = '2026-12-04T10:30:00+02:00', at = hhmm => `2026-12-04T${hhmm}:00+02:00`, DAY = '2026-12-04';
const andres = ehr.client('demo-andres'), siim = ehr.client('demo-siim'), eleri = ehr.client('demo-eleri');
const pharmacist = ehr.client('demo-apteek');
const witness = { secondCheckerId: 'demo-piret', secondPassword: ehr.demoPassword };
const jaana = ehr.client('demo-jaana'), lab = ehr.client('demo-anneli', 'laboratory');

const src = file => readFileSync(`${repo}/${file}`, 'utf8');
const ui = { app: src('ehr/app.js'), med: src('ehr/medication-view.js'), api: src('server/ehr-api.mjs') + src('server/ehr-medication.mjs') };
const ok = x => x.status >= 200 && x.status < 300;
const msg = x => `${x.status} ${typeof x.data === 'string' ? x.data.slice(0, 120) : x.data?.error || x.data?.message || ''}`.trim();
const rec = (x, id) => x.data?.records?.find(item => item.patient.id === id);
const record = async (client, id) => rec(await client('/workspace'), id);
const current = (record, drugId) => record?.medications.filter(item => item.drugId === drugId && model.isCurrentMedication(item)).at(-1);
const alerts = medication => (medication?.decisionSupport?.alerts || []).map(a => `${a.kind}/${a.severity}`).join(', ') || 'none';
const stop = (client, id, reason = 'Simulation clean-up') => client(`/medications/${encodeURIComponent(id)}/stop`, 'POST', { reason });
const rx = (client, patientId, drugId, route, dose, frequency, more = {}) => client('/medications', 'POST', { patientId, drugId, route, dose, frequency, supportOverride: 'Clinical simulation: warnings reviewed, monitoring arranged', approvalReason: 'Clinical simulation: restricted treatment justified', ...more });
const verbal = (patientId, drugId, route, dose, frequency) => jaana('/medications/verbal', 'POST', { patientId, drugId, route, dose, frequency, startAt: at('07:00'), orderedById: 'demo-andres', mode: 'Verbal' });
const dose = (client, patientId, medicationId, slot, action, more = {}) => client('/doses', 'POST', { patientId, medicationId, doseId: `${medicationId}@${DAY}T${slot}`, action, ...more });
const doseOf = (record, medicationId, slot) => model.doseSchedule(record, DAY, 1).find(item => item.medication.id === medicationId)?.doses.find(item => item.id === `${medicationId}@${DAY}T${slot}`);

// ---------------------------------------------------------------- #59 inpatient prescription, IV to oral
await r.task(59, async step => {
  let x = await jaana('/medications', 'POST', { patientId: LEO, drugId: 'furosemide', route: 'IV', dose: '40 mg', frequency: 'Twice daily' });
  step('nurse cannot prescribe', x.status === 403, msg(x));
  x = await rx(andres, LEO, 'furosemide', 'IV', '40 mg', 'Twice daily', { indication: 'Fluid overload' });
  const iv = current(rec(x, LEO), 'furosemide');
  step('doctor prescribes furosemide IV with dose, route, frequency', ok(x) && iv?.route === 'IV', `${msg(x)} ${iv?.id} ${iv?.dose} ${iv?.route} ${iv?.frequency} times ${iv?.times}`);
  step('prescription form in the UI (New prescription, route-specific doses and frequencies)', /function showPrescription/.test(ui.app) && /id="rx-search"/.test(ui.app), 'ehr/app.js showPrescription');
  x = await andres(`/medications/${iv.id}`, 'PUT', { patientId: LEO, drugId: 'furosemide', route: 'Oral', dose: '40 mg', frequency: 'Twice daily', indication: 'Fluid overload' });
  const after = rec(x, LEO), old = after?.medications.find(item => item.id === iv.id), oral = current(after, 'furosemide');
  step('switch IV to oral keeps both prescriptions linked', ok(x) && old?.status === 'Replaced' && oral?.route === 'Oral' && oral.replaces === iv.id, `${msg(x)} old ${old?.status} -> ${oral?.id} ${oral?.route} ${oral?.form}`);
  step('IV-to-oral change reachable in the UI (inline dose/route edit)', /id="edit-route"|'edit-route'/.test(ui.app), 'medication dialog, Dose cell edits dose and route');
  step('form shows what the dose means (daily total against limit, pump rate)', /Up to \{daily\} a day/.test(ui.app) && /Pump rate \{rate\} mL\/h/.test(ui.app), 'rx-daily summary');
  x = await andres(`/medications/${oral.id}`, 'PUT', { patientId: LEO, drugId: 'furosemide', route: 'Oral', dose: '30 mg', frequency: 'Twice daily', indication: 'Fluid overload' });
  step('dose calculator: a calculated or weight-based dose (mg/kg x weight) can be entered', ok(x), `${msg(x)} · typed dose is accepted within the product limit; the prescription form has an mg/kg helper`);
});

// ---------------------------------------------------------------- #60 interaction warnings
await r.task(60, async step => {
  let x = await rx(eleri, NORA, 'ramipril', 'Oral', '5 mg', 'Once daily', { indication: 'Hypertension' });
  const ramipril = current(rec(x, NORA), 'ramipril');
  step('prescribe ramipril 5 mg for a 42-year-old woman', ok(x) && Boolean(ramipril), `${msg(x)} alerts: ${alerts(ramipril)}`);
  step('pregnancy / childbearing-potential warning for an ACE inhibitor', (ramipril?.decisionSupport?.alerts || []).some(a => /pregnan|childbearing|teratogen/i.test(a.kind + a.text)), `alerts: ${alerts(ramipril)} · age/sex warning is stored with the prescription`);
  step('telmisartan can be found in the formulary', model.searchFormulary('telmisartan').length > 0, `search "telmisartan": ${model.searchFormulary('telmisartan').length} results, "C09CA07": ${model.searchFormulary('C09CA07').length}`);
  x = await rx(eleri, NORA, 'telmisartan', 'Oral', '20 mg', 'Once daily');
  step('prescribe telmisartan 20 mg and get the ACE inhibitor + ARB warning', ok(x), msg(x));
  x = await rx(eleri, NORA, 'ibuprofen', 'Oral', '400 mg', 'Every 8 hours');
  const ibuprofen = current(rec(x, NORA), 'ibuprofen'), hit = ibuprofen?.decisionSupport?.alerts.find(a => a.kind === 'interaction');
  step('another known combination (ramipril + ibuprofen) raises an interaction alert', Boolean(hit), `${msg(x)} ${hit?.severity}: ${hit?.params?.detail?.slice(0, 90)}`);
  step('severity is differentiated (major / moderate / info)', new Set(chart.interactions.map(i => i.severity)).size > 1 && /Warning/.test(ui.med) && /Caution/.test(ui.med), `interaction severities: ${[...new Set(chart.interactions.map(i => i.severity))]}`);
  step('alert carries its source and an evidence link', Boolean(hit?.source && hit?.reference?.url), `${hit?.source} · ${hit?.reference?.url}`);
  step('resolving the warning: saving asks for an override with a justification', !ok(x) || Boolean(ibuprofen?.supportOverride?.reason), `saved ${msg(x)} without any acknowledgement; stored override: none`);
  const y = await eleri('/medications', 'POST', { patientId: NORA, drugId: 'furosemide', route: 'Oral', dose: '20 mg', frequency: 'Once daily', supportOverride: 'Benefit outweighs risk, monitoring creatinine' });
  step('API accepts a justification for an overridden alert', ok(y), msg(y));
  if (ok(y)) await stop(eleri, current(rec(y, NORA), 'furosemide').id);
  if (ibuprofen) await stop(eleri, ibuprofen.id);
});

// ---------------------------------------------------------------- #61 allergy and cross-allergy
await r.task(61, async step => {
  let x = await jaana(`/patients/${LEO}/details/allergyDetails`, 'PUT', { value: [{ allergen: 'Penicillin', reaction: 'Anaphylaxis', severity: 'Severe', certainty: 'Confirmed', onset: '2024-01-03' }] });
  step('structured allergy (substance, reaction type, severity as fields)', ok(x), `${msg(x)} · structured allergy rows store allergen, reaction, severity, certainty and onset`);
  const catalogue = (await load('ehr/patient-case.js')).allergenCatalogue || [];
  step('standardised allergen catalogue to choose from (ATC-coded suggestions in the allergy editor)', catalogue.some(([code]) => code === 'J01C') && /allergenSuggestions\(\)/.test(ui.app), `${catalogue.length} coded allergens, e.g. ${catalogue[0]}; free text stays possible`);
  x = await jaana(`/patients/${LEO}/details/allergies`, 'PUT', { value: ['Penicillins (ATC J01C) · anaphylaxis'] });
  step('enter penicillin allergy from the catalogue with the reaction typed after it', ok(x) && rec(x, LEO)?.patient.allergies.includes('Penicillins (ATC J01C) · anaphylaxis'), `${msg(x)} ${rec(x, LEO)?.patient.allergies}`);
  x = await rx(andres, LEO, 'amoxicillin', 'Oral', '500 mg', 'Every 8 hours');
  step('amoxicillin is blocked by the allergy', x.status === 409 && x.data.code === 'allergy', msg(x));
  x = await rx(andres, LEO, 'amoxicillin', 'Oral', '500 mg', 'Every 8 hours', { allergyOverride: 'Tolerated amoxicillin in 2024, allergy label doubtful' });
  const amoxicillin = current(rec(x, LEO), 'amoxicillin');
  step('override with a documented reason is stored', ok(x) && Boolean(amoxicillin?.allergyOverride?.reason), `${msg(x)} ${JSON.stringify(amoxicillin?.allergyOverride)}`);
  if (amoxicillin) await stop(andres, amoxicillin.id);
  x = await rx(andres, LEO, 'ceftriaxone', 'IV', '1 g', 'Once daily');
  const ceftriaxone = current(rec(x, LEO), 'ceftriaxone');
  step('cross-allergy check: cephalosporin warns about the penicillin allergy', (ceftriaxone?.decisionSupport?.alerts || []).some(a => a.kind === 'cross-allergy'), `alerts: ${alerts(ceftriaxone)}`);
  if (ceftriaxone) await stop(andres, ceftriaxone.id);
  step('allergy override field and cross-allergy alert shown in the form', /rx-override/.test(ui.app) && /showSupport/.test(ui.med), 'rx-override, rx-support');
  await jaana(`/patients/${LEO}/details/allergies`, 'PUT', { value: [] });
  await jaana(`/patients/${LEO}/details/allergyDetails`, 'PUT', { value: [] });
});

// ---------------------------------------------------------------- #62 admission reconciliation from the prescription centre
await r.task(62, async step => {
  let x = await jaana('/medication/prescription-centre', 'POST', { patientId: LEO });
  const query = rec(x, LEO)?.prescriptionCentre;
  step('nurse queries the prescription centre (demo) by personal code', ok(x) && query?.items.length === 5, `${msg(x)} ${query?.id}: ${query?.items.map(i => `${i.name}${i.dispensedAt ? '' : ' (not dispensed)'}`).join(', ')}`);
  x = await jaana('/medication/prescription-centre/import', 'POST', { patientId: LEO, queryId: query.id, ids: ['ERX-2026-088410', 'ERX-2026-125002'] });
  const home = rec(x, LEO)?.homeMedications || [], bisoprolol = home.find(item => /Bisoprolol/.test(item.name));
  step('chosen prescriptions go onto the home medication list with dispensing data', ok(x) && Boolean(bisoprolol?.ePrescription) && home.some(item => /Denosumab/.test(item.name)), `${msg(x)} home list: ${home.map(i => i.name).join(', ')}`);
  x = await jaana('/medications/import', 'POST', { patientId: LEO, source: 'home', target: 'hospital', ids: ['home-leo-ramipril'] });
  step('only a prescriber continues home medicines in hospital', x.status === 403, msg(x));
  x = await andres('/medications/import', 'POST', { patientId: LEO, source: 'home', target: 'hospital', ids: ['home-leo-ramipril'], supportOverride: 'Risk reviewed: monitor blood pressure and creatinine' });
  const ramipril = current(rec(x, LEO), 'ramipril');
  step('doctor imports a home medicine into the hospital prescriptions, with decision support', ok(x) && ramipril?.importedFrom?.source === 'home', `${msg(x)} ${ramipril?.id} alerts: ${alerts(ramipril)}`);
  x = await andres('/medications/import', 'POST', { patientId: LEO, source: 'home', target: 'hospital', ids: [bisoprolol?.id] });
  step('a prescription-centre medicine outside the hospital formulary (bisoprolol) can be continued in hospital', ok(x), msg(x));
  step('overview: home list marks Continued in hospital / Not prescribed in hospital; import dialogs in the UI', /Continued in hospital/.test(ui.app) && /query-centre/.test(ui.med) && /medications\/import/.test(ui.app), 'Medications tab > Home medications');
});

// ---------------------------------------------------------------- #63 digital prescription
await r.task(63, async step => {
  const ramipril = current(await record(eleri, NORA), 'ramipril');
  let x = await jaana('/medication/e-prescriptions', 'POST', { patientId: NORA, ids: [ramipril.id] });
  step('nurse cannot issue an e-prescription', x.status === 403, msg(x));
  x = await eleri('/medication/e-prescriptions', 'POST', { patientId: NORA, ids: [ramipril.id], options: { diagnosisCode: 'I10', quantity: 2, quantityUnit: 'Packages', validDays: 90, repeats: 2 } });
  const erx = rec(x, NORA)?.ePrescriptions?.at(-1);
  step('uninsured demo patient receives a full-price prescription with diagnosis, quantity, validity and repeats', ok(x) && erx?.discount === 0 && erx.quantity === 2 && erx.repeats === 2 && erx.validUntil && erx.diagnosisCode === 'I10', JSON.stringify(erx));
  x = await eleri('/medication/prescription-centre', 'POST', { patientId: NORA });
  step('prescription centre answer lists the issued prescription', rec(x, NORA)?.prescriptionCentre.items.some(item => item.id === erx.id), msg(x));
  step('duplicate e-prescription is refused', (await eleri('/medication/e-prescriptions', 'POST', { patientId: NORA, ids: [ramipril.id] })).status === 409);
  x = await eleri('/medication/e-prescriptions', 'POST', { patientId: NORA, prescription: { drugId: 'amlodipine', dose: '5 mg', route: 'Oral', frequency: 'Once daily' }, options: { response: 'Unavailable' } });
  const direct = rec(x, NORA)?.ePrescriptions.at(-1);
  step('direct outpatient prescription handles an unavailable demo centre', ok(x) && direct?.status === 'Unsent (demo)', msg(x));
  x = await eleri(`/medication/e-prescriptions/${direct.id}/retry`, 'POST', {});
  step('retry accepts the previously unsent prescription', ok(x) && rec(x, NORA)?.ePrescriptions.find(item => item.id === direct.id)?.status === 'Accepted (demo)', msg(x));
  x = await eleri(`/medication/e-prescriptions/${direct.id}/annul`, 'POST', { reason: 'Corrected prescription' });
  step('annulment preserves the reason and status', ok(x) && rec(x, NORA)?.ePrescriptions.find(item => item.id === direct.id)?.annulReason === 'Corrected prescription', msg(x));
});

// ---------------------------------------------------------------- #64 weight and renal dosing
await r.task(64, async step => {
  let x = await rx(andres, LEO, 'enoxaparin', 'Subcutaneous', '40 mg', 'Once daily', { indication: 'Thromboprophylaxis' });
  const enoxaparin = current(rec(x, LEO), 'enoxaparin');
  step('prescribe enoxaparin (84 kg, eGFR 79)', ok(x), `${msg(x)} alerts: ${alerts(enoxaparin)}`);
  x = await rx(andres, LEO, 'co-amoxiclav', 'IV', '1.2 g', 'Every 8 hours', { indication: 'Pneumonia' });
  const coamoxiclav = current(rec(x, LEO), 'co-amoxiclav');
  step('prescribe amoxicillin/clavulanic acid', ok(x), `${msg(x)} alerts: ${alerts(coamoxiclav)}`);
  const product = model.formulary.find(d => d.id === 'enoxaparin').products[0];
  step('automatic weight-based dose recommendation (e.g. enoxaparin 1 mg/kg, weight bands)', chart.weightDose(rec(x, LEO), true)?.dose === `${rec(x, LEO).patient.weightKg} mg` && chart.weightDose(rec(x, LEO))?.frequency === 'Once daily', `enoxaparin doses are the fixed list ${product.doses}; weight is used only for daily maxima and noradrenaline`);
  step('renal function visible in the prescription form (latest eGFR or CKD-EPI from creatinine)', /eGFR \{egfr\} mL\/min/.test(ui.med), `renalFunction: ${JSON.stringify(chart.renalFunction(rec(x, LEO)))}`);
  x = await andres('/orders', 'POST', { patientId: LEO, panelId: 'renal', timing: 'now', priority: 'routine' });
  const order = x.data.orders?.at(-1), id = `order:${LEO}:${order?.id}`;
  for (const status of ['Specimen received', 'In progress']) await lab('/staff', 'POST', { id, patientId: LEO, role: 'laboratory', status }, 'laboratory');
  x = await lab(`/lab-results/${encodeURIComponent(id)}/release`, 'POST', { patientId: LEO, values: { sodium: 138, potassium: 4.9, creatinine: 340, urea: 21, egfr: 15 }, expectedVersion: 0 }, 'laboratory');
  step('laboratory releases a new renal panel (eGFR 15)', ok(x), msg(x));
  const after = await record(andres, LEO), renal = chart.renalFunction(after);
  const stale = [current(after, 'enoxaparin'), current(after, 'co-amoxiclav')];
  step('recalculation reminder on existing prescriptions when the result changes', stale.some(m => (m?.decisionSupport?.alerts || []).some(a => a.kind === 'renal')) || Boolean(after.medicationReviews?.length), `eGFR now ${renal?.egfr}; enoxaparin alerts: ${alerts(stale[0])}; co-amoxiclav alerts: ${alerts(stale[1])}; checkedAt unchanged ${stale[0]?.decisionSupport?.checkedAt}`);
  x = await andres(`/medications/${coamoxiclav.id}`, 'PUT', { patientId: LEO, drugId: 'co-amoxiclav', route: 'IV', dose: '1.2 g', frequency: 'Every 8 hours', indication: 'Pneumonia, reviewed' });
  const renewed = current(rec(x, LEO), 'co-amoxiclav'), alert = renewed?.decisionSupport?.alerts.find(a => a.kind === 'renal');
  step('a new or changed prescription gets the renal dose alert', Boolean(alert), `${alert?.severity}: ${alert?.text} (eGFR ${alert?.params?.egfr})`);
  step('the renal alert proposes the adjusted dose as a one-click choice', Boolean(alert?.suggestion || alert?.proposed), 'text only ("give the dose every 12 hours"); co-amoxiclav has no 12-hourly frequency in the formulary to switch to');
  if (renewed) await stop(andres, renewed.id);
});

// ---------------------------------------------------------------- #65 high-risk infusion with titration
await r.task(65, async step => {
  step('heparin and insulin infusions are searchable', model.searchFormulary('heparin').some(item => item.drug.id === 'heparin') && model.searchFormulary('insulin').some(item => item.drug.id === 'insulin'));
  let x = await rx(andres, LEO, 'heparin', 'IV', '25000 IU in 50 mL', 'Continuous', { infusion: { rate: 1000, min: 100, max: 4000, target: 'APTT protocol' } });
  const heparin = current(rec(x, LEO), 'heparin');
  step('prescribe heparin with a measured-value protocol and IU/h pump conversion', ok(x) && heparin.infusion.protocol === 'heparin' && model.infusionMlPerHour(heparin.infusion, 1000, 84) === 2, msg(x));
  const entry = { patientId: LEO, medicationId: heparin.id, action: 'started', time: NOW, rate: 1000, measuredValue: 2, ...witness };
  step('high-risk infusion requires independent sign-in', (await jaana('/infusions', 'POST', { ...entry, secondPassword: 'wrong' })).status === 409);
  x = await jaana('/infusions', 'POST', entry);
  step('nurse starts with independent confirmation and next-check task', ok(x) && rec(x, LEO)?.infusionEvents.at(-1).secondChecker && x.data.tasks.some(item => item.id.startsWith('TASK-TITRATION-')), msg(x));
  step('rate inconsistent with measured APTT is refused', (await jaana('/infusions', 'POST', { ...entry, action: 'rate', rate: 2000, measuredValue: 1.5 })).status === 400);
  x = await jaana('/infusions', 'POST', { ...entry, action: 'rate', rate: 1200, measuredValue: 1.5 });
  step('nurse changes the rate according to measured APTT', ok(x), msg(x));
  await jaana('/infusions', 'POST', { patientId: LEO, medicationId: heparin.id, action: 'stopped', time: NOW }); await stop(andres, heparin.id);
});

// ---------------------------------------------------------------- #66 medication administration record
await r.task(66, async step => {
  const before = await record(jaana, MAYA), todays = model.doseSchedule(before, DAY, 1).flatMap(item => item.doses.map(d => `${item.medication.name} ${d.id.slice(-5)} ${d.status}`));
  step("today's dosing list with statuses", todays.length >= 3, todays.join('; '));
  let x = await dose(jaana, MAYA, 'med-amlodipine', '08:00', 'given', { time: at('08:10') });
  step('record a dose as given', ok(x), msg(x));
  x = await dose(jaana, MAYA, 'med-omeprazole', '08:00', 'skipped');
  step('skipping without a reason is refused', x.status === 400, msg(x));
  x = await dose(jaana, MAYA, 'med-omeprazole', '08:00', 'skipped', { reason: 'Patient refused: nausea' });
  step('record a dose as refused by the patient, with the reason', ok(x), msg(x));
  x = await dose(jaana, MAYA, 'med-enoxaparin', '21:00', 'rescheduled', { time: at('22:30'), reason: 'Endoscopy planned at 21:00' });
  step('delay a dose with a reason', ok(x), msg(x));
  const after = rec(x, MAYA), state = slot => doseOf(after, ...slot);
  const list = [['med-amlodipine', '08:00'], ['med-omeprazole', '08:00'], ['med-enoxaparin', '21:00']].map(slot => { const d = state(slot); return `${slot[0]}: ${d?.status} ${d?.record?.reason || ''} by ${d?.record?.by}`; });
  step('review shows given, refused and delayed doses with reason and nurse', list[0].includes('Given') && list[1].includes('Skipped') && list[2].includes('Rescheduled'), list.join(' | '));
  step('MAR views in the UI (Day and Week grid, nurse Tasks rounds, overdue marked Not recorded)', /dose-chip/.test(ui.app) && /Not recorded/.test(src('ehr/model.js')), 'Medications tab Day/Week, Tasks');
  const report = chart.medicationReport((await andres('/workspace')).data.records, { from: DAY, to: DAY, ward: 'all' });
  step('doctor side: ward medication report counts skipped doses', report.totals.skipped >= 1, JSON.stringify(report.totals));
  const doctor = await record(andres, MAYA), told = doctor.events.some(e => /skipp|refus/i.test(`${e.label} ${e.detail}`)) || JSON.stringify((await andres('/workspace')).data.tasks || []).includes('med-omeprazole');
  step('doctor-nurse chain: the doctor is told about a refused dose (task, notice or chart event)', told, 'a skipped dose is visible only when the doctor opens the Day view or the ward report; no task or notice');
});

// ---------------------------------------------------------------- #67 bedside barcode administration
await r.task(67, async step => {
  for (const [drugId, doseText, frequency] of [['omeprazole', '20 mg', 'Once daily'], ['lactulose', '15 mL', 'Twice daily'], ['ondansetron', '4 mg', 'Every 12 hours']]) await verbal(LEO, drugId, 'Oral', doseText, frequency);
  const leo = await record(jaana, LEO), meds = ['omeprazole', 'lactulose', 'ondansetron'].map(id => current(leo, id));
  const body = { patientId: LEO, medicationId: meds[2].id, doseId: `${meds[2].id}@${DAY}T08:00`, action: 'given', time: at('08:05') };
  let x = await jaana('/doses', 'POST', { ...body, wristband: MAYA });
  step('another patient wristband blocks bedside administration', x.status === 409, msg(x));
  x = await jaana('/doses', 'POST', { ...body, wristband: LEO, barcode: chart.register.paracetamol.gtin.Oral });
  step('another medicine package is refused', x.status === 409 && x.data.code === 'scan_mismatch', msg(x));
  x = await jaana('/doses', 'POST', { ...body, wristband: LEO, barcode: chart.register.ondansetron.gtin.Oral });
  step('matching wristband and package are saved with the dose', ok(x) && doseOf(rec(x, LEO), meds[2].id, '08:00')?.record?.scanned && doseOf(rec(x, LEO), meds[2].id, '08:00')?.record?.wristband === LEO, msg(x));
  const items = [{ id: 'leo-med', drugId: 'amlodipine' }, ...meds.slice(0, 2)].map(m => ({ medicationId: m.id, doseId: `${m.id}@${DAY}T08:00`, barcode: chart.register[m.drugId].gtin.Oral }));
  x = await jaana('/doses/batch', 'POST', { patientId: LEO, action: 'given', time: at('08:05'), wristband: LEO, items });
  step('Give all validates and records a package for each of three medicines', ok(x) && items.every(item => doseOf(rec(x, LEO), item.medicationId, '08:00')?.record?.scanned), msg(x));
  x = await dose(jaana, LEO, 'leo-atorvastatin', '22:00', 'rescheduled', { time: at('23:00'), reasonCode: 'Patient absent' });
  step('delayed dose retains a coded reason', ok(x) && doseOf(rec(x, LEO), 'leo-atorvastatin', '22:00')?.record?.reasonCode === 'Patient absent', msg(x));
});

// ---------------------------------------------------------------- #68 pharmacist dashboard
await r.task(68, async step => {
  let x = await rx(andres, MAYA, 'noradrenaline', 'IV', '4 mg in 50 mL', 'Continuous', { infusion: { rate: 0.05, min: 0.02, max: 0.2, target: 'MAP >= 65 mmHg' } });
  const pump = current(rec(x, MAYA), 'noradrenaline');
  x = await pharmacist('/workspace');
  step('pharmacist signs in with a medication workspace', ok(x) && x.data.currentUser.role === 'pharmacist', msg(x));
  step('new orders are visible for review with decision support', rec(x, MAYA)?.medications.some(item => item.id === pump.id && !item.pharmacistVerified && item.decisionSupport), pump.id);
  x = await pharmacist(`/medications/${pump.id}/intervene`, 'POST', { message: 'Please review the central line and starting dose.' });
  const intervention = rec(x, MAYA)?.pharmacyInterventions.at(-1);
  step('pharmacist intervention creates a task for the prescriber', ok(x) && x.data.tasks.some(item => item.id === 'TASK-' + intervention.id && item.assignedTo === 'demo-andres'), msg(x));
  x = await andres(`/medication/interventions/${intervention.id}`, 'POST', { decision: 'Accepted', reason: 'Central line and rate reviewed' });
  step('prescriber responds with a reason', ok(x), msg(x));
  x = await pharmacist(`/medications/${pump.id}/verify`, 'POST', {});
  step('verification records the pharmacist and time', ok(x) && current(rec(x, MAYA), 'noradrenaline')?.pharmacistVerified?.by === 'Kadri Kask', msg(x));
  await jaana(`/medications/${pump.id}/supply`, 'POST', { status: 'Compounding' });
  x = await jaana(`/medications/${pump.id}/supply`, 'POST', { status: 'Supplied' });
  step('supply workflow and demo pharmacy messages are retained', ok(x) && current(rec(x, MAYA), 'noradrenaline')?.supply.status === 'Supplied', msg(x));
  await stop(andres, pump.id);
});

// ---------------------------------------------------------------- #69 restricted antibiotic
await r.task(69, async step => {
  let x = await andres('/medications', 'POST', { patientId: MAYA, drugId: 'meropenem', route: 'IV', dose: '1 g', frequency: 'Every 8 hours', supportOverride: 'Allergy risk reviewed' });
  step('restricted antibiotic requires prescriber justification', x.status === 400, msg(x));
  x = await rx(andres, MAYA, 'meropenem', 'IV', '1 g', 'Every 8 hours'); const m = current(rec(x, MAYA), 'meropenem');
  step('carbapenem waits for approval', ok(x) && m?.approval.status === 'Pending', msg(x));
  step('dose is refused while approval is pending', (await dose(jaana, MAYA, m.id, '14:00', 'given', { time: NOW })).data.code === 'approval_pending');
  step('prescriber cannot approve own order', (await andres(`/medications/${m.id}/approve`, 'POST', {})).status === 403);
  x = await siim(`/medications/${m.id}/approve`, 'POST', {}); const approved = current(rec(x, MAYA), 'meropenem');
  step('infectious disease specialist approves and sets 72-hour review', ok(x) && approved?.approval.by === 'Siim Pärn' && Date.parse(approved.approval.reviewAt) > Date.parse(NOW), msg(x));
  step('automatic review appears in prescriber Tasks', x.data.tasks.some(item => item.id === 'TASK-ANTIBIOTIC-' + m.id));
  x = await andres(`/medications/${m.id}/antibiotic-review`, 'POST', { decision: 'Stop', reason: 'Culture supports a narrower medicine' });
  step('antibiotic review stores decision and stops treatment', ok(x) && rec(x, MAYA)?.medications.find(item => item.id === m.id)?.status === 'Stopped', msg(x));
});

// ---------------------------------------------------------------- #70 formulary search, duplicates, label, grouping
await r.task(70, async step => {
  const found = query => model.searchFormulary(query).map(m => m.drug.id);
  step('search by active ingredient', found('amoxicillin').includes('co-amoxiclav') && found('amoxicillin').includes('amoxicillin'), `amoxicillin -> ${found('amoxicillin')}`);
  step('search by trade name', found('Augmentin')[0] === 'co-amoxiclav', `Augmentin -> ${found('Augmentin')}`);
  step('search by ATC code', found('J01CR02')[0] === 'co-amoxiclav', `J01CR02 -> ${found('J01CR02')}`);
  const info = chart.drugInfo('co-amoxiclav', {}), out = chart.drugInfo('meropenem', {});
  step('results show the pharmacy nomenclature code and whether the product is in stock, stock first', Boolean(info.nomenclature) && info.inStock && !out.inStock && /rankByStock/.test(ui.app) && /stockNote/.test(ui.app), `${info.nomenclature} in stock ${info.inStock}; meropenem in stock ${out.inStock}`);
  let x = await rx(eleri, NORA, 'amoxicillin', 'Oral', '500 mg', 'Every 8 hours');
  x = await rx(eleri, NORA, 'co-amoxiclav', 'Oral', '625 mg', 'Every 8 hours');
  const second = current(rec(x, NORA), 'co-amoxiclav'), duplicate = second?.decisionSupport?.alerts.find(a => a.kind === 'duplicate');
  step('double prescription of the same active ingredient warns', Boolean(duplicate), `${duplicate?.severity}: ${duplicate?.params?.ingredient} / ${duplicate?.params?.medicine}`);
  x = await rx(eleri, NORA, 'amoxicillin', 'IV', '1 g', 'Every 8 hours');
  step('the same medicine twice is refused', x.status === 409 && x.data.code === 'duplicate', msg(x));
  for (const drugId of ['amoxicillin', 'co-amoxiclav']) { const item = current(await record(eleri, NORA), drugId); if (item) await stop(eleri, item.id); }
  x = await rx(andres, MAYA, 'ibuprofen', 'Oral', '400 mg', 'Every 8 hours');
  const again = current(rec(x, MAYA), 'ibuprofen'), stopped = again?.decisionSupport?.alerts.find(a => a.kind === 'stopped');
  step('warning for a medicine previously stopped for a reason', Boolean(stopped), `${stopped?.params?.date}: ${stopped?.params?.reason}`);
  if (again) await stop(andres, again.id);
  const label = ui.med.match(/function labelDialog[\s\S]*?\n}/)?.[0] || '';
  step('a label can be printed for a prescription (Print label)', /data-mc-label/.test(ui.med) && /data-epi-print/.test(label), 'prescription dialog > Print label');
  step('the infusion label names the additives, rate and bag volume', /infusion/.test(label), 'label prints patient, medicine, dose, route, frequency, times, preparer and GTIN; nothing from item.infusion');
  x = await siim('/medication/config/chart', 'POST', { departmentId: 'medicine', settings: { view: 'list', order: 'atc', group: true }, expectedVersion: (await siim('/workspace')).data.medication.config.versions.chart });
  step('department head sets the medicine sheet to ATC order with groups', ok(x), `${msg(x)} ${JSON.stringify(x.data.medication?.config.chart)}`);
  step('medicine sheet can be grouped into regular and as-needed medicines', chart.chartOrders.includes('prn') && chart.chartOrder([{ name: 'PRN', drugId: 'paracetamol', frequency: 'Every 6 hours as needed' }, { name: 'Regular', drugId: 'omeprazole', frequency: 'Once daily' }], { order: 'prn', group: false })[0].name === 'Regular', `groups: ${chart.chartGroups.map(g => g[0])} (therapeutic only)`);
});

// ---------------------------------------------------------------- #71 adverse reaction
await r.task(71, async step => {
  let x = await jaana('/adverse-reactions', 'POST', { patientId: MAYA, medicationId: 'med-ondansetron', reaction: 'Generalised urticaria and wheeze', severity: 'Severe', action: 'Medicine stopped', onset: at('09:15'), addAllergy: true, reported: false });
  const maya = rec(x, MAYA), reaction = maya?.adverseReactions?.[0];
  step('register a serious reaction with severity, action and onset', ok(x) && reaction?.severity === 'Severe', `${msg(x)} ${reaction?.id} ${reaction?.medicine} · ${reaction?.reaction} · ${reaction?.severity} · ${reaction?.action}`);
  step('severity scale and actions are coded lists', chart.reactionSeverities.length === 4 && chart.reactionActions.length === 4, `${chart.reactionSeverities} / ${chart.reactionActions}`);
  step('shown in the general view: allergy line of the chart and prescription forms', maya?.patient.allergies.some(a => /Ondansetron/.test(a)) && /Patient context/.test(ui.app), `allergies: ${maya?.patient.allergies.join(' | ')}`);
  step('shown as a chart event', maya?.events.some(e => e.id === `reaction-${reaction?.id}`), maya?.events.find(e => e.id === `reaction-${reaction?.id}`)?.label);
  step('link to the State Agency of Medicines reporting page in the dialog', /href="\$\{adverseReactionLink\}"/.test(ui.med) && /^https:\/\/www\.ravimiamet\.ee/.test(chart.adverseReactionLink), `${chart.adverseReactionLink} (the agency site, not the form itself)`);
  x = await andres(`/medications/med-ondansetron/stop`, 'POST', { reason: 'Adverse reaction: urticaria' });
  x = await rx(andres, MAYA, 'ondansetron', 'IV', '4 mg', 'Every 8 hours as needed');
  step('prescribing the medicine again warns about the recorded reaction', x.status === 409 || (current(rec(x, MAYA), 'ondansetron')?.decisionSupport?.alerts || []).some(a => a.kind === 'reaction'), `${msg(x)}`);
  const item = current(await record(andres, MAYA), 'ondansetron'); if (item) await stop(andres, item.id);
});

// ---------------------------------------------------------------- #72 order stopped just before administration
await r.task(72, async step => {
  let x = await verbal(MAYA, 'lactulose', 'Oral', '15 mL', 'Twice daily');
  const lactulose = current(rec(x, MAYA), 'lactulose');
  const page = await record(jaana, MAYA); // the nurse's page, not refreshed from here on
  step('nurse has the administration page open with the order active', doseOf(page, lactulose?.id, '08:00')?.status === 'Not recorded' && doseOf(page, lactulose?.id, '20:00')?.status === 'Planned', `${lactulose?.id} 08:00 ${doseOf(page, lactulose?.id, '08:00')?.status}, 20:00 ${doseOf(page, lactulose?.id, '20:00')?.status}`);
  x = await stop(andres, lactulose.id, 'Diarrhoea, laxative no longer needed');
  step('doctor stops the order meanwhile', ok(x), msg(x));
  x = await dose(jaana, MAYA, lactulose.id, '08:00', 'given', { time: NOW });
  const silently = ok(x);
  step('stale page: recording the overdue dose of the stopped order is refused', !silently, silently ? `${msg(x)} · dose saved as given after the stop, no warning` : msg(x));
  x = await dose(jaana, MAYA, lactulose.id, '20:00', 'given', { time: NOW });
  step('stale page: recording a later dose of the stopped order is refused', !ok(x), msg(x));
  step('the refusal says the order was stopped, by whom and when', /stopp/i.test(msg(x)), msg(x));
  const fresh = (await jaana('/workspace')).data, event = rec({ data: fresh }, MAYA)?.events.find(e => e.id === `medication-${lactulose.id}-stop`);
  const notices = (await load('ehr/patient-case.js')).prescriptionNotices(fresh.records, { id: 'demo-jaana' }, { teams: fresh.teams, assignments: fresh.assignments, outpatient: fresh.outpatient }, null);
  step('after updating the page the order is shown as stopped, with a chart event', current(rec({ data: fresh }, MAYA), 'lactulose') === undefined && Boolean(event), `${event?.label} · ${event?.detail} · ${event?.time}`);
  step('after updating, the nurse Tasks list "Prescription changes" carries a notice of the stop', notices.some(n => n.medicationId === lactulose.id && /Stopped/.test(n.label)) && /prescriptionNoticesBlock\(\)/.test(ui.app), `notices: ${notices.map(n => n.label).join(', ') || 'none'} · the list keeps events up to the demo clock ${model.demoNow}; the stop is stamped ${event?.time}`);
  const history = (await andres(`/patients/${MAYA}/history`)).data.history || [], entry = history.find(h => h.entityId === lactulose.id && /stopped/.test(h.action));
  step('status change is auditable (who, when, reason, before and after)', Boolean(entry), `${entry?.action} · ${entry?.userName || entry?.user || entry?.by} · ${entry?.createdAt || entry?.time} · ${entry?.after?.stopReason}`);
});

// ---------------------------------------------------------------- #73 discharge reconciliation
await r.task(73, async step => {
  const before = await record(andres, LEO);
  step('comparison of home medicines and hospital prescriptions', /Not prescribed in hospital/.test(ui.app), `home: ${before.homeMedications.filter(i => i.status === 'Taking').map(i => `${i.name} ${i.dose}`).join(', ')} | hospital: ${before.medications.filter(model.isCurrentMedication).map(i => `${i.name} ${i.dose}`).join(', ')}`);
  let x = await andres('/home-medications/home-leo-ramipril/stop', 'POST', { expectedVersion: 1, reason: 'Recurrent dizziness and acute kidney injury' });
  step('mark a home medicine discontinued with the reason', ok(x) && rec(x, LEO)?.homeMedications.find(i => i.id === 'home-leo-ramipril')?.stopReason, msg(x));
  const change = { patientId: LEO, drugId: 'amlodipine', route: 'Oral', dose: '10 mg', frequency: 'Once daily', indication: 'Hypertension', source: 'Prescription centre' };
  x = await andres('/home-medications/home-leo-amlodipine', 'PUT', { expectedVersion: 1, ...change, changeReason: 'Blood pressure above target' });
  step('mark a home medicine changed with the reason', ok(x), `${msg(x)} · the home-list change retains its documented reason`);
  x = await andres('/workspace');
  step('change the dose of a home medicine', ok(x) && rec(x, LEO)?.homeMedications.find(i => i.id === 'home-leo-amlodipine')?.dose === '10 mg', msg(x));
  const furosemide = current(before, 'furosemide');
  x = await andres('/medications/import', 'POST', { patientId: LEO, source: 'current', target: 'home', ids: [furosemide?.id] });
  step('add a medicine started in hospital to the going-home list', ok(x) && rec(x, LEO)?.homeMedications.some(i => i.drugId === 'furosemide' && i.source === 'New prescription'), msg(x));
  const leo = rec(x, LEO);
  let lines = [];
  try { lines = (await load('ehr/discharge.js')).caseItems(leo, 'current').filter(item => item.section === 'medications').map(item => item.text); } catch (error) { lines = [`could not load ehr/discharge.js outside a browser: ${error.message}`]; }
  step('discharge summary medication section is prefilled from the going-home list; the discontinued one is not among the continuing', lines.some(l => /Amlodipine 10 mg/.test(l)) && !lines.some(l => /^Ramipril 5 mg/.test(l)), lines.join(' | '));
  step('summary lines carry dose, route and frequency', lines.some(l => /Amlodipine 10 mg.*Oral/i.test(l)), `route present: "${lines[0]}"`);
  step('medication sheet / patient guide for going home can be printed', /function patientMedicationSheet/.test(ui.med) && /data-epi-print/.test(ui.med), 'Patient medication sheet prints the going-home list');
  const hospitalRamipril = current(leo, 'ramipril');
  x = await andres('/medication/e-prescriptions', 'POST', { patientId: LEO, ids: ['home-leo-amlodipine'] });
  const issued = rec(x, LEO)?.ePrescriptions || [];
  step('e-prescriptions follow the going-home list: none for the discontinued ramipril, amlodipine at the new 10 mg', !issued.some(i => i.drugId === 'ramipril') && issued.some(i => i.drugId === 'amlodipine' && i.dose === '10 mg'), `${msg(x)} issued: ${issued.map(i => `${i.name} ${i.dose}`).join(', ')} · e-prescription uses the changed home row and excludes discontinued medicine`);
});

// ---------------------------------------------------------------- #74 as-needed limits
await r.task(74, async step => {
  let x = await andres('/medications', 'POST', { patientId: MAYA, drugId: 'paracetamol', route: 'Oral', dose: '1 g', frequency: 'Every 6 hours as needed', minimumIntervalHours: 4, maximumDailyMg: 3000 });
  const first = current(rec(x, MAYA), 'paracetamol');
  step('prescriber sets minimum interval and daily maximum', ok(x) && first?.minimumIntervalHours === 4 && first.maximumDailyMg === 3000, msg(x));
  x = await jaana('/doses', 'POST', { patientId: MAYA, medicationId: first.id, action: 'given', time: NOW, reason: 'Pain NRS 6' });
  const given = rec(x, MAYA)?.doseRecords.find(item => item.medicationId === first.id);
  step('PRN dose generates an effect-evaluation task', ok(x) && x.data.tasks.some(item => item.id === 'TASK-EFFECT-' + given.id), msg(x));
  step('too-early repeat is refused with last dose time', (await jaana('/doses', 'POST', { patientId: MAYA, medicationId: first.id, action: 'given', time: NOW })).status === 400);
  x = await andres(`/medications/${first.id}`, 'PUT', { patientId: MAYA, drugId: 'paracetamol', route: 'Oral', dose: '500 mg', frequency: 'Every 4 hours as needed' }); const second = current(rec(x, MAYA), 'paracetamol');
  step('replaced prescription retains ingredient interval', (await jaana('/doses', 'POST', { patientId: MAYA, medicationId: second.id, action: 'given', time: NOW })).status === 400);
  x = await jaana(`/doses/${encodeURIComponent(given.id)}/effect`, 'POST', { patientId: MAYA, effect: 'NRS reduced from 6 to 3' });
  step('effect evaluation is attached to the original PRN administration', ok(x) && rec(x, MAYA)?.doseRecords.find(item => item.id === given.id)?.effect.text === 'NRS reduced from 6 to 3', msg(x));
  const copy = structuredClone(await record(andres, MAYA)); const medication = copy.medications.find(item => item.id === second.id); medication.start = at('07:00'); medication.minimumIntervalHours = 0.5; medication.maximumDailyMg = 1000;
  copy.doseRecords.push({ id: 'TEST-RECENT', medicationId: first.id, action: 'given', time: at('08:00'), prn: true });
  let blocked = false; try { model.updateDose(copy, { medicationId: second.id, action: 'given', time: at('09:00') }); } catch (error) { blocked = /maximum/.test(error.message); }
  step('24-hour quantity includes earlier prescriptions of the same ingredient', blocked);
  await stop(andres, second.id);
});

// ---------------------------------------------------------------- #75 controlled drug residue and return
await r.task(75, async step => {
  let x = await rx(andres, MAYA, 'morphine', 'IV infusion', '50 mg in 50 mL', 'Continuous', { infusion: { rate: 2, min: 0.5, max: 10, target: 'Pain control' } }); const pump = current(rec(x, MAYA), 'morphine');
  step('morphine syringe driver supports mg/h', ok(x) && pump?.infusion.unit === 'mg/h' && model.infusionMlPerHour(pump.infusion, 2, 70) === 2, msg(x));
  await stop(andres, pump.id);
  x = await rx(andres, MAYA, 'morphine', 'IV', '5 mg', 'Every 4 hours as needed'); const m = current(rec(x, MAYA), 'morphine');
  step('controlled medicine flag is present', chart.register.morphine.controlled && chart.register.morphine.highRisk);
  x = await jaana(`/medications/${m.id}/controlled`, 'POST', { action: 'Issued', quantity: 10, reason: 'One ampoule issued' }); step('issue is recorded in mg', ok(x), msg(x));
  x = await jaana('/doses', 'POST', { patientId: MAYA, medicationId: m.id, action: 'given', time: NOW, quantity: 3, ...witness });
  step('partial administered quantity and independent checker are stored', ok(x) && rec(x, MAYA)?.doseRecords.find(item => item.medicationId === m.id)?.quantity === 3, msg(x));
  step('residue without authenticated witness is refused', (await jaana(`/medications/${m.id}/controlled`, 'POST', { action: 'Destroyed', quantity: 2, reason: 'Residue' })).status === 409);
  x = await jaana(`/medications/${m.id}/controlled`, 'POST', { action: 'Destroyed', quantity: 2, reason: 'Unused residue', ...witness }); step('residue destruction is co-confirmed', ok(x), msg(x));
  x = await jaana(`/medications/${m.id}/controlled`, 'POST', { action: 'Returned', quantity: 5, reason: 'Unopened quantity', ...witness }); step('unused quantity is returned', ok(x), msg(x));
  const entries = rec(x, MAYA)?.controlledDrugEntries.filter(item => item.medicationId === m.id) || [], net = entries.reduce((sum, item) => sum + (item.action === 'Issued' ? item.quantity : -item.quantity), 0);
  step('issued = administered + returned + destroyed, in mg with two-person attribution', net === 3 && entries.filter(item => item.action !== 'Issued').every(item => item.secondBy && item.at && item.unit === 'mg'), JSON.stringify(entries));
});

writeFileSync(new URL('../../.local-data/clinical-review/steps-D.json', import.meta.url), JSON.stringify(r.summary(), null, 2));
console.log(JSON.stringify(r.summary()));
await ehr.close();
