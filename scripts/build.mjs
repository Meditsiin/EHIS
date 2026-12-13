import { fileURLToPath } from 'node:url';
import { build, verifyBuild } from './release-files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const check = process.argv.includes('--check');
const buildId = await (check ? verifyBuild : build)(root);
console.log(check ? 'Verified EHIS build' : 'Built EHIS assets in dist/', buildId);
