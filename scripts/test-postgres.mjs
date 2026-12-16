// Run the Node suite in a disposable database, including subprocesses.
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import pg from 'pg';
import { postgresUrl } from '../server/ehr-postgres.mjs';

const url = new URL(process.env.EHR_TEST_POSTGRES_URL || postgresUrl());
const admin = new pg.Client({ connectionString: url.href });
const database = 'ehis_test_' + randomUUID().replaceAll('-', '');
await admin.connect();
try {
  await admin.query('CREATE DATABASE ' + database + ' TEMPLATE template0');
  try {
    url.pathname = '/' + database;
    url.searchParams.delete('database');
    const files = process.argv.slice(2);
    const child = spawn(process.execPath, ['--test', '--test-concurrency=4', ...(files.length ? files : ['tests/*.test.mjs'])], {
      stdio: 'inherit', env: { ...process.env, EHR_POSTGRES_URL: url.href },
    });
    // Let finally remove this run's database on Ctrl+C as well as on failure.
    const interrupt = () => child.kill('SIGINT');
    process.on('SIGINT', interrupt);
    try {
      const [status] = await once(child, 'exit');
      process.exitCode = status ?? 1;
    } finally { process.off('SIGINT', interrupt); }
  } finally { await admin.query('DROP DATABASE ' + database + ' WITH (FORCE)'); }
} finally { await admin.end(); }
