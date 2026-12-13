// Fast checks after a minor change: every unit and API test except those marked `slow` (tests/slow.mjs).
//   npm run test:fast                              all test files
//   npm run test:fast -- tests/ehr*.test.mjs       only these files
import { spawnSync } from 'node:child_process';
const files = process.argv.slice(2);
const { status } = spawnSync(process.execPath, ['scripts/test-postgres.mjs', ...(files.length ? files : ['tests/*.test.mjs'])], { stdio: 'inherit', env: { ...process.env, TEST_FAST: '1' } });
process.exit(status ?? 1);
