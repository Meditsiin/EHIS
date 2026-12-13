// Only local development defaults to an already imported snapshot. Hosted and packaged
// launches keep the explicit catalogue mode and access checks in serve.mjs.
import { existsSync } from 'node:fs';
import { snapshot } from '../server/ehr-catalogues.mjs';

const local = ['127.0.0.1', 'localhost', '::1'].includes(process.env.HOST || '127.0.0.1');
if (local && !process.env.EHR_CATALOGUES && existsSync(snapshot)) process.env.EHR_CATALOGUES = 'full';
console.log('EHIS development catalogues:', process.env.EHR_CATALOGUES || 'sample');
await import('./serve.mjs');
