import { getDemoNow, tallinnDate, doseSchedule, observationRounds, infusionOverdue } from './model.js';
import { activeEncounter, encounterRows } from './adt.js';
import { allows, documentAccessLevel } from './permissions.js';
import { escalatedTo, escalationActive } from './teamwork.js';
import { workingRoleFor } from './navigation.js';
import { careTeamFor, patientIdsOf, staff } from './care-teams.js';
import { isPointOfCare, isCritical, resultOwner, isAcknowledged, mayAcknowledge, releasedStatuses } from './lab-results.js';
import { consultationRole } from './consultation-queue.js';
import { referralLabel, referralRecipients, isReferralRecipient } from './referrals.js';
import { noteReadable } from './note-access.js';
import { documentationType } from './documents.js';
import { getStaffItems } from './staff.js';
import { h, r } from './views.js';
import { t, localeTag, recordText } from './i18n.js';

const openReferralStatuses = ['Requested', 'Accepted'];
const openDoseStatuses = ['Not recorded', 'Planned', 'Rescheduled'];
const roles = ['doctor', 'resident', 'student', 'nurse'];
const instant = value => Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
const groups = { message: 'Messages from colleagues', result: 'Results', 'pending-result': 'Pending results', referral: 'Consultations', note: 'Unfinished notes', arrival: 'Arrivals', specimen: 'Specimens', dose: 'Medication doses', observation: 'Observations', task: 'Assigned tasks', portal: 'Patient portal messages' };

// Every action is resolved again against the current workspace before the app opens its source.
export function clinicalWorkItems({ records = [], state = {}, user = state.currentUser, now = getDemoNow(), ward = '' } = {}) {
  if (!user?.id || !roles.includes(workingRoleFor(user))) return [];
  const nurse = workingRoleFor(user) === 'nurse', at = instant(now), today = tallinnDate(now);
  const context = { ...state, records, currentUser: user, teams: state.teams || [], assignments: state.assignments || [] };
  const mine = new Set(patientIdsOf(user.id, context));
  const scope = state.taskScope === 'ward' ? 'all' : state.taskScope || (mine.size ? 'mine' : 'all');
  const readable = records.filter(record => !record.restricted);
  const eligible = new Map(readable.map(record => [record.patient.id, record]));
  const nursesPatients = readable.filter(record => record.wardRestricted !== true && (!ward || record.patient.location?.ward === ward) && (scope === 'all' || mine.has(record.patient.id)) && record.patient.location?.setting === 'Inpatient');
  const nurseIds = new Set(nursesPatients.map(record => record.patient.id));
  const people = [...(state.demoUsers || []), ...staff], nameOf = id => people.find(person => person.id === id)?.name;
  const rows = [];
  const add = (kind, source, values) => {
    const record = eligible.get(source.patientId);
    if (!record) return;
    const encounterId = source.encounterId === undefined ? kind === 'task' ? null : activeEncounter(record)?.id || null : source.encounterId;
    if (encounterId && !(record.encounters || []).some(encounter => encounter.id === encounterId)) return;
    const owner = values.owner || user.name;
    rows.push({ ...(escalationActive(source, now) ? { escalated: source.escalation.userName } : {}), id: `${kind}:${source.patientId}:${source.id}`, kind, patientId: source.patientId, patientName: record.patient.name, encounterId,
      label: source.label || source.title || '', status: source.status || '', startedAt: source.createdAt || source.time || null,
      dueAt: source.dueAt || null, owner, critical: false,
      ...values, action: { kind, sourceId: source.id, patientId: source.patientId, encounterId, ...values.action } });
  };

  // Unread messages about a patient addressed to this person (Teamwork).
  for (const message of state.teamwork?.messages || []) {
    if (message.readAt || (message.recipientId !== user.id && !escalatedTo(message, user, now))) continue;
    add('message', { ...message, label: message.text.length > 120 ? message.text.slice(0, 120) + '…' : message.text, status: 'Unread', encounterId: null, time: message.at }, { actionLabel: 'Read message', owner: nameOf(message.recipientId) || user.name, detail: nameOf(message.senderId) || message.by, critical: message.urgent === true });
  }
  for (const task of state.tasks || []) {
    if ((task.assignedTo !== user.id && !escalatedTo(task, user, now)) || task.status !== 'open' || task.referralId || nurse && !task.careTransitionId && !nurseIds.has(task.patientId)) continue;
    add('task', task, { actionLabel: task.pendingResultOrderId ? 'Review result' : task.careTransitionId ? 'Review handover' : 'Review task', owner: nameOf(task.assignedTo) || user.name, critical: task.priority === 'High', ...(task.assignedBy ? { detail: task.assignedBy } : task.kind === 'medication' && task.body ? { detail: recordText(task.body) } : {}) }); // SIM14 3N3: a medication task names the medicine
  }
  for (const record of readable) {
    if (nurse && (ward && record.patient.location?.ward !== ward || scope !== 'all' && !mine.has(record.patient.id))) continue;
    for (const note of record.notes || []) {
      if (!['Draft', 'Awaiting signature'].includes(note.status) || !noteReadable(note, user) || documentAccessLevel(user, note.kind) !== 'write') continue;
      if (!(note.canEdit && note.authorId === user.id) && !note.canSign) continue;
      add('note', { ...note, patientId: record.patient.id, label: documentationType(note.kind).label }, { actionLabel: note.canSign ? 'Review and sign' : 'Continue note', owner: note.canSign ? user.name : note.author || user.name, detail: note.author });
    }
  }

  // SIM12 5O1: a patient's portal message awaiting a reply reaches the care team's doctors, not only the chart's data exchange view.
  if (!nurse) for (const record of readable) {
    if (!mine.has(record.patient.id)) continue;
    for (const event of record.events || []) if (event.label === 'Message from the patient (portal)' && event.status === 'Awaiting reply') add('portal', { ...event, patientId: record.patient.id, encounterId: null }, { actionLabel: 'Read and reply', startedAt: event.time, detail: event.detail });
  }
  if (!nurse && allows(user, 'prescribe')) {
    const sources = [...(state.labResults || []).map(row => ({ row, sourceType: 'lab', critical: isCritical(row) })),
      ...(state.imagingReports || []).map(row => ({ row, sourceType: 'imaging', critical: Boolean(row.critical) }))];
    for (const { row, sourceType, critical } of sources) {
      if (!releasedStatuses.includes(row.status) || !eligible.has(row.patientId) || !mayAcknowledge(user, row.patientId, context, row, now) || isAcknowledged({ sourceType, sourceId: row.id, version: row.version }, state.acknowledgements || [])) continue;
      add('result', row, { actionLabel: 'Review result', owner: resultOwner(row, context, now) || t('Unassigned'), startedAt: row.amendments?.at(-1)?.at || row.releasedAt, dueAt: row.escalation?.dueAt || null, critical, action: { sourceType } });
    }
    const assigned = new Set(readable.filter(record => careTeamFor(record.patient.id, context).some(person => person.id === user.id)).map(record => record.patient.id));
    for (const work of getStaffItems({ role: 'laboratory', records: readable, orders: state.orders || [], staffUpdates: state.staffUpdates || [] })) {
      if (!['Collected', 'Specimen received', 'In progress'].includes(work.status) || !assigned.has(work.patientId)) continue;
      add('pending-result', work, { actionLabel: 'Track result', startedAt: work.collectedAt || work.statusAt || work.orderedAt || work.time, dueAt: null,
        owner: work.statusBy || 'Laboratory', action: { orderId: work.orderId, eventId: work.sourceEventId } });
    }
  }
  if (!nurse) for (const referral of state.referrals || []) {
    if (!eligible.has(referral.patientId)) continue;
    const recipient = isReferralRecipient(referral, user) || consultationRole(referral,user), requester = referral.requesterId === user.id;
    const open = openReferralStatuses.includes(referral.status), answer = ['Answered', 'Declined'].includes(referral.status) && !referral.acknowledgedAt;
    if (!(open && (recipient || requester)) && !(requester && answer)) continue;
    const target = referral.handledBy || (referral.routing?.allocatorIds.length ? referral.routing.allocatorIds : referralRecipients(referral)).map(nameOf).filter(Boolean).join(', ') || (referral.routing ? t('Unallocated') : 'External provider');
    add('referral', { ...referral, label: referralLabel(referral) }, { actionLabel: requester && answer ? 'Review answer' : recipient ? 'Review consultation' : 'Track consultation',
      owner: requester && open ? target : user.name, startedAt: requester && answer ? referral.answeredAt || referral.updatedAt || referral.createdAt : referral.createdAt });
  }

  if (nurse && scope !== 'assigned') {
    if (allows(user, 'book')) for (const appointment of state.outpatient?.appointments || []) {
      if (ward || !eligible.has(appointment.patientId) || scope !== 'all' && !mine.has(appointment.patientId) || !['Booked', 'Arrived', 'Called in'].includes(appointment.status) || tallinnDate(appointment.start) !== today) continue;
      // SIM14 0A10: a booked patient is not waiting until arrival; a late one shows as Overdue.
      add('arrival', { ...appointment, label: appointment.visitType, encounterId: appointment.encounterId || null }, { actionLabel: appointment.status === 'Booked' ? 'Review arrival' : 'Open visit',
        owner: nameOf(appointment.userId) || user.name, startedAt: appointment.status === 'Booked' ? null : appointment.arrivedAt || appointment.start, dueAt: appointment.start });
    }
    for (const booking of state.wardBookings ?? state.bedBookings ?? []) {
      if (booking.anonymous || !eligible.has(booking.patientId) || scope !== 'all' && !mine.has(booking.patientId) || booking.status !== 'Booked' || ward && booking.ward !== ward || booking.from > today || booking.to <= today) continue;
      add('arrival', { ...booking, label: booking.expectedAt ? 'Expected newborn' : 'Planned admission', encounterId: null }, { actionLabel: 'Review arrival', owner: booking.ward, startedAt: booking.createdAt, dueAt: booking.expectedAt || null, dueDate: booking.from, action: { bookingId: booking.id } });
    }
    for (const record of nursesPatients) {
      const encounter = activeEncounter(record, 'Inpatient');
      if (!encounter) continue;
      const scoped = { ...record, medications: encounterRows(record.medications || [], encounter.id), vitals: encounterRows(record.vitals || [], encounter.id) };
      for (const { medication, doses } of allows(user, 'administer') ? doseSchedule(scoped, today, 1) : []) {
        if (!['Active', 'Scheduled'].includes(medication.status)) continue;
        for (const dose of doses) if (!dose.prn && openDoseStatuses.includes(dose.status)) add('dose', { id: dose.id, patientId: record.patient.id, encounterId: encounter.id, label: `${medication.name} ${dose.prescribedDose || medication.dose}`, status: dose.status },
          { actionLabel: 'Record dose', startedAt: dose.effectiveAt, dueAt: dose.effectiveAt, action: { medicationId: medication.id } });
      }
      // SIM17 INF-START: an infusion past its start that nobody started is the nurse's work too; it opens the infusion, not a dose.
      for (const medication of allows(user, 'administer') ? scoped.medications.filter(item => infusionOverdue(scoped, item, Date.parse(now))) : []) add('dose', { id: medication.id + '@start', patientId: record.patient.id, encounterId: encounter.id, label: `${medication.name} ${medication.dose}`, status: 'Not started' },
        { actionLabel: 'Start infusion', startedAt: medication.start, dueAt: medication.start, action: { kind: 'infusion', medicationId: medication.id } });
      for (const round of observationRounds(scoped, today)) if (!round.set && !round.notDone) add('observation', { id: round.at, patientId: record.patient.id, encounterId: encounter.id, label: 'Scheduled observations' },
        { actionLabel: 'Record observations', startedAt: round.at, dueAt: round.at });
    }
    // Collecting a specimen needs the medicine-giving right, as in the chart (a care assistant or nursing student does not).
    for (const work of allows(user, 'administer') ? getStaffItems({ role: 'laboratory', records: nursesPatients, orders: state.orders || [], staffUpdates: state.staffUpdates || [] }) : []) {
      const record = eligible.get(work.patientId), encounter = activeEncounter(record, 'Inpatient');
      if (work.status !== 'Awaiting collection' || work.encounterId !== encounter?.id || tallinnDate(work.time) > today) continue;
      add('specimen', work, { actionLabel: isPointOfCare(work, state) ? 'Record result' : 'Collect specimen', startedAt: work.time, dueAt: work.time, critical: work.priority === 'Urgent' });
    }
  }
  const due = row => instant(row.dueAt), overdue = row => due(row) !== null && due(row) < at;
  return rows.toSorted((a, b) => Number(b.critical) - Number(a.critical) || Number(overdue(b)) - Number(overdue(a)) || (due(a) ?? Infinity) - (due(b) ?? Infinity) || (instant(a.startedAt) ?? Infinity) - (instant(b.startedAt) ?? Infinity) || a.id.localeCompare(b.id));
}

export function workWaitingText(startedAt, now = getDemoNow()) {
  const start = instant(startedAt), at = instant(now);
  if (start === null || at === null) return t('Not recorded');
  if (start > at) return t('Scheduled');
  const minutes = Math.floor((at - start) / 60000);
  if (minutes < 60) return t('Waiting {minutes} min', { minutes });
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? t('Waiting {hours} h {minutes} min', { hours, minutes: minutes % 60 }) : hours % 24 ? t('Waiting {days} d {hours} h', { days: Math.floor(hours / 24), hours: hours % 24 }) : t('Waiting {days} d', { days: hours / 24 });
}

export function renderClinicalWorklist({ records = [], state = {}, user = state.currentUser, now = getDemoNow(), stamp, ward = '' } = {}) {
  if (!user || !roles.includes(workingRoleFor(user))) return '';
  const items = clinicalWorkItems({ records, state, user, now, ward });
  const expectedDay = value => new Intl.DateTimeFormat(localeTag(), { dateStyle: 'medium', timeZone: 'Europe/Tallinn' }).format(new Date(value + 'T12:00:00Z'));
  // The name opens the chart. Observation actions stay on the list for bedside rounds.
  const row = item => `<tr data-work-kind="${item.kind}"><td><button class="source-link" data-patient="${h(item.patientId)}">${h(item.patientName)}</button></td><td><strong>${item.kind === 'message' ? h(item.label) : r(item.label)}</strong><div class="small muted">${h(t(groups[item.kind]))} · ${r(item.status)}${item.detail ? ` · ${h(item.detail)}` : ''}</div>${item.escalated ? `<span class="badge amber">${h(t('Escalated to {name}', { name: item.escalated }))}</span> ` : ''}${item.critical ? `<span class="badge red">${h(t(item.kind === 'result' ? 'Critical' : 'Urgent'))}</span>` : ''}</td><td><button class="secondary-button" data-clinical-work="${h(item.id)}">${h(t(item.actionLabel))}</button></td><td>${r(item.owner)}</td><td>${item.kind === 'arrival' && !item.startedAt ? '' : `<span>${h(workWaitingText(item.startedAt, now))}</span>`}${item.dueAt ? instant(item.dueAt) < instant(now) ? `<div class="small"><span class="badge amber">${h(t('Overdue'))}: ${h(stamp(item.dueAt))}</span></div>` : `<div class="small muted">${h(t('Due'))}: ${h(stamp(item.dueAt))}</div>` : item.dueDate ? `<div class="small muted">${h(t('Expected {date}', { date: expectedDay(item.dueDate) }))}</div>` : ''}</td></tr>`;
  const table = (rows, part) => `<div class="table-scroll" data-keep-scroll="worklist-${part}"><table><thead><tr>${['Patient', 'Work item', 'Next action', 'Owner', 'Waiting and deadline'].map(label => `<th>${h(t(label))}</th>`).join('')}</tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>`;
  const presentGroups = Object.entries(groups).filter(([kind]) => items.some(item => item.kind === kind));
  const counts = presentGroups.length > 1 ? presentGroups.map(([kind, label]) => `<span class="badge neutral">${h(t(label))}: ${items.filter(item => item.kind === kind).length}</span>`).join('') : '';
  return `<section class="panel clinical-worklist"><div class="panel-header"><div><h2>${h(t(workingRoleFor(user) === 'nurse' ? 'Nursing work overview' : 'My work overview'))} <span class="badge neutral">${items.length}</span></h2></div></div>${counts ? `<div class="panel-body row wrap">${counts}</div>` : ''}${items.length ? table(items.slice(0, 10), 'top') + (items.length > 10 ? `<details><summary>${h(t('Show remaining work ({count})', { count: items.length - 10 }))}</summary>${table(items.slice(10), 'rest')}</details>` : '') : `<p class="empty">${h(t('No work needs your attention in this scope.'))}</p>`}</section>`;
}
