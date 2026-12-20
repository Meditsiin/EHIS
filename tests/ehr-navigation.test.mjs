import test from 'node:test';
import assert from 'node:assert/strict';
import { staff } from '../ehr/care-teams.js';
import { builtInRoles, resolveAccess } from '../ehr/permissions.js';
import { translate } from '../ehr/i18n.js';
import { workspacesFor, canUseWorkspace, navigationFor, defaultDestination, signInDestination, workingRolesFor, workingRoleFor, showsReports, recentChartIds } from '../ehr/navigation.js';
import { chartTabsFor } from '../ehr/navigation.js';

test('sign-in keeps the role default when the preferred work area is unavailable', () => {
  const doctor = { role: 'doctor', preferences: { startArea: 'schedule' } };
  assert.equal(signInDestination(doctor), 'schedule');
  assert.equal(signInDestination({ ...doctor, workingRole: 'nurse' }), 'tasks');
  assert.equal(signInDestination({ ...doctor, wardId: 'ed' }), 'ward');
  assert.equal(signInDestination({ role: 'itadmin', preferences: doctor.preferences }), null);
});

test('recent charts retain 100 distinct patients in visit order and drop missing or restricted charts', () => {
  const records = new Map(Array.from({ length: 101 }, (_, i) => [`test-${i}`, {}]));
  let ids = [];
  for (const id of records.keys()) ids = recentChartIds(ids, id, records);
  assert.deepEqual(ids, [...records.keys()].reverse().slice(0, 100));
  ids = recentChartIds(ids, 'test-4', records);
  assert.equal(ids.length, 100);
  assert.deepEqual(ids.slice(0, 3), ['test-4', 'test-100', 'test-99']);
  records.delete('test-4');
  records.get('test-100').restricted = true;
  assert.deepEqual(recentChartIds(ids, null, records), ids.slice(2));
  assert.deepEqual(recentChartIds([], 'test-100', records), []);
});

// every role sees the work areas it works in and nothing else (e.g. a ward doctor has no Infection control).
test('staff roles determine available workspaces and starting destination', () => {
  const ward = ['patients', 'ward', 'schedule', 'tasks', 'teamwork'];
  const expected = {
    'demo-registrar': { support: ['support'] },
    'demo-assistant': { support: ['support'] },
    'demo-billing': { support: ['support'] },
    'demo-andres': { clinician: ['patients', 'ward', 'schedule', 'tasks', 'theatre', 'infection', 'oncology', 'medicines', 'teamwork'] }, // administrator
    'demo-siim': { clinician: ['patients', 'ward', 'schedule', 'tasks', 'infection', 'medicines', 'teamwork'] }, // infectious diseases, head of medicine
    'demo-sirje': { clinician: ['patients', 'ward', 'schedule', 'tasks', 'oncology', 'teamwork'] }, // oncologist
    'demo-mart': { clinician: ['patients', 'ward', 'schedule', 'tasks', 'theatre', 'medicines', 'teamwork'] }, // head of surgery
    'demo-liis': { clinician: ['patients', 'ward', 'schedule', 'tasks', 'theatre', 'teamwork'] }, // anaesthetist
    'demo-mari': { clinician: ['ward', 'patients', 'tasks', 'teamwork'] }, // emergency doctor: no clinic calendar
    'demo-jaana': { clinician: ['tasks', 'patients', 'ward', 'medicines', 'teamwork'] }, // ward nurse
    'demo-piret': { clinician: ['tasks', 'patients', 'ward', 'schedule', 'oncology', 'medicines', 'teamwork'] }, // oncology day-unit nurse
    'demo-toomas': { clinician: ['ward', 'tasks', 'patients', 'medicines', 'teamwork'] },
    'demo-rasmus': { clinician: ['patients', 'ward', 'tasks', 'teamwork'] },
    'demo-kai': { clinician: ['patients', 'ward', 'tasks'] },
    'demo-katrin': { clinician: ['worklist', 'patients', 'ward', 'teamwork'] },
    'demo-apteek': { clinician: ['medicines', 'tasks', 'patients', 'ward', 'oncology', 'teamwork'] },
    'demo-anneli': { laboratory: ['worklist'] },
    // radiology staff find their patients on the imaging worklist, so they have no patient list.
    'demo-indrek': { radiology: ['worklist', 'schedule'], clinician: ['teamwork'] },
    // The radiographer works in radiology like the radiologist; her patient care workspace only holds an open chart.
    'demo-radiographer': { radiology: ['worklist', 'schedule'], clinician: [] },
    // Midwives work as nurses; the antenatal clinic midwife also has the clinic calendar.
    'demo-maret': { clinician: ['tasks', 'patients', 'ward', 'medicines', 'teamwork'] },
    'demo-epp': { clinician: ['tasks', 'patients', 'ward', 'schedule', 'medicines', 'teamwork'] },
    'demo-tiina': { clinician: ['tasks', 'patients', 'ward', 'medicines', 'teamwork'] },
    'demo-renal-nurse': { clinician: ['tasks', 'patients', 'ward', 'medicines', 'teamwork'] },
    'demo-kertu': { clinician: ['tasks', 'patients', 'ward', 'medicines', 'teamwork'] },
    // the night nurse, the infection control and wound care nurses (a nurse with a specialty has the clinic calendar), and allied health.
    // the care assistant is supervised like a student: patients, ward beds and tasks only.
    'demo-hooldaja': { clinician: ['patients', 'ward', 'tasks'] },
    'demo-nightnurse': { clinician: ['tasks', 'patients', 'ward', 'medicines', 'teamwork'] },
    'demo-infection-nurse': { clinician: ['tasks', 'patients', 'ward', 'schedule', 'infection', 'medicines', 'teamwork'] },
    'demo-wound-nurse': { clinician: ['tasks', 'patients', 'ward', 'schedule', 'medicines', 'teamwork'] },
    ...Object.fromEntries(['demo-slt', 'demo-ot', 'demo-dietitian', 'demo-social'].map(id => [id, { clinician: ['worklist', 'patients', 'ward', 'teamwork'] }])),
    // the ED triage nurse works on the ED board; theatre, ICU and Ward 3A nurses (surgery and intensive care) also see Operations.
    'demo-ed-triage': { clinician: ['ward', 'tasks', 'patients', 'medicines', 'teamwork'] },
    ...Object.fromEntries(['demo-or-nurse', 'demo-icu-nurse', 'demo-3a-nurse', 'demo-headnurse'].map(id => [id, { clinician: ['tasks', 'patients', 'ward', 'theatre', 'medicines', 'teamwork'] }])),
    'demo-paed-nurse': { clinician: ['tasks', 'patients', 'ward', 'medicines', 'teamwork'] },
    'demo-intensivist': { clinician: ['patients', 'ward', 'schedule', 'tasks', 'theatre', 'teamwork'] },
    'demo-ortho': { clinician: ['patients', 'ward', 'schedule', 'tasks', 'theatre', 'teamwork'] },
    // the records office finds charts by search (Patients) and reads them with a reason.
    'demo-records': { clinician: ['patients', 'tasks', 'teamwork'] },
    // the ED sitter works from the ED board; psychiatric ward nurses as ward nurses; the psychologist and the addiction counsellor
    // from their own worklists; the privacy officer has no clinical work area.
    'demo-ed-sitter': { clinician: ['ward', 'patients', 'tasks'] },
    ...Object.fromEntries(['demo-psych-nurse', 'demo-psych-nightnurse'].map(id => [id, { clinician: ['tasks', 'patients', 'ward', 'medicines', 'teamwork'] }])),
    'demo-psych-resident': { clinician: ['patients', 'ward', 'tasks', 'teamwork'] },
    ...Object.fromEntries(['demo-psychologist', 'demo-addiction'].map(id => [id, { clinician: ['worklist', 'patients', 'ward', 'teamwork'] }])),
    'demo-privacy': {},
  };
  for (const person of staff) {
    // As the server resolves them: assigned role ids (roles) and the base roles and rights they give.
    const user = { ...person, roles: person.roles ?? [person.role], ...resolveAccess(person.roles ?? [person.role], builtInRoles) };
    // Other ward doctors work in the ward and its clinics.
    const allowed = expected[user.id] || { clinician: ward };
    if (allowed.clinician?.includes('teamwork') && user.role !== 'physiotherapist') allowed.clinician = allowed.clinician.flatMap(id => id === 'teamwork' ? ['consultants', 'teamwork'] : [id]);
    assert.deepEqual(workspacesFor(user).map(item => item.id), Object.keys(allowed), user.name);
    assert.equal(defaultDestination(user), Object.values(allowed)[0]?.[0] ?? null, user.name);
    for (const workspace of ['clinician', 'laboratory', 'radiology', 'support']) {
      assert.equal(canUseWorkspace(user, workspace), Boolean(allowed[workspace]), `${user.role}/${workspace}`);
      assert.deepEqual(navigationFor(user, workspace).map(item => item.id), allowed[workspace] || [], `${user.name}/${workspace}`);
      assert.equal(defaultDestination(user, workspace), allowed[workspace]?.[0] ?? null);
      for (const item of navigationFor(user, workspace)) assert.ok(item.label && item.icon);
    }
  }
  // Specialist areas follow specialty, unit and headship, whatever the person's name.
  const doctor = { role: 'doctor', wardId: '4b' };
  assert.ok(!navigationFor(doctor).some(item => ['infection', 'oncology', 'theatre', 'medicines'].includes(item.id)), 'A ward doctor sees no specialist areas');
  assert.ok(navigationFor({ ...doctor, specialty: 'Infection control' }).some(item => item.id === 'infection'));
  assert.ok(navigationFor({ ...doctor, wardId: '3a' }).some(item => item.id === 'theatre'), 'Surgical ward staff plan operations');
  assert.ok(navigationFor({ role: 'nurse', wardId: 'icu' }).some(item => item.id === 'theatre'));
  assert.deepEqual(navigationFor({ role: 'nurse', wardId: '4b', supervised: true }).map(item => item.id), ['patients', 'ward', 'tasks'], 'A supervised nursing student sees what a student does');
  assert.equal(showsReports(doctor), false, 'Reports are management work');
  assert.equal(showsReports({ ...doctor, headOf: 'medicine' }), true);
  assert.equal(showsReports({ ...doctor, admin: true }), true);
});

test('unknown staff roles and workspaces grant no access', () => {
  for (const user of [null, {}, { role: 'administrator' }]) {
    assert.deepEqual(workspacesFor(user), []);
    assert.deepEqual(navigationFor(user), []);
    assert.equal(defaultDestination(user), null);
    assert.equal(canUseWorkspace(user, 'clinician'), false);
  }
  assert.deepEqual(navigationFor(staff[0], 'unknown'), []);
});

test('sidebar labels stay compact while descriptions and worklists explain their workspace', () => {
  const common = {
    patients: ['Patient list', 'Patsiendiloend', 'Assigned, team and all patients'],
    ward: ['Ward beds', 'Voodikohad', 'Ward beds and patients'],
    schedule: ['Appointment times', 'Vastuvõtuajad', 'Appointment and procedure scheduling'],
    tasks: ['Care tasks', 'Raviülesanded', 'Clinical tasks'],
    theatre: ['Operations', 'Operatsioonid', 'Operations and theatre plan'],
    oncology: ['Oncology', 'Onkoloogia', 'Oncology care'],
    consultants: ['Consultants', 'Konsultandid', 'Hospital consultant schedule'],
    teamwork: ['Teamwork', 'Töökorraldus', 'Teamwork and staff'],
    infection: ['Infection control', 'Infektsioonikontroll', 'Infection control'],
    medicines: ['Medicine management', 'Ravimihaldus', 'Medicine management'],
  };
  const contexts = [['doctor', 'clinician'], ['nurse', 'clinician'], ['physiotherapist', 'clinician'], ['laboratory', 'laboratory'], ['radiologist', 'radiology'], ['radiologist', 'clinician']];
  for (const [role, workspace] of contexts) {
    const user = staff.find(person => person.role === role && person.wardId !== 'ed');
    for (const item of navigationFor(user, workspace)) {
      const expected = item.id === 'worklist'
        ? workspace === 'laboratory' ? ['Lab tests', 'Laboriuuringud', 'Laboratory worklist']
          : workspace === 'radiology' ? ['Imaging worklist', 'Uuringud', 'Radiology worklist']
            : ['Physiotherapy', 'Füsioteraapia', 'Physiotherapy tasks']
        : item.id === 'schedule' && workspace === 'radiology' ? ['Imaging times', 'Uuringuajad', 'Imaging schedule'] : common[item.id];
      if (!expected) continue;
      assert.equal(item.label, expected[0], `${role}/${workspace}/${item.id}`);
      assert.equal(translate('et', item.label), expected[1], `${role}/${workspace}/${item.id} Estonian label`);
      assert.equal(item.description ?? item.label, expected[2], `${role}/${workspace}/${item.id} description`);
    }
  }
  const physician = staff.find(person => person.role === 'doctor' && person.wardId !== 'ed');
  assert.equal(navigationFor(physician).find(item => item.id === 'schedule').label, common.schedule[0], 'A radiology label never changes the clinician calendar title');
  for (const user of staff.filter(person => person.wardId === 'ed').map(person => ({ ...person, ...resolveAccess(person.roles ?? [person.role], builtInRoles) }))) {
    assert.equal(defaultDestination(user), 'ward');
    assert.equal(navigationFor(user).filter(item => item.id === 'ward').length, 1);
    assert.ok(!navigationFor(user).some(item => item.id === 'emergency'));
  }
});

test('working roles change clinical defaults without adding roles or rights', () => {
  const doctor = { role: 'doctor', baseRoles: ['doctor'], permissions: ['administer', 'prescribe'], workingRole: 'nurse' };
  assert.deepEqual(workingRolesFor(doctor), ['doctor', 'nurse']);
  assert.equal(workingRoleFor(doctor), 'nurse');
  assert.equal(defaultDestination(doctor), 'tasks');
  assert.deepEqual(doctor.baseRoles, ['doctor']);
  assert.deepEqual(doctor.permissions, ['administer', 'prescribe']);
  assert.deepEqual(workingRolesFor({ role: 'resident' }), ['resident', 'nurse'], 'Static fixtures use built-in rights');
  assert.deepEqual(workingRolesFor({ ...doctor, permissions: ['prescribe'] }), ['doctor']);
  assert.equal(workingRoleFor({ ...doctor, permissions: ['prescribe'] }), 'doctor', 'A revoked right removes the derived nursing view');
  for (const role of ['student', 'laboratory', 'pharmacist', 'itadmin']) {
    const user = { role, permissions: ['administer'], workingRole: 'nurse' };
    assert.ok(!workingRolesFor(user).includes('nurse'), role);
    assert.notEqual(workingRoleFor(user), 'nurse');
  }
  const combined = { role: 'laboratory', baseRoles: ['laboratory', 'doctor'], permissions: ['administer'], workingRole: 'doctor' };
  assert.deepEqual(workspacesFor(combined).map(item => item.id), ['clinician', 'laboratory']);
  assert.deepEqual(workspacesFor({ ...combined, workingRole: 'laboratory' }).map(item => item.id), ['laboratory', 'clinician']);
  assert.equal(workingRoleFor({ ...combined, workingRole: 'radiologist' }), 'laboratory', 'Unavailable saved choices fall back to the assigned role');
  assert.equal(workingRoleFor(null), null);
});

test('management tabs inside work areas follow the role', async () => {
  const { medicinesTabShown } = await import('../ehr/medication-view.js');
  const { teamworkTabs } = await import('../ehr/teamwork-view.js');
  const tabs = user => ['report', 'pharmacy', 'formulary', 'settings', 'controlled'].filter(id => medicinesTabShown(id, user));
  assert.deepEqual(tabs({ role: 'nurse' }), ['pharmacy', 'formulary', 'controlled'], 'Ward nurses: supply, formulary and the controlled drug register');
  assert.deepEqual(tabs({ role: 'pharmacist' }), ['report', 'pharmacy', 'formulary', 'controlled']);
  assert.deepEqual(tabs({ role: 'doctor', specialty: 'Infectious diseases' }), ['report', 'pharmacy', 'formulary'], 'No chart settings or narcotics register for doctors');
  assert.deepEqual(tabs({ role: 'doctor', headOf: 'medicine' }), ['report', 'pharmacy', 'formulary', 'settings', 'controlled']);
  const ids = user => teamworkTabs(user).map(([id]) => id);
  assert.deepEqual(ids({ role: 'nurse' }), ['messages', 'roster', 'stock']);
  assert.deepEqual(ids({ role: 'resident' }), ['messages', 'handovers', 'roster'], 'The staff indicator report is for department heads');
  assert.ok(ids({ role: 'doctor', headOf: 'medicine' }).includes('report'));
});

test('the social worker and the records office have no Data exchange chart tab, and the records office starts on Patients', () => {
  const user = id => { const person = staff.find(item => item.id === id), roles = person.roles ?? [person.role]; return { ...person, roles, ...resolveAccess(roles, builtInRoles) }; };
  const exchange = id => chartTabsFor(user(id), 'et').some(([tab]) => tab === 'exchange');
  assert.deepEqual(['demo-social', 'demo-records', 'demo-katrin'].map(exchange), [false, false, true]);
  assert.equal(defaultDestination(user('demo-records')), 'patients');
});
