// Shared by the order preview and server. Only the server assigns responsibility.
import { addDays, getDemoNow, tallinnMinute, tallinnTimeToISO } from './model.js';
import { departments } from './wards.js';
import { allows, documentAccessLevel } from './permissions.js';

export const coverageKinds = ['consultTeam', 'rotation', 'consultDuty', 'cover', 'leadership', 'consultSlot'];
const medicine = { unitId: 'medicine', specialtyId: 'internal-medicine', version: 1 };
const baseline = { ...medicine, kind: 'consultDuty', start: '2020-01-01T00:00:00Z', end: null, days: [0,1,2,3,4,5,6], from: '', until: '' };
const psychiatry = { specialtyId: 'psychiatry', unitId: 'psychiatry', version: 1 };
const psychiatryDuty = { ...baseline, ...psychiatry, teamId: 'PSY-CONSULT', source: 'all' };
export const initialCoverage = [
  { ...medicine, kind: 'consultTeam', id: 'IM-ED', name: 'IM – Emergency', wardId: '4b', memberIds: ['demo-siim','demo-eleri'], supervisorId: 'demo-siim' },
  { ...medicine, kind: 'consultTeam', id: 'IM-WARD', name: 'IM – Inpatient', wardId: '4b', memberIds: ['demo-siim','demo-eleri'], supervisorId: 'demo-siim' },
  { ...baseline, id: 'IM-ED-DUTY', teamId: 'IM-ED', source: 'emergency', userId: null, title: 'Internal medicine on call (I)', phone: '4101' },
  { ...baseline, id: 'IM-WARD-DUTY', teamId: 'IM-WARD', source: 'inpatient', userId: 'demo-eleri', from:'08:00', until:'20:00' },
  { ...baseline, id: 'IM-CALL', teamId: 'IM-WARD', source: 'wardCall', userId: 'demo-siim', title: 'Internal medicine on call (II)', phone: '4102', from: '20:00', until: '08:00' },
  { ...baseline, id: 'IM-WEEKEND', teamId: 'IM-WARD', source: 'wardCall', userId: 'demo-siim', title: 'Internal medicine on call (II)', phone: '4102', days: [6,0], from: '09:00', until: '17:00' },
  ...['general-surgery','orthopaedics'].flatMap((specialtyId, index) => {
    const teamId = index ? 'ORTHO-ED' : 'SURG-ED', lead = index ? 'demo-ortho' : 'demo-mart';
    const team = { specialtyId, unitId:'surgery', wardId:'3a', version:1, id:teamId, kind:'consultTeam',
      name:index ? 'Orthopaedics and traumatology' : 'General surgery', memberIds:[lead], supervisorId:lead };
    return [team, ...['I','II'].map((number,i) => ({...baseline, unitId:'surgery', specialtyId, teamId, id:teamId + '-' + number,
      source:'all', title:(index ? 'Orthopaedic surgeon' : 'Surgeon') + ' (' + number + ')', phone:String(4201 + index * 10 + i),
      userId:i ? null : lead, vacant:!!i }))];
  }),
  // SIM14: obstetric and neonatal consultation teams; every member receives the requests.
  ...[['obstetrics','delivery','OBS-CONSULT','Obstetrics consultation','demo-helenorg','Obstetrician on call','4301'],
    ['neonatology','nicu','NEO-CONSULT','Neonatology consultation','demo-marko','Neonatologist on call','4311']].flatMap(([specialtyId, wardId, teamId, name, userId, title, phone]) => {
    const unitId = specialtyId;
    return [{ specialtyId, unitId, wardId, version:1, id:teamId, kind:'consultTeam', name, memberIds:[userId], supervisorId:userId },
      { ...baseline, unitId, specialtyId, teamId, id:teamId + '-DUTY', source:'all', userId:null, title, phone }];
  }),
  // Psychiatry: the consultant on weekdays 08:00-16:00, the resident on call at night and all day at weekends.
  { ...psychiatry, id:'PSY-CONSULT', kind:'consultTeam', wardId:'psych', name:'Psychiatry consultation', memberIds:['demo-psychiatrist','demo-psych-resident'], supervisorId:'demo-psychiatrist' },
  { ...psychiatryDuty, id:'PSY-DAY', userId:'demo-psychiatrist', title:'Psychiatrist', days:[1,2,3,4,5], from:'08:00', until:'16:00' },
  { ...psychiatryDuty, id:'PSY-CALL', userId:'demo-psych-resident', title:'Psychiatrist on call', phone:'4401', from:'16:00', until:'08:00' },
  { ...psychiatryDuty, id:'PSY-WEEKEND', userId:'demo-psych-resident', title:'Psychiatrist on call', phone:'4401', days:[6,0], from:'08:00', until:'16:00' },
];
export const activeAt = (row, now) => Date.parse(row.start) <= Date.parse(now) && (!row.end || Date.parse(now) < Date.parse(row.end));
export const eligibleCoordinator = person => !!person && !person.disabled && !person.supervised && ['doctor','nurse'].includes(person.role) && allows(person, 'manageCare');
export const eligibleConsultant = person => !!person && !person.disabled && !person.supervised && ['doctor','resident'].includes(person.role) && allows(person, 'refer') && documentAccessLevel(person, 'consultation') === 'write';
export const absent = (rows, id, now) => rows.some(row => row.kind === 'absence' && row.userId === id && activeAt(row, now));
export function leader(rows, unitId, wardId, now = getDemoNow()) {
  const active = rows.filter(row => row.kind === 'leadership' && row.unitId === unitId && row.wardId === wardId && activeAt(row, now));
  return (active.find(row => row.acting) || active[0])?.userId;
}
// A dated appointment supersedes the legacy head for its whole term, even during absence.
export function effectiveHead(person, rows, now = getDemoNow()) {
  const appointments = rows.filter(row => row.kind === 'leadership' && !row.wardId && activeAt(row, now));
  if (!appointments.length) return person;
  const mine = appointments.find(row => row.userId === person.id && leader(appointments, row.unitId, null, now) === person.id);
  const displaced = appointments.some(row => row.unitId === person.headOf);
  return mine || displaced ? { ...person, headOf: mine?.unitId || null } : person;
}
export function consultationOrigin(record, encounterId, user) {
  const encounter = record.encounters.find(row => row.id === encounterId);
  const emergency = encounter?.type === 'Emergency';
  const ward = emergency ? 'ed' : departments.flatMap(unit => unit.wards).find(item => item.label === (encounter?.ward || record.patient.location?.ward))?.id || user.wardId;
  return { wardId: ward, unitId: departments.find(unit => unit.wards.some(item => item.id === ward))?.id, emergency };
}
export function onDuty(row, now) {
  if (!activeAt(row, now)) return false;
  const [date, time] = tallinnMinute(now).split('T'), day = new Date(date).getUTCDay();
  if (!row.from) return row.days.includes(day);
  if (row.from < row.until) return row.days.includes(day) && time >= row.from && time < row.until;
  return time >= row.from ? row.days.includes(day) : time < row.until && row.days.includes((day + 6) % 7);
}
// A night shift belongs to its starting date, including its hours after midnight.
export function dutyDate(duty, now) {
  const [day, time] = tallinnMinute(now).split('T');
  return duty.from > duty.until && time < duty.until ? addDays(day, -1) : day;
}
export function dutyWindow(duty, date) {
  if (!duty.days.includes(new Date(date).getUTCDay())) return null;
  const from = tallinnTimeToISO(date + 'T' + (duty.from || '00:00'));
  const until = tallinnTimeToISO((duty.from < duty.until ? date : addDays(date,1)) + 'T' + (duty.until || '00:00'));
  const start = Date.parse(duty.start) > Date.parse(from) ? duty.start : from;
  const end = Date.parse(duty.end) < Date.parse(until) ? duty.end : until;
  return Date.parse(start) < Date.parse(end) ? {start,end} : null;
}
export function scheduledDuty(duty, rows, date) {
  const slot = rows.find(row => row.kind === 'consultSlot' && row.dutyId === duty.id && row.date === date);
  return slot?.restore ? { ...duty, slot } : slot ? { ...duty, userId:slot.userId, vacant:!slot.userId, phone:slot.phone || duty.phone, slot } : duty;
}
export const substituteFor = (duty, id, rows, now) => rows.find(row => row.kind === 'cover' && row.dutyId === duty?.id && row.userId === id && activeAt(row, now))?.replacementId;
export function teamMembers(team, rows, now) {
  return [...new Set([...team.memberIds, ...rows.filter(row => row.kind === 'rotation' && row.teamId === team.id && activeAt(row, now)).map(row => row.userId)])];
}
export const isAllocator = (item, user) => !!user && item.routing?.allocatorIds.includes(user.id);
export const isSupervisor = (item, user) => !!user && item.routing?.supervisorId === user.id;
export const openConsultation = item => ['Requested','Accepted'].includes(item.status);

// Re-evaluate unclaimed requests at each clock/roster change. Accepted work stays
// with its owner until a handover is acknowledged or a manager records an override.
export function consultationRoute(item, rows, people, now = getDemoNow()) {
  if (item.targetType !== 'specialty' || !item.origin) return null;
  const teams = rows.filter(row => row.kind === 'consultTeam' && row.specialtyId === item.targetId);
  if (!teams.length) return null;
  const { unitId, wardId, emergency } = item.origin;
  const sources = [...(emergency ? [] : ['wardCall']), 'ward:' + wardId, 'unit:' + unitId, emergency ? 'emergency' : 'inpatient', 'all'];
  const duties = rows.filter(row => row.kind === 'consultDuty' && row.specialtyId === item.targetId);
  const active = duties.filter(row => onDuty(row, now)).map(row => scheduledDuty(row, rows, dutyDate(row, now)));
  const scheduled = sources.map(source => active.find(row => row.source === source)).find(Boolean);
  const call = active.find(row => row.source === 'onCall') || active.find(row => row.source === 'wardCall');
  const bound = item.status === 'Accepted' || item.assigneeId;
  const claimed = bound && item.routing?.lines?.find(line => line.userId === item.handledById);
  const original = bound && duties.find(row => row.id === (claimed?.dutyId || item.routing?.dutyId));
  const duty = original || scheduled || call;
  const date = claimed?.date || (bound && item.routing?.date) || (duty && dutyDate(duty,now));
  const team = teams.find(row => row.id === (bound && item.routing?.teamId || duty?.teamId)) || teams[0];
  const person = id => people.find(row => row.id === id);
  const available = id => eligibleConsultant(person(id)) && !absent(rows, id, now);
  const candidates = teamMembers(team, rows, now).filter(available);
  const wardHead = leader(rows, team.unitId, team.wardId, now);
  const departmentHead = leader(rows, team.unitId, null, now) || people.find(row => row.headOf === team.unitId)?.id;
  const onCall = substituteFor(call,call?.userId,rows,now);
  // A person with an active cover hands their senior and allocation role to the substitute too.
  const stand = id => rows.find(row => row.kind === 'cover' && row.userId === id && activeAt(row, now) && available(row.replacementId))?.replacementId || id;
  const senior = [team.supervisorId, wardHead, departmentHead, onCall, call?.userId].map(stand).find(id => available(id) && person(id).role === 'doctor');
  const managers = [...new Set([emergency && senior, wardHead, departmentHead, onCall, call?.userId].map(stand).filter(id => id && available(id)))];
  // A designated clinical senior can triage a gap. Administrative status alone never opens charts.
  const fallback = [stand(team.supervisorId)].filter(available);
  const dispatch = !bound && duty?.coordinatorId && eligibleCoordinator(person(duty.coordinatorId)) && !absent(rows,duty.coordinatorId,now);
  const overdue = Date.parse(item.dueAt) < Date.parse(now);
  const accepted = item.status === 'Accepted';
  const intendedId = accepted ? item.handledById : item.assigneeId || duty?.userId;
  const parallel = !bound && scheduled ? active.filter(row => row.source === scheduled.source && row.teamId === team.id) : [];
  const replacement = id => substituteFor(duty,id,rows,now);
  const canTake = id => candidates.includes(id) && (person(id).role !== 'resident' || !!senior);
  const lines = (parallel.length ? parallel : [duty]).filter(Boolean).map(line => {
    const substitute = substituteFor(line,line.userId,rows,now);
    const userId = canTake(substitute) ? substitute : line.userId;
    return {dutyId:line.id, userId, phone:line.phone || '', date:dutyDate(line,now), vacant:line.vacant || false};
  });
  const cover = replacement(intendedId);
  const pending = item.handoverTo || (accepted && cover);
  let recipientIds = [], reason = '', handoverTo = null;
  if (accepted) {
    if (available(intendedId)) recipientIds = [intendedId];
    if (pending && canTake(pending)) handoverTo = pending;
    if (!recipientIds.length || pending || !candidates.includes(intendedId) && !item.acceptedAsHead || person(intendedId)?.role === 'resident' && !senior) reason = 'Handover required';
  } else if (duty?.coordinatorId && !bound) {
    reason = dispatch ? 'Awaiting assignment' : 'Consultant unavailable';
  } else if (parallel.length > 1) {
    recipientIds = [...new Set(lines.filter(line => !line.vacant && canTake(line.userId)).map(line => line.userId))];
    if (!recipientIds.length) reason = 'No active team members';
  } else if (duty?.vacant && !bound) {
    reason = 'No scheduled coverage';
  } else if (intendedId) {
    if (canTake(cover)) recipientIds = [cover];
    else if (canTake(intendedId)) recipientIds = [intendedId];
    else reason = 'Consultant unavailable';
  } else if (duty) {
    recipientIds = candidates.filter(canTake);
    if (!recipientIds.length) reason = 'No active team members';
  } else reason = 'No scheduled coverage';
  const needsAllocation = !!reason || overdue;
  const escalation = [...managers,...fallback].find(id => !overdue || (!recipientIds.includes(id) && id !== duty?.coordinatorId));
  const allocatorIds = needsAllocation ? [...new Set([dispatch && duty.coordinatorId, (!dispatch || overdue) && escalation].filter(Boolean))] : [];
  const phones = bound ? (claimed ? [claimed.phone].filter(Boolean) : item.routing?.phones || [])
    : [...new Set(lines.filter(line => !line.vacant && (line.userId ? recipientIds.includes(line.userId) : recipientIds.length || dispatch)).map(line => line.phone).filter(Boolean))];
  const supervisorId = accepted && person(intendedId)?.role === 'resident' ? senior || null : null;
  return { teamId: team.id, teamName: team.name, unitId: team.unitId, wardId: team.wardId, dutyId: duty?.id || null,
    intendedId: intendedId || null, recipientIds, allocatorIds, supervisorId, handoverTo,
    date, phones, lines: bound ? [] : lines,
    reason: reason || (overdue ? 'Overdue' : ''), unallocated: needsAllocation && !allocatorIds.length && !recipientIds.length,
    shared: !bound && !reason && (parallel.length > 1 || !intendedId && !!duty), covering: !!cover && recipientIds.includes(cover) };
}
