// This module has no imports. Start the session lookup while the browser is
// still discovering the clinical modules. Only app.js can open the workspace
// after checking logout, account changes and expiry.
const previous = history.state;
const headers = { 'X-Demo-Role': 'clinician', 'X-EHR-Chart-Sections': 'summary', 'X-EHR-Compact-Directory': '1' };
if (!previous?.staffSignedOut) headers['X-EHR-Resume'] = previous?.ehr?.session || 'current';
performance.mark('ehis-session-request');
let pending = fetch('/api/ehr/session', { cache: 'no-store', headers }).catch(() => null);

export function takeSessionRequest() {
  const first = pending;
  pending = null;
  return first;
}
