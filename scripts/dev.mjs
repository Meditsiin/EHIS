// Only local development defaults to an already imported snapshot. Hosted and packaged
// launches keep the explicit catalogue mode and access checks in serve.mjs.
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { once } from 'node:events';
import { snapshot } from '../server/ehr-catalogues.mjs';
import { postgresUrl } from '../server/ehr-postgres.mjs';

const local = ['127.0.0.1', 'localhost', '::1'].includes(process.env.HOST || '127.0.0.1');
// After a reboot, resume only an existing, project-managed local cluster.
// Leave externally supplied servers and fresh checkout setup to the caller.
if (local && !process.env.EHR_POSTGRES_URL && existsSync(new URL('../.local-data/postgres/PG_VERSION', import.meta.url))) {
  const url = new URL(postgresUrl());
  if (url.hostname === '127.0.0.1' && url.port) {
    const socket = createConnection({ host: url.hostname, port: Number(url.port) });
    try { await once(socket, 'connect'); }
    catch (error) {
      if (error.code !== 'ECONNREFUSED') throw error;
      console.log('Starting the local EHIS PostgreSQL server…');
      await import('./postgres-local.mjs');
    } finally { socket.destroy(); }
  }
}
if (local && !process.env.EHR_CATALOGUES && existsSync(snapshot)) process.env.EHR_CATALOGUES = 'full';
console.log('EHIS development catalogues:', process.env.EHR_CATALOGUES || 'sample');
await import('./serve.mjs');
