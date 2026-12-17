// Run the Node suite in a disposable database, including subprocesses.
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import pg from 'pg';
import { postgresUrl } from '../server/ehr-postgres.mjs';

const url = new URL(process.env.EHR_TEST_POSTGRES_URL || postgresUrl());
const admin = new pg.Client({ connectionString: url.href });
const database = 'ehis_test_' + randomUUID().replaceAll('-', '');
// Each run locks its database name for as long as it lives. A killed run cannot drop its
// database, but its lock goes with its connection, so later runs remove the leftover.
const lock = (name, kind = 'pg_advisory_lock') => admin.query(`SELECT ${kind}(hashtext('ehis_test'),hashtext($1)) AS ok`, [name]);
await admin.connect();
try {
  for (const { datname } of (await admin.query("SELECT datname FROM pg_database WHERE datname ~ '^ehis_test_[a-f0-9]{32}$'")).rows) {
    if (!(await lock(datname, 'pg_try_advisory_lock')).rows[0].ok) continue;
    // Without FORCE, a database that a run started by an older script is still using stays.
    try { await admin.query('DROP DATABASE IF EXISTS ' + datname); } catch { /* In use. */ }
    await lock(datname, 'pg_advisory_unlock');
  }
  await lock(database);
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
