// The floor plan belongs to one physical ward. A stay has its own treating
// department, even when it occupies a bed outside that department's allocation.
import { bedDepartments, wardLayout, wardRooms, locatedIn, treatingId } from './wards.js';
import { today } from './model.js';

export { hostDepartment, treatingId } from './wards.js';
export const treatingDepartments = units => units.filter(unit => unit.type === 'Department' && unit.id !== 'emergency');

export function bedKind(wardId, bed) {
  return wardRooms(wardId).some(room => room.kind === 'intensive' && bed.x >= room.x && bed.x < room.x + room.w && bed.y >= room.y && bed.y < room.y + room.h) ? 'intensive' : 'general';
}
export const bedKinds = ['general', 'intensive'];
export function physicalBeds(wardId) {
  const count = { general: 0, intensive: 0, temporary: 0 };
  for (const bed of wardLayout(wardId)) count[bed.temporary ? 'temporary' : bedKind(wardId, bed)]++;
  return count;
}
export function defaultPlan(ward, owner, units) {
  const { general, intensive } = physicalBeds(ward.id);
  const rows = [{ departmentId: owner, general, intensive, protectedBeds: [] }];
  if (ward.id === '4b' && owner === 'medicine' && general >= 5 && intensive >= 1 && units.some(unit => unit.id === 'rheumatology' && unit.type === 'Department')) {
    rows[0].general -= 5;
    rows[0].intensive--;
    rows.push({ departmentId: 'rheumatology', general: 5, intensive: 1, protectedBeds: [] });
  }
  return { wardId: ward.id, version: 0, rows, override: null };
}
export const effectiveRows = (plan, day = today()) => plan.override && plan.override.from <= day && day <= plan.override.to ? plan.override.rows : plan.rows;
const empty = departmentId => ({ departmentId, general: 0, intensive: 0, usedGeneral: 0, usedIntensive: 0, waiting: 0, outside: 0, overflow: 0 });
export const used = row => row.usedGeneral + row.usedIntensive;
export const planned = row => row.general + row.intensive;
export const usedKey = kind => kind === 'intensive' ? 'usedIntensive' : 'usedGeneral';

// Count each occupied bed once, on its physical ward and against its treating
// department. Keep local excess visible even when another ward has spare beds.
export function capacityCensus(records, units, plans, day = today()) {
  const wards = [], totals = new Map();
  for (const owner of bedDepartments().filter(unit => !unit.emergency)) for (const ward of owner.wards) {
    const saved = plans.find(item => item.wardId === ward.id);
    const plan = saved?.rows ? saved : { ...defaultPlan(ward, owner.id, units), version: saved?.version || 0, automatic: true };
    const rows = effectiveRows(plan, day).map(({ departmentId, general, intensive }) => ({ ...empty(departmentId), general, intensive }));
    const kinds = Object.fromEntries(wardLayout(ward.id).map(bed => [bed.number, bedKind(ward.id, bed)]));
    for (const record of records) {
      const place = record.patient.location;
      if (place?.setting !== 'Inpatient' || !locatedIn(place.ward, ward)) continue;
      const id = treatingId(record) || owner.id;
      let row = rows.find(item => item.departmentId === id);
      if (!row) { row = empty(id); rows.push(row); }
      const number = String(place.bed || '').replace(/^bed\s*/i, '');
      if (!number || !Object.hasOwn(kinds, number)) { row.waiting++; continue; }
      row[usedKey(kinds[number])]++;
      if (!planned(row)) row.outside++;
    }
    for (const row of rows) {
      row.overflow = Math.max(0, used(row) - planned(row));
      const sum = totals.get(row.departmentId) || empty(row.departmentId);
      for (const key of Object.keys(sum)) if (key !== 'departmentId') sum[key] += row[key];
      totals.set(row.departmentId, sum);
    }
    wards.push({ wardId: ward.id, owner: owner.id, rows, plan, counts: physicalBeds(ward.id), kinds });
  }
  return { wards, totals: [...totals.values()], services: treatingDepartments(units).map(({ id, label }) => ({ id, label })) };
}
