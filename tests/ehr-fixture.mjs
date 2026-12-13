import assert from 'node:assert/strict';
import { startEhr } from '../scripts/clinical-review/harness.mjs';

// Workflow tests sign in immediately and can switch workspace roles between requests.
export async function fixture() {
  const { client, demoPassword, databasePath, close } = await startEhr();
  async function as(userId = 'demo-andres') {
    const request = client(userId);
    const login = await request('/session', 'POST', { userId, password: demoPassword });
    assert.equal(login.status, 200, `Sign in as ${userId}`);
    return (route, method, body, role = 'clinician') => request(route, method, body, { 'X-Demo-Role': role });
  }
  return { as, databasePath, close };
}
