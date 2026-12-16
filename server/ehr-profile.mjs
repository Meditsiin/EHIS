import { AsyncLocalStorage } from 'node:async_hooks';
import { channel } from 'node:diagnostics_channel';

// Only numeric measures and route templates leave this context. Never retain
// URLs, cookies, SQL, bind values, patient identifiers or response bodies.
const context = new AsyncLocalStorage();
export const completed = channel('ehis.request');
export const profile = () => context.getStore();
export function profileRequest(callback) {
  return context.run({ started: performance.now(), calls: 0, asyncCalls: 0, dbMs: 0, poolMs: 0, sqlMs: 0,
    lockMs: 0, chartMs: 0, serializeMs: 0, bytes: 0, hits: 0, misses: 0 }, callback);
}
export function measure(key, callback) {
  const data = profile();
  if (!data) return callback();
  const start = performance.now();
  try { return callback(); } finally { data[key] += performance.now() - start; }
}
export function databaseCall(action, callback) {
  const data = profile();
  if (!data) return callback();
  const start = performance.now();
  data.calls++;
  function finish(result) {
    if (action === 'opening' && result?.calls) {
      data.calls += result.calls - 1;
      data.asyncCalls += result.calls - 1;
      data.lockMs += result.lockMs;
    }
    data.dbMs += performance.now() - start;
    data.poolMs += result?.poolMs || 0;
    data.sqlMs += result?.sqlMs || 0;
    return result;
  }
  try {
    const result = callback();
    if (!['read', 'reserve', 'opening'].includes(action)) return finish(result);
    data.asyncCalls++;
    return result.then(finish, error => { finish(); throw error; });
  } catch (error) { finish(); throw error; }
}

const areas = new Set(`acknowledgements admin adverse-reactions ai appointments attachments bed-bookings beds billing blood-orders
  body-marks care-transitions case-notifications catalogues client-log clock consilia diagnoses discharge-documents doses
  emergency encounters events fhir health history home-medications hospital-incidents imaging-orders incidents infusions
  interfaces lab-results medications messages metrics notes nursing operations ops order-comments orders patient-forms
  patients portal portal-messages prescription-notices profile questionnaires referrals reports reset revisions scores search
  service-orders session specialties staff study-hours study-slots sync tasks teams teamwork transports vitals wards
  work-certificates workspace`.split(/\s+/));
const paths = new Set(`admin/ai-key admin/ai-usage admin/alerts admin/audit admin/case-config admin/catalogues admin/clock
  admin/roles admin/score-config admin/sync admin/users ops/backups ops/config ops/configuration ops/docs ops/downtime
  ops/notice ops/privacy-requests ops/retention ops/status reports/bed-capacity reports/candidates reports/evaluation
  reports/patients reports/run reports/saved`.split(/\s+/));
export function requestGroup(route) {
  const [, area, second, third] = route.split('/');
  if (area === 'patients' && ['chart', 'notes', 'access', 'history', 'encounters', 'extract'].includes(third)) return 'patients/' + third;
  if (area === 'wards' && third === 'patients') return 'wards/patients';
  if (area === 'session' && ['status', 'activity', 'end', 'id-card', 'smart-id', 'mobile-id'].includes(second)) return 'session/' + second;
  if (paths.has(area + '/' + second)) return area + '/' + second;
  return areas.has(area) ? area : 'other';
}
