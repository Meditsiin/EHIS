import { departments } from '../ehr/wards.js';
import { referralSpecialties } from '../ehr/referrals.js';
import { coverageKinds, eligibleConsultant, eligibleCoordinator, dutyWindow, leader, teamMembers } from '../ehr/consultation-coverage.js';

const periodFields = ['start','end'];
const keys = {
  leadership: [...periodFields, 'wardId','userId','acting'],
  consultTeam: ['wardId','name','specialtyId','memberIds','supervisorId'],
  rotation: [...periodFields, 'teamId','userId'],
  consultDuty: [...periodFields, 'teamId','source','userId','days','from','until','phone','title','coordinatorId','vacant'],
  consultSlot: ['dutyId','date','userId','phone','restore'],
  cover: [...periodFields, 'dutyId','userId','replacementId'],
};
const overlaps = (a,b) => (!a.end || Date.parse(a.end) > Date.parse(b.start)) && (!b.end || Date.parse(b.end) > Date.parse(a.start));
function weeklyWindows(row) {
  const minutes = value => Number(value.slice(0,2)) * 60 + Number(value.slice(3));
  const start = minutes(row.from), end = minutes(row.until);
  return row.days.flatMap(day => [day, day + 7].map(d => [d * 1440 + start, d * 1440 + end + (end <= start ? 1440 : 0)]));
}
const simultaneous = (a,b) => weeklyWindows(a).some(([s,e]) => weeklyWindows(b).some(([x,y]) => s < y && e > x));

export function saveCoverage(body, user, rows, { fail, fields, text, edited, id, people, version, base, standingHead }) {
  const { kind, unitId } = body;
  if (!coverageKinds.includes(kind)) fail(400, 'Choose a consultation schedule entry.');
  fields(body, ['kind','unitId','id','expectedVersion', ...keys[kind]]);
  const unit = departments.find(row => row.id === unitId);
  if (!unit) fail(400, 'Choose a department.');
  const before = body.id === undefined ? null : rows.find(row => row.id === body.id && row.kind === kind && row.unitId === unitId);
  if (body.id !== undefined) version(before, body);
  const others = rows.filter(row => row.id !== before?.id);
  const teamId = ['cover','consultSlot'].includes(kind) ? rows.find(row => row.kind === 'consultDuty' && row.id === body.dutyId)?.teamId : body.teamId;
  const team = rows.find(row => row.kind === 'consultTeam' && row.id === teamId && row.unitId === unitId);
  const wardManager = kind === 'cover' && team?.wardId && leader(rows, unitId, team.wardId) === user.id;
  if (!user.admin && !wardManager && (user.headOf !== unitId || (kind === 'leadership' && (!body.wardId || (before && !before.wardId))))) fail(403, 'Only the responsible head or an administrator can manage this coverage.');
  if (before && (before.teamId !== teamId || before.specialtyId && kind === 'consultTeam' && before.specialtyId !== body.specialtyId)) fail(400, 'Keep the original consultation team and specialty.');
  const row = { ...base, id: before?.id || id(), kind, unitId, version: (before?.version || 0) + 1 };
  const directory = people();
  function clinician(userId, doctor = false) {
    const person = directory.find(item => item.id === userId);
    if (!eligibleConsultant(person) || doctor && (person.role !== 'doctor' || person.supervised)) fail(400, 'Choose an eligible consultant or supervising doctor.');
    return userId;
  }
  if (['consultDuty','consultSlot'].includes(kind)) {
    if (body.phone !== undefined && (typeof body.phone !== 'string' || (body.phone !== '' && !/^\+?[0-9][0-9 ()-]{1,22}[0-9]$/.test(body.phone)))) fail(400, 'Enter a valid duty phone number or extension.');
    row.phone = body.phone || '';
  }
  if (!['consultTeam','consultSlot'].includes(kind)) {
    const valid = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
    if (!valid(body.start) || (body.end === null ? ['rotation','cover'].includes(kind) || body.acting : !valid(body.end) || Date.parse(body.end) <= Date.parse(body.start))) fail(400, 'Choose a valid consultation coverage period.');
    row.start = new Date(body.start).toISOString();
    row.end = body.end && new Date(body.end).toISOString();
  }
  if (['consultTeam','leadership'].includes(kind)) {
    if (body.wardId !== null && !unit.wards.some(ward => ward.id === body.wardId)) fail(400, 'Choose a known ward.');
    row.wardId = body.wardId;
  }
  if (kind === 'leadership') {
    row.userId = clinician(body.userId, true);
    const standing = standingHead(row.userId);
    if (!row.wardId && standing && standing !== unitId) fail(409, 'Leadership appointments overlap.');
    if (typeof body.acting !== 'boolean') fail(400, 'Choose an appointment type.');
    row.acting = body.acting;
    if (others.some(other => other.kind === kind && overlaps(row, other) && (other.unitId === unitId && row.wardId === other.wardId && row.acting === other.acting || !row.wardId && !other.wardId && row.userId === other.userId && other.unitId !== unitId))) fail(409, 'Leadership appointments overlap.');
  } else if (kind === 'consultTeam') {
    if (!user.admin && !rows.some(item => item.kind === kind && item.unitId === unitId && item.specialtyId === body.specialtyId)) fail(403, 'An administrator must assign a specialty to its department first.');
    if (!referralSpecialties.some(item => item.id === body.specialtyId) || others.some(item => item.kind === kind && item.specialtyId === body.specialtyId && item.unitId !== unitId)) fail(400, 'Choose a specialty managed by this department.');
    row.name = text(body.name, 'Team name', 80);
    row.specialtyId = body.specialtyId;
    if (!Array.isArray(body.memberIds) || !body.memberIds.length || new Set(body.memberIds).size !== body.memberIds.length) fail(400, 'Choose the members of the consultation team.');
    row.memberIds = body.memberIds.map(value => clinician(value));
    row.supervisorId = clinician(body.supervisorId, true);
  } else {
    if (!team) fail(400, 'Choose a consultation team.');
    Object.assign(row, { teamId, specialtyId: team.specialtyId });
    const member = value => {
      if (!teamMembers(team, rows, row.start).includes(clinician(value))) fail(400, 'Choose a member of this consultation team.');
      return value;
    };
    if (kind === 'consultSlot') {
      const duty = rows.find(item => item.kind === 'consultDuty' && item.id === body.dutyId);
      if (!duty || duty.coordinatorId || typeof body.date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(body.date)) fail(400, 'Choose a scheduled duty date.');
      let at;
      try { at = dutyWindow(duty,body.date)?.start; } catch { fail(400, 'Choose a scheduled duty date.'); }
      if (!at || before && (before.date !== body.date || before.dutyId !== duty.id)) fail(400, 'Choose a scheduled duty date.');
      if (others.some(other => other.kind === kind && other.dutyId === duty.id && other.date === body.date)) fail(409, 'This duty date was already assigned. Refresh the schedule.');
      row.date = body.date;
      row.dutyId = duty.id;
      if (body.restore !== undefined && typeof body.restore !== 'boolean' || body.restore && !before) fail(400, 'Choose a scheduled duty date.');
      row.restore = !!body.restore;
      row.userId = row.restore || body.userId === null ? null : clinician(body.userId, duty.source === 'onCall');
      if (row.userId && (!teamMembers(team,rows,at).includes(row.userId) || rows.some(other => other.kind === 'absence' && other.userId === row.userId && Date.parse(other.start) <= Date.parse(at) && Date.parse(other.end) > Date.parse(at)))) fail(400, 'Choose an available consultation team member.');
    } else if (kind === 'rotation') {
      row.userId = clinician(body.userId);
      if (team.memberIds.includes(row.userId) || others.some(other => other.kind === kind && other.teamId === teamId && other.userId === row.userId && overlaps(row,other))) fail(409, 'This clinician already belongs to this team.');
    } else if (kind === 'consultDuty') {
      const sources = ['emergency','inpatient','all','onCall','wardCall', ...departments.flatMap(unit => ['unit:' + unit.id, ...unit.wards.map(ward => 'ward:' + ward.id)])];
      const time = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
      if (!sources.includes(body.source) || !Array.isArray(body.days) || !body.days.length || new Set(body.days).size !== body.days.length || body.days.some(day => !Number.isInteger(day) || day < 0 || day > 6) || !(body.from === '' && body.until === '' || time(body.from) && time(body.until) && body.from !== body.until)) fail(400, 'Choose a source, weekdays and valid duty hours.');
      row.title = body.title === undefined || body.title === '' ? '' : text(body.title,'Duty title',80);
      row.userId = body.userId === null ? null : member(body.userId);
      row.coordinatorId = body.coordinatorId ?? null;
      if (row.coordinatorId !== null && (row.userId || !eligibleCoordinator(directory.find(person => person.id === row.coordinatorId)))) fail(400, 'Choose an eligible consultation coordinator.');
      if (body.vacant !== undefined && typeof body.vacant !== 'boolean' || body.vacant && (row.coordinatorId || row.userId)) fail(400, 'Choose a consultation schedule entry.');
      row.vacant = !!body.vacant;
      if (body.source === 'onCall') clinician(row.userId, true);
      Object.assign(row, { source: body.source, days: body.days, from: body.from, until: body.until });
      if (others.some(other => other.kind === kind && other.specialtyId === row.specialtyId && other.source === row.source && overlaps(row, other) && simultaneous(row, other) &&
        !(other.teamId === teamId && row.title && other.title && row.title !== other.title && (row.userId || row.vacant) && (other.userId || other.vacant) && row.source !== 'onCall'))) fail(409, 'Two duties cover the same source at the same time.');
    } else {
      const duty = rows.find(item => item.id === body.dutyId && item.kind === 'consultDuty');
      if (!duty || (duty.userId !== body.userId && !rows.some(slot => slot.kind === 'consultSlot' && slot.dutyId === duty.id && slot.userId === body.userId)) || body.userId === body.replacementId || !overlaps(row, duty)) fail(400, 'Choose a different substitute for this duty.');
      row.dutyId = duty.id;
      row.userId = body.userId;
      row.replacementId = member(body.replacementId);
      if (duty.source === 'onCall') clinician(row.replacementId, true);
      if (others.some(other => (other.kind === kind && other.dutyId === duty.id || other.kind === 'absence' && other.userId === row.replacementId) && overlaps(row,other))) fail(409, 'The substitute is unavailable or this duty already has cover.');
    }
  }
  return edited(row, before, user, 'staff.' + kind + (before ? '-updated' : '-created'));
}
