// Optional, loopback-only development server. Hosted environments supply
// EHR_POSTGRES_URL and never invoke this script.
import { randomBytes } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = path.join(root, '.local-data', 'postgres');
const config = path.join(root, '.local-data', 'postgres.url');
const windows = process.platform === 'win32';
const bundled = path.join(root, '.tools/pg/node_modules/@embedded-postgres/windows-x64/native/bin');
const bin = process.env.PG_BIN || (windows && existsSync(bundled) ? bundled : '');
const tool = name => path.join(bin, name + (windows ? '.exe' : ''));
const ctl = args => execFileSync(tool('pg_ctl'), ['-D', dir, ...args], { windowsHide: true, stdio: 'ignore' });
if (process.argv.includes('--stop')) {
  ctl(['stop', '-m', 'fast']);
} else {
  mkdirSync(path.dirname(config), { recursive: true, mode: 0o700 });
  if (!existsSync(config)) {
    if (existsSync(dir)) throw Error('A local cluster already exists. Recover its connection settings before starting it.');
    writeFileSync(config, 'postgresql://ehis:' + randomBytes(32).toString('hex') + '@127.0.0.1:54840/postgres', { flag: 'wx', mode: 0o600 });
  }
  const url = new URL(readFileSync(config,'utf8').trim());
  if (!existsSync(path.join(dir, 'PG_VERSION'))) {
    const passwordFile = config + '.' + randomBytes(10).toString('hex');
    writeFileSync(passwordFile, url.password + '\n', { flag: 'wx', mode: 0o600 });
    try {
      execFileSync(tool('initdb'), ['-D',dir,'-U','ehis','--encoding=UTF8','--locale=C','--auth=scram-sha-256','--pwfile=' + passwordFile],
        { windowsHide: true, stdio: 'inherit' });
    } finally { unlinkSync(passwordFile); }
  }
  if (spawnSync(tool('pg_ctl'), ['-D', dir, 'status'], { windowsHide: true }).status !== 0) {
    ctl(['start', '-w', '-t', '600', '-l', path.join(dir,'server.log'), '-o', '-h 127.0.0.1 -p ' + Number(url.port)]);
  }
  console.log('EHIS development PostgreSQL is running on loopback.');
}
